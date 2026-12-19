import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { vi } from "vitest";
import { defaultScoringConfig, normalizeProgress, emptyJobProgress } from "@triboon/shared";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { discoveryCandidates, discoveryJobs } from "./db/schema";
import { collectInternalCandidates } from "./discovery/history";
import { checkSeoActivity, clearSeoCache } from "./scoring/seo";
import { seoChecks } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("barter history (integration)", () => {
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
  let admin: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
  });
  afterAll(async () => { await close(); });

  it("flags Yektanet barter on a supplier; list and detail expose barterWith and the barter filter works", async () => {
    const yek = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "ناریجه", domain: "narijeh.ir", yektanetBarter: true } }));
    const plain = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "فروشگاه عادی", domain: "plain-shop.ir" } }));
    const list = await json(await call("/suppliers", { cookie: admin }));
    expect(list.items.find((s: any) => s.id === yek.id).barterWith).toEqual(["yektanet"]);
    expect(list.items.find((s: any) => s.id === plain.id).barterWith).toEqual([]);
    const filtered = await json(await call("/suppliers?barter=yektanet", { cookie: admin }));
    expect(filtered.items.map((s: any) => s.id)).toEqual([yek.id]);
    expect((await json(await call("/suppliers?barter=triboon", { cookie: admin }))).total).toBe(0);
    const detail = await json(await call(`/suppliers/${yek.id}`, { cookie: admin }));
    expect(detail).toMatchObject({ yektanetBarter: true, barterWith: ["yektanet"] });
    // برگرداندن پرچم
    expect((await call(`/suppliers/${yek.id}`, { method: "PATCH", cookie: admin, body: { yektanetBarter: false } })).status).toBe(200);
    expect((await json(await call(`/suppliers/${yek.id}`, { cookie: admin }))).barterWith).toEqual([]);
    await call(`/suppliers/${yek.id}`, { method: "PATCH", cookie: admin, body: { yektanetBarter: true } });
  });

  it("saves a hand-written company profile (no LLM) and exposes it", async () => {
    const put = await call("/discovery/profile", { method: "PUT", cookie: admin, body: { domain: "https://www.narijeh.ir/about", name: "ناریجه", summary: "تولیدکنندهٔ ناهار و غذای آماده برای شرکت‌ها.", activity: "غذای آماده", phones: ["02112345678"], sources: ["https://narijeh.ir"] } });
    expect(put.status).toBe(200);
    const prof = await json(await call("/discovery/profile/narijeh.ir", { cookie: admin }));
    expect(prof).toMatchObject({ status: "done", name: "ناریجه", activity: "غذای آماده" });
    expect((await call("/discovery/profile", { method: "PUT", cookie: admin, body: { domain: "x.ir", summary: "کوتاه" } })).status).toBe(400);
  });

  it("collects internal suppliers close to the need (barter ones tagged), skips unrelated, group-only and already-pipelined ones", async () => {
    const prod = await json(await call("/catalog/products", { method: "POST", cookie: admin, body: { name: "ناهار شرکتی" } }));
    const sup = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "ناهار سبز", domain: "nahar-sabz.ir", yektanetBarter: true, productIds: [prod.id] } }));
    const other = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "بدون سابقه", domain: "no-history.ir", productIds: [prod.id] } }));
    const unrelatedProd = await json(await call("/catalog/products", { method: "POST", cookie: admin, body: { name: "دستگاه ذوب طلا" } }));
    const unrelated = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "طلاسازی", domain: "tala-saz.ir", productIds: [unrelatedProd.id] } }));
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "ناهار همکاران", productIds: [prod.id] } }));
    const logs: string[] = [];
    const first = await collectInternalCandidates(deps, { requestId: req.id, cfg: defaultScoringConfig(), log: (m) => logs.push(m) });
    const byId = new Map(first.raws.map((r) => [r.existingSupplierId, r]));
    expect(byId.get(sup.id)?.sources).toEqual(["history"]); // سابقهٔ تهاتر یکتانت
    expect(byId.get(other.id)?.sources).toEqual(["internal"]); // هم‌محصول ولی بدون سابقه، حالا هم وارد می‌شود
    expect(byId.has(unrelated.id)).toBe(false); // نامرتبط
    expect(first.barter).toBeGreaterThanOrEqual(1);
    // کاندید همین نیاز دوباره جمع نمی‌شود، سرنخ‌دار هم نه
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, query: "ناهار", status: "done" }).returning({ id: discoveryJobs.id });
    await db.insert(discoveryCandidates).values({ jobId: job.id, requestId: req.id, name: "ناهار سبز", domain: "nahar-sabz.ir", source: "history", score: 50, existingSupplierId: sup.id });
    await call(`/requests/${req.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [other.id] } });
    const second = await collectInternalCandidates(deps, { requestId: req.id, cfg: defaultScoringConfig() });
    expect(second.raws.some((r) => r.existingSupplierId === sup.id)).toBe(false);
    expect(second.raws.some((r) => r.existingSupplierId === other.id)).toBe(false);
  });

  it("a request without a product takes the catalog product named in its title, so a shared generic word (کارت) no longer pulls in unrelated suppliers", async () => {
    const gpu = await json(await call("/catalog/products", { method: "POST", cookie: admin, body: { name: "کارت گرافیک" } }));
    const gift = await json(await call("/catalog/products", { method: "POST", cookie: admin, body: { name: "کارت هدیه" } }));
    const gpuShop = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "گرافیک شاپ", domain: "gpu-shop.ir", productIds: [gpu.id] } }));
    const giftShop = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "کادومون", domain: "kadomoon-t.ir", yektanetBarter: true, productIds: [gift.id] } }));
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "کارت گرافیک AMD Radeon RX 9070 GRE" } }));
    const { inferRequestProducts } = await import("./catalog/suggest");
    expect(await inferRequestProducts(deps, req.id)).toEqual(["کارت گرافیک"]);
    expect(await inferRequestProducts(deps, req.id)).toEqual([]); // دوباره چیزی اضافه نمی‌شود
    const got = await collectInternalCandidates(deps, { requestId: req.id, cfg: defaultScoringConfig() });
    const ids = got.raws.map((r) => r.existingSupplierId);
    expect(ids).toContain(gpuShop.id);
    expect(ids).not.toContain(giftShop.id); // فقط یک کلمهٔ مشترک
  });

  it("backlink check: a failed or unconfigured search is never cached; a good result is cached 30 days in the database", async () => {
    await call("/settings/seo.openPageRankKey", { method: "PUT", cookie: admin, body: { value: "opr-test-key" } });
    // جست‌وجو تنظیم نیست: معیار بررسی نمی‌شود و چیزی ماندگار نمی‌شود
    clearSeoCache();
    const none = await checkSeoActivity(deps, "cache-me.ir", "کش‌می");
    expect(none).toMatchObject({ facts: null, status: "no_search" });
    expect(await db.select().from(seoChecks).where(sql`domain = 'cache-me.ir'`)).toHaveLength(0);

    for (const [k, v] of [["discovery.webSearchProvider", "google_cse"], ["discovery.webSearchKey", "k"], ["discovery.googleCx", "cx"]]) await call(`/settings/${k}`, { method: "PUT", cookie: admin, body: { value: v } });
    let searches = 0, oprCalls = 0, searchFails = true;
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const u = String(input);
      if (u.includes("googleapis.com")) { searches++; return searchFails ? new Response("{}", { status: 500 }) : Response.json({ items: [{ link: "https://cache-me.ir/about", title: "درباره" }] }); }
      if (u.includes("openpagerank.keywordseverywhere.com")) { oprCalls++; return Response.json({ response: [{ status_code: 200, domain: "cache-me.ir", page_rank_decimal: 4.2 }] }); }
      throw new Error("ENOTFOUND");
    });
    try {
      // جست‌وجو خطا می‌دهد (هر پرسش یک بار دوباره امتحان می‌شود): شکست است و کش نمی‌شود
      const failed = await checkSeoActivity(deps, "cache-me.ir", "کش‌می");
      expect(failed).toMatchObject({ facts: null, status: "error" });
      expect(searches).toBe(6); // ۳ عبارت × ۲ تلاش
      expect(await db.select().from(seoChecks).where(sql`domain = 'cache-me.ir'`)).toHaveLength(0);

      searchFails = false; searches = 0;
      const ok = await checkSeoActivity(deps, "cache-me.ir", "کش‌می");
      expect(ok.status).toBe("ok");
      expect(ok.facts).toMatchObject({ referringHosts: 0, reportageHosts: 0, opr: 4.2 });
      expect(searches).toBe(3);
      clearSeoCache(); // مثل ری‌استارت سرور: فقط کش دیتابیس می‌ماند
      expect((await checkSeoActivity(deps, "cache-me.ir", "کش‌می")).facts?.opr).toBe(4.2);
      expect(searches).toBe(3); // جست‌وجوی تازه‌ای نشد
      // یک ماه (و یک روز) بعد دوباره بررسی می‌شود
      await db.update(seoChecks).set({ checkedAt: new Date(Date.now() - 31 * 86_400_000) }).where(sql`domain = 'cache-me.ir'`);
      clearSeoCache();
      await checkSeoActivity(deps, "cache-me.ir", "کش‌می");
      expect(searches).toBe(6);
      expect(oprCalls).toBe(2);
    } finally { vi.unstubAllGlobals(); }
  });

  it("Serper.dev is a supported search provider (organic results become hits; HTTP errors surface)", async () => {
    const { rawWebSearch } = await import("./discovery/websearch");
    for (const [k, v] of [["discovery.webSearchProvider", "serper"], ["discovery.webSearchKey", "serper-test-key"]]) expect((await call(`/settings/${k}`, { method: "PUT", cookie: admin, body: { value: v } })).status).toBe(200);
    let seen: { url: string; key: string | null; body: string } | null = null;
    let fail = false;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      seen = { url: String(input), key: new Headers(init?.headers).get("x-api-key"), body: String(init?.body) };
      return fail ? Response.json({ message: "Not enough credits" }, { status: 400 }) : Response.json({ organic: [{ link: "https://a.ir/x", title: "الف" }, { link: "https://b.ir/y", title: "ب" }] });
    });
    try {
      const r = await rawWebSearch(deps, "کانکس نگهبانی");
      expect(r.provider).toBe("serper");
      expect(r.hits.map((h) => h.link)).toEqual(["https://a.ir/x", "https://b.ir/y"]);
      expect(seen).toMatchObject({ url: "https://google.serper.dev/search", key: "serper-test-key" });
      expect(JSON.parse(seen!.body)).toMatchObject({ q: "کانکس نگهبانی", gl: "ir", hl: "fa" });
      // با رلهٔ Cloudflare، درخواست به آدرس رله می‌رود (برای IPهای مسدود)
      await call("/settings/discovery.searchRelayUrl", { method: "PUT", cookie: admin, body: { value: "https://relay.example.workers.dev/p3fix/" } });
      await rawWebSearch(deps, "از طریق رله");
      expect(seen!.url).toBe("https://relay.example.workers.dev/p3fix/serper/search");
      await call("/settings/discovery.searchRelayUrl", { method: "PUT", cookie: admin, body: { value: "" } });
      fail = true;
      await expect(rawWebSearch(deps, "x")).rejects.toThrow(/Serper 400.*Not enough credits/);
    } finally {
      vi.unstubAllGlobals();
      for (const [k, v] of [["discovery.webSearchProvider", "none"]]) await call(`/settings/${k}`, { method: "PUT", cookie: admin, body: { value: v } });
    }
  });

  it("search connection test reports the provider state: missing choice, bad key, success", async () => {
    const preview = async () => json(await call("/integrations/search/test", { method: "POST", cookie: admin, body: {} }));
    const test = async () => json(await call("/integrations/search/test", { method: "POST", cookie: admin, body: { confirmPaid: true } }));
    await call("/settings/discovery.webSearchProvider", { method: "PUT", cookie: admin, body: { value: "none" } });
    const gate = await preview();
    expect(gate.ok).toBe(false);
    expect(gate.needsConfirm).toBe(true);
    const none = await test();
    expect(none.ok).toBe(false);
    expect(none.engines[0].message).toContain("ارائه‌دهنده‌ای ذخیره نشده");
    for (const [k, v] of [["discovery.webSearchProvider", "serper"], ["discovery.webSearchKey", "k-test"]]) await call(`/settings/${k}`, { method: "PUT", cookie: admin, body: { value: v } });
    let status = 401;
    vi.stubGlobal("fetch", async () => status === 200 ? Response.json({ organic: [{ link: "https://a.ir", title: "الف" }] }) : Response.json({ message: "Unauthorized" }, { status }));
    try {
      const bad = await test();
      expect(bad.ok).toBe(false);
      expect(bad.engines[0].message).toContain("کلید نامعتبر");
      status = 200;
      const good = await test();
      expect(good).toMatchObject({ ok: true, message: expect.stringContaining("جست‌وجوی وب کار می‌کند") });
      expect(good.engines[0]).toMatchObject({ label: "Serper.dev", ok: true, results: 1 });
    } finally {
      vi.unstubAllGlobals();
      await call("/settings/discovery.webSearchProvider", { method: "PUT", cookie: admin, body: { value: "none" } });
    }
  });

  it("old progress without the history stage is normalised", () => {
    const old = emptyJobProgress();
    delete (old.stages as Record<string, unknown>).history;
    expect(normalizeProgress(old).stages.history.state).toBe("skipped");
  });
});
