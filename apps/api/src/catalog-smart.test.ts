import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";
import { resolveQueries } from "./discovery/queries";
import { searchTorob } from "./discovery/sources";
import { suggestSupplierProducts } from "./catalog/tagging";
import { attachAiAnswers, type RawCandidate } from "./scoring/rank";
import { loadNeed } from "./scoring/need";
import { defaultScoringConfig } from "@triboon/shared";
import { useFetchTransportForTests } from "./lib/safe-fetch";
// شبکه در این تست ساختگی است (fetch جایگزین شده)؛ DNS واقعی لازم نیست
useFetchTransportForTests({ trustHost: () => true });

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("smart catalog (integration)", () => {
  const { db, close } = createDb(url!);
  const deps = { db, secretKey: randomBytes(32), secureCookies: false };
  const app = createApp(deps);
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;
  const post = (path: string, cookie: string, body: unknown) => call(path, { method: "POST", cookie, body });
  const put = (path: string, cookie: string, body: unknown) => call(path, { method: "PUT", cookie, body });
  const patch = (path: string, cookie: string, body: unknown) => call(path, { method: "PATCH", cookie, body });
  const login = async (username: string, password: string) =>
    (await call("/auth/login", { method: "POST", body: { username, password } })).headers.get("set-cookie")!.split(";")[0];
  let admin: string;
  let sara: string;
  let aiReply: unknown = { items: [] };

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.insert(users).values({ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") });
    [admin, sara] = await Promise.all([login("admin", "admin-pass-123"), login("sara", "sara-pass-123")]);
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  afterAll(async () => { await close(); });

  const mockAi = () => vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    if (String(input).includes("openrouter.ai") && String(input).endsWith("/chat/completions")) {
      return Response.json({ model: "x/m", choices: [{ message: { content: JSON.stringify(aiReply) } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0 } });
    }
    throw new Error("ENOTFOUND");
  });
  const enableAi = async () => {
    await put("/settings/ai.openrouterApiKey", admin, { value: "sk-or-test" });
    await put("/settings/ai.model", admin, { value: "x/m" });
  };

  it("stores cleaned keywords on categories and products and returns them in the tree; merge unions them", async () => {
    const top = await json(await post("/catalog/categories", sara, { name: "لوازم اداری" }));
    const sub = await json(await post("/catalog/categories", sara, { name: "لوازم تحریر", parentId: top.id }));
    const kw = await json(await patch(`/catalog/categories/${sub.id}`, sara, { keywords: [" خودکار ", "مداد", "خودکار", "x", "دفتر  یادداشت"] }));
    expect(kw.keywords).toEqual(["خودکار", "مداد", "دفتر یادداشت"]);
    expect((await patch(`/catalog/categories/${sub.id}`, sara, { torobRef: "abc" })).status).toBe(400);
    expect((await json(await patch(`/catalog/categories/${sub.id}`, sara, { torobRef: "3457", emallsRef: "1875" }))).torobRef).toBe("3457");
    const a = await json(await post("/catalog/products", sara, { name: "نوشت‌افزار", categoryId: sub.id }));
    const b = await json(await post("/catalog/products", sara, { name: "نوشتافزار اداری", categoryId: sub.id }));
    await patch(`/catalog/products/${a.id}`, sara, { keywords: ["قلم"] });
    await patch(`/catalog/products/${b.id}`, sara, { keywords: ["خودنویس", "قلم"] });
    const tree = await json(await call("/catalog/tree", { cookie: sara }));
    expect(tree.categories.find((c: any) => c.id === sub.id)).toMatchObject({ keywords: ["خودکار", "مداد", "دفتر یادداشت"], torobRef: "3457", emallsRef: "1875" });
    expect(tree.products.find((p: any) => p.id === a.id).keywords).toEqual(["قلم"]);
    await post(`/catalog/products/${b.id}/merge`, sara, { intoId: a.id });
    const merged = (await json(await call("/catalog/tree", { cookie: sara }))).products.find((p: any) => p.id === a.id);
    expect(merged.keywords.sort()).toEqual(["خودنویس", "قلم", "نوشتافزار اداری"].sort());
  });

  it("multi-product requests with a category: exact via the second product, same-category via a top-level category", async () => {
    const top = await json(await post("/catalog/categories", sara, { name: "دیجیتال" }));
    const audio = await json(await post("/catalog/categories", sara, { name: "صوتی", parentId: top.id }));
    const video = await json(await post("/catalog/categories", sara, { name: "تصویری", parentId: top.id }));
    const mic = await json(await post("/catalog/products", sara, { name: "میکروفون", categoryId: audio.id }));
    const cam = await json(await post("/catalog/products", sara, { name: "دوربین", categoryId: video.id }));
    const sup1 = await json(await post("/suppliers", sara, { name: "فروشگاه دوربین", domain: "cam-shop.ir", productIds: [cam.id] }));
    const spk = await json(await post("/catalog/products", sara, { name: "بلندگو", categoryId: audio.id }));
    const sup2 = await json(await post("/suppliers", sara, { name: "فروشگاه بلندگو", domain: "spk-shop.ir", productIds: [spk.id] }));

    const created = await json(await post("/requests", sara, { title: "تجهیزات استودیو", productIds: [mic.id, cam.id], categoryId: top.id }));
    const detail = await json(await call(`/requests/${created.id}`, { cookie: sara }));
    expect(detail.productIds).toEqual([mic.id, cam.id]);
    expect(detail.productId).toBe(mic.id);
    expect(detail.products.map((p: any) => p.name)).toEqual(["میکروفون", "دوربین"]);
    expect(detail.categoryId).toBe(top.id);
    expect(detail.category).toBe("دیجیتال");

    const cands = await json(await call(`/requests/${created.id}/candidates`, { cookie: sara }));
    const note = (id: string) => cands.find((x: any) => x.supplierId === id)?.breakdown.find((b: any) => b.label === "تطابق محصول")?.note;
    expect(note(sup1.id)).toBe("تطابق دقیق محصول"); // محصول دوم نیاز
    // بلندگو فقط هم‌دستهٔ میکروفون است و تطابق دقیق ندارد؛ دروازه آن را نشان نمی‌دهد.
    expect(cands.some((x: any) => x.supplierId === sup2.id)).toBe(false);

    // ویرایش: جایگزینی فهرست، محصول اصلی = اولین
    expect((await put(`/requests/${created.id}/details`, sara, { productIds: [cam.id] })).status).toBe(200);
    const d2 = await json(await call(`/requests/${created.id}`, { cookie: sara }));
    expect(d2.productIds).toEqual([cam.id]);
    expect(d2.productId).toBe(cam.id);
    // productId قدیمی و productNames
    expect((await put(`/requests/${created.id}/details`, sara, { productId: mic.id })).status).toBe(200);
    expect((await json(await call(`/requests/${created.id}`, { cookie: sara }))).productIds).toEqual([mic.id]);
    expect((await put(`/requests/${created.id}/details`, sara, { productNames: ["دوربین", "سه‌پایه"] })).status).toBe(200);
    expect((await json(await call(`/requests/${created.id}`, { cookie: sara }))).products.map((p: any) => p.name)).toEqual(["دوربین", "سه‌پایه"]);
    expect((await post("/requests", sara, { title: "نیاز بد", productIds: [999999] })).status).toBe(400);
  });

  it("keywords let a supplier with no product tags match a broad need by text", async () => {
    const top = await json(await post("/catalog/categories", sara, { name: "اداری" }));
    const stat = await json(await post("/catalog/products", sara, { name: "لوازم تحریر", categoryId: top.id }));
    const s = await json(await post("/suppliers", sara, { name: "خودکار پارس", domain: "pars-pen.ir", productNames: ["آچار"] }));
    const r = await json(await post("/requests", sara, { title: "لوازم تحریر", productIds: [stat.id] }));
    // محصول آچار هم‌دسته نیست؛ فقط به‌خاطر نام «خودکار» در متن نیاز نمی‌آید
    const textNote = async () => {
      const cands = await json(await call(`/requests/${r.id}/candidates`, { cookie: sara }));
      const c = cands.find((x: any) => x.supplierId === s.id);
      return c?.breakdown.find((b: any) => b.label === "تطابق محصول");
    };
    expect((await textNote())?.note ?? "none").not.toBe("شباهت متنی به نیاز");
    await patch(`/catalog/products/${stat.id}`, sara, { keywords: ["خودکار", "مداد"] });
    // شناسه‌ای از دسته‌ها ندارد و نیاز محصول دارد: کاندید داخلی فقط از هم‌دسته‌ها می‌آید، پس با کاندید وب‌نما (facts) می‌سنجیم
    const { buildFacts } = await import("./scoring/rank");
    const [f] = await buildFacts(deps, r.id, [{ name: "خودکار پارس", domain: "pars-pen.ir", sources: ["manual"], rank: null, evidence: [], existingSupplierId: s.id }]);
    expect(f.textMatch).toBe(1);
    const [none] = await buildFacts(deps, r.id, [{ name: "فروشگاه گل", domain: "gol.ir", sources: ["web"], rank: null, evidence: [] }]);
    expect(none.textMatch).toBe(0);
  });

  it("deal auto-tags the supplier; lead only suggests; accept/reject; rejected is not suggested again", async () => {
    const p1 = await json(await post("/catalog/products", sara, { name: "پرینتر" }));
    const p2 = await json(await post("/catalog/products", sara, { name: "اسکنر" }));
    const sup = await json(await post("/suppliers", sara, { name: "اداری‌پلاس", domain: "edari-plus.ir" }));
    const req = await json(await post("/requests", sara, { title: "تجهیزات اداری", productIds: [p1.id, p2.id] }));

    expect((await post(`/requests/${req.id}/leads`, sara, { supplierIds: [sup.id] })).status).toBe(201);
    let d = await json(await call(`/suppliers/${sup.id}`, { cookie: sara }));
    expect(d.productItems).toEqual([]);
    expect(d.productSuggestions.map((x: any) => x.name).sort()).toEqual(["اسکنر", "پرینتر"].sort());
    expect(d.productSuggestions[0].source).toBe("lead");
    const cat = await json(await call("/catalog/suggestions", { cookie: sara }));
    expect(cat.filter((x: any) => x.supplierId === sup.id)).toHaveLength(2);

    expect((await post(`/suppliers/${sup.id}/product-suggestions/${p1.id}`, sara, { action: "accept" })).status).toBe(200);
    expect((await post(`/suppliers/${sup.id}/product-suggestions/${p2.id}`, sara, { action: "reject" })).status).toBe(200);
    d = await json(await call(`/suppliers/${sup.id}`, { cookie: sara }));
    expect(d.productItems.map((x: any) => x.name)).toEqual(["پرینتر"]);
    expect(d.productSuggestions).toEqual([]);
    expect((await post(`/suppliers/${sup.id}/product-suggestions/${p2.id}`, sara, { action: "accept" })).status).toBe(200); // ردشده هنوز ردیف دارد؛ تأیید دستی ممکن است

    // دوباره سرنخ برای نیاز دیگر با همان محصول ← ردشده/ساخته‌شده پیشنهاد نمی‌شود
    const sup2 = await json(await post("/suppliers", sara, { name: "دفتر دو", domain: "daftar2.ir" }));
    await post(`/requests/${req.id}/leads`, sara, { supplierIds: [sup2.id] });
    await post(`/suppliers/${sup2.id}/product-suggestions/${p1.id}`, sara, { action: "reject" });
    const req2 = await json(await post("/requests", sara, { title: "پرینتر رنگی", productIds: [p1.id], allowDuplicate: true }));
    await post(`/requests/${req2.id}/leads`, sara, { supplierIds: [sup2.id] });
    const d2 = await json(await call(`/suppliers/${sup2.id}`, { cookie: sara }));
    expect(d2.productSuggestions.map((x: any) => x.productId)).toEqual([p2.id]);

    // توافق ← برچسب خودکار با منبع deal، پیشنهادهای همان محصولات پاک
    const lead = (await json(await call(`/requests/${req.id}`, { cookie: sara }))).leadCards.find((l: any) => l.supplierId === sup2.id);
    const deal = await post("/deals", sara, { supplierId: sup2.id, leadId: lead.id, dealDate: "2026-11-01", lines: [{ kind: "cash_received", amount: 1_000_000 }] });
    expect(deal.status).toBe(201);
    const d3 = await json(await call(`/suppliers/${sup2.id}`, { cookie: sara }));
    expect(d3.productItems.map((x: any) => [x.name, x.source]).sort()).toEqual([["اسکنر", "deal"], ["پرینتر", "deal"]].sort());
    expect(d3.productSuggestions).toEqual([]);
  });

  it("AI product suggestions: valid ids only, confidence floor, silent without a model, 409 on manual run", async () => {
    const pa = await json(await post("/catalog/products", sara, { name: "کاغذ A4" }));
    const pb = await json(await post("/catalog/products", sara, { name: "جوهر" }));
    const sup = await json(await post("/suppliers", sara, { name: "کاغذ ایران", domain: "kaghaz-iran.ir" }));
    await db.execute(sql`insert into company_profiles (domain, name, status, summary, activity) values ('kaghaz-iran.ir', 'کاغذ ایران', 'done', 'تولید و فروش کاغذ اداری', 'کاغذ')`);

    // بدون مدل: بی‌صدا
    expect(await suggestSupplierProducts(deps, sup.id)).toEqual({ suggested: 0, skipped: "no_ai" });
    expect((await post(`/suppliers/${sup.id}/suggest-products`, sara, {})).status).toBe(409);

    await enableAi();
    mockAi();
    aiReply = { items: [
      { productId: pa.id, confidence: 0.9, reason: "کاغذ می‌فروشد" },
      { productId: pb.id, confidence: 0.2, reason: "ضعیف" },
      { productId: 987654, confidence: 0.99, reason: "شناسهٔ ساختگی" },
    ] };
    const res = await json(await post(`/suppliers/${sup.id}/suggest-products`, sara, {}));
    expect(res.suggested).toBe(1);
    const d = await json(await call(`/suppliers/${sup.id}`, { cookie: sara }));
    expect(d.productSuggestions).toEqual([{ productId: pa.id, name: "کاغذ A4", source: "ai", confidence: 0.9, reason: "کاغذ می‌فروشد" }]);
    // تأیید ← برچسب با منبع ai
    await post(`/suppliers/${sup.id}/product-suggestions/${pa.id}`, sara, { action: "accept" });
    expect((await json(await call(`/suppliers/${sup.id}`, { cookie: sara }))).productItems[0]).toMatchObject({ name: "کاغذ A4", source: "ai" });
  });

  it("discovery queries include request products and keywords after the title; market category param with fallback", async () => {
    expect(resolveQueries({ title: "هیتر", product: "گرمایشی", searchQueries: [], products: [{ name: "گرمایشی", keywords: ["بخاری", "شومینه", "رادیاتور"] }] }))
      .toEqual(["هیتر", "گرمایشی", "بخاری", "شومینه"]);
    expect(resolveQueries({ title: "هیتر", product: null, searchQueries: ["هیتر برقی"], products: [{ name: "گرمایشی", keywords: [] }] })).toEqual(["هیتر برقی"]);

    const seen: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const u = String(input);
      seen.push(u);
      if (u.includes("api.torob.com/v4/base-product/search")) return Response.json({ results: u.includes("category=3457") ? [] : [{ name1: "x", more_info_url: "https://api.torob.com/v4/base-product/details/?x=1" }] });
      return new Response("{}", { status: 404 });
    });
    const logs: string[] = [];
    await searchTorob("خودکار", { products: 3, shopsPerProduct: 2, category: "3457" }, (m) => logs.push(m));
    expect(seen.filter((u) => u.includes("/search/"))).toHaveLength(2);
    expect(seen[0]).toContain("category=3457");
    expect(seen[1]).not.toContain("category=");
    expect(logs.join(" ")).toContain("بدون دسته");
    seen.length = 0;
    await searchTorob("خودکار", { products: 3, shopsPerProduct: 2, category: "bad;1" }, () => undefined);
    expect(seen[0]).not.toContain("category=");
  });

  it("AI scoring prompt carries the need products, keywords, category path, company activity and catalog products", async () => {
    await enableAi();
    const top = await json(await post("/catalog/categories", sara, { name: "خانه" }));
    const sub = await json(await post("/catalog/categories", sara, { name: "آشپزخانه", parentId: top.id }));
    const pot = await json(await post("/catalog/products", sara, { name: "قابلمه", categoryId: sub.id }));
    await patch(`/catalog/products/${pot.id}`, sara, { keywords: ["دیگ"] });
    const sup = await json(await post("/suppliers", sara, { name: "ظرف‌سرا", domain: "zarf-sara.ir", productIds: [pot.id] }));
    await db.execute(sql`insert into company_profiles (domain, name, status, activity) values ('zarf-sara.ir', 'ظرف‌سرا', 'done', 'فروش ظروف آشپزخانه')`);
    const r = await json(await post("/requests", sara, { title: "ظروف پخت‌وپز", productIds: [pot.id] }));
    const bodies: any[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith("/chat/completions")) {
        bodies.push(JSON.parse(String(init?.body)));
        return Response.json({ model: "x/m", choices: [{ message: { content: JSON.stringify({ items: [{ id: 0, answers: { ai_relevance: { value: 0.8, note: "ok" } } }] }) } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0 } });
      }
      throw new Error("ENOTFOUND");
    });
    const raws: RawCandidate[] = [{ name: "ظرف‌سرا", domain: "zarf-sara.ir", sources: ["torob"], rank: 0, evidence: [], existingSupplierId: sup.id }];
    const ok = await attachAiAnswers(deps, defaultScoringConfig(), await loadNeed(db, r.id), raws, () => undefined, r.id);
    expect(ok).toBe(true);
    const user = JSON.parse(bodies[0].messages[1].content);
    expect(user.need.essentials).toMatchObject({ title: "ظروف پخت‌وپز", products: [{ name: "قابلمه", keywords: ["دیگ"] }] });
    expect(user.need.category).toMatchObject({ path: "خانه › آشپزخانه" });
    expect(user.stores[0]).toMatchObject({ activity: "فروش ظروف آشپزخانه", catalogProducts: ["قابلمه"] });
  });
});
