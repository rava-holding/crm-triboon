import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("catalog (integration)", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;
  const login = async (username: string, password: string) =>
    (await call("/auth/login", { method: "POST", body: { username, password } })).headers.get("set-cookie")!.split(";")[0];
  let sara: string;
  let fin: string;
  let org: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.insert(users).values({ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") });
    await db.insert(users).values([
      { username: "fin", name: "مالی", role: "finance", passwordHash: await hashPassword("fin-pass-123") },
      { username: "org", name: "شرکت", role: "org_member", passwordHash: await hashPassword("org-pass-123") },
    ]);
    [sara, fin, org] = await Promise.all([login("sara", "sara-pass-123"), login("fin", "fin-pass-123"), login("org", "org-pass-123")]);
  });
  afterAll(async () => { await close(); });

  const post = async (path: string, cookie: string, body: unknown) => call(path, { method: "POST", cookie, body });
  const patch = async (path: string, cookie: string, body: unknown) => call(path, { method: "PATCH", cookie, body });

  it("GET /catalog/categories omits empty keywords; includes keywords when set (backward-compatible)", async () => {
    const top = await json(await post("/catalog/categories", sara, { name: "دستهٔ بدون kw" }));
    const sub = await json(await post("/catalog/categories", sara, { name: "زیر با kw", parentId: top.id }));
    await json(await patch(`/catalog/categories/${sub.id}`, sara, { keywords: ["لیوان", "ماگ"] }));
    const list = await json(await call("/catalog/categories", { cookie: sara }));
    const plain = list.find((c: { id: number }) => c.id === top.id);
    const tagged = list.find((c: { id: number }) => c.id === sub.id);
    expect(plain).toMatchObject({ id: top.id, name: "دستهٔ بدون kw", parentId: null });
    expect(plain).not.toHaveProperty("keywords");
    expect(tagged).toMatchObject({ id: sub.id, parentId: top.id, keywords: ["لیوان", "ماگ"] });
  });

  it("limits catalog management to admin/manager/specialist; trees are two levels only", async () => {
    expect((await call("/catalog/tree", { cookie: fin })).status).toBe(403);
    expect((await call("/catalog/tree", { cookie: org })).status).toBe(403);
    expect((await post("/catalog/categories", org, { name: "لوازم" })).status).toBe(403);

    const top = await json(await post("/catalog/categories", sara, { name: "لوازم اداری" }));
    const sub = await json(await post("/catalog/categories", sara, { name: "نوشت‌افزار", parentId: top.id }));
    expect(sub.parentId).toBe(top.id);
    expect((await post("/catalog/categories", sara, { name: "خودکار", parentId: sub.id })).status).toBe(400); // سطح سوم
    expect((await post("/catalog/categories", sara, { name: "لوازم  اداری" })).status).toBe(409); // نام تکراری
    // دسته‌ای که زیردسته دارد زیردسته نمی‌شود
    const other = await json(await post("/catalog/categories", sara, { name: "لوازم خانه" }));
    expect((await call(`/catalog/categories/${top.id}`, { method: "PATCH", cookie: sara, body: { parentId: other.id } })).status).toBe(409);
    expect((await call(`/catalog/categories/${top.id}`, { method: "PATCH", cookie: sara, body: { parentId: top.id } })).status).toBe(400);
    const tree = await json(await call("/catalog/tree", { cookie: sara }));
    expect(tree.categories.find((x: any) => x.id === sub.id)).toMatchObject({ parentId: top.id });
    expect((await json(await call("/suppliers/filters", { cookie: sara }))).categories.find((x: any) => x.id === sub.id)).toMatchObject({ parentId: top.id });
  });

  it("refuses deleting used categories/products; merging moves suppliers and requests and aliases the old name", async () => {
    const top = await json(await post("/catalog/categories", sara, { name: "دیجیتال" }));
    const sub = await json(await post("/catalog/categories", sara, { name: "صوتی", parentId: top.id }));
    const sub2 = await json(await post("/catalog/categories", sara, { name: "تصویری", parentId: top.id }));
    const mic = await json(await post("/catalog/products", sara, { name: "میکروفون", categoryId: sub.id }));
    const mic2 = await json(await post("/catalog/products", sara, { name: "میکروفن", categoryId: null }));
    const speaker = await json(await post("/catalog/products", sara, { name: "بلندگو", categoryId: sub.id }));
    const cam = await json(await post("/catalog/products", sara, { name: "دوربین", categoryId: sub2.id }));

    expect((await call(`/catalog/categories/${top.id}`, { method: "DELETE", cookie: sara, body: {} })).status).toBe(409); // زیردسته دارد
    expect((await call(`/catalog/categories/${sub.id}`, { method: "DELETE", cookie: sara, body: {} })).status).toBe(409); // محصول دارد
    expect((await call(`/catalog/products/${mic.id}`, { method: "PATCH", cookie: sara, body: { name: "میکروفن" } })).status).toBe(409);

    const s1 = await json(await post("/suppliers", sara, { name: "فروشگاه صدا", domain: "sada.ir", productIds: [mic2.id] }));
    const r = await json(await post("/requests", sara, { title: "میکروفون", productId: mic2.id }));
    expect((await call(`/catalog/products/${mic2.id}`, { method: "DELETE", cookie: sara, body: {} })).status).toBe(409); // استفاده‌شده

    const merged = await json(await post(`/catalog/products/${mic2.id}/merge`, sara, { intoId: mic.id }));
    expect(merged).toMatchObject({ suppliers: 1, requests: 1 });
    const detail = await json(await call(`/suppliers/${s1.id}`, { cookie: sara }));
    expect(detail.productItems).toEqual([{ id: mic.id, name: "میکروفون", categoryId: sub.id, source: "manual" }]);
    expect((await json(await call(`/requests/${r.id}`, { cookie: sara }))).productId).toBe(mic.id);
    const again = await json(await post("/catalog/products", sara, { name: "میکروفن" }));
    expect(again).toMatchObject({ id: mic.id, existing: true });
    expect((await post(`/catalog/products/${mic.id}/merge`, sara, { intoId: mic.id })).status).toBe(400);

    // یک محصول بی‌استفاده حذف می‌شود
    expect((await call(`/catalog/products/${cam.id}`, { method: "DELETE", cookie: sara, body: {} })).status).toBe(200);
    expect((await call(`/catalog/categories/${sub2.id}`, { method: "DELETE", cookie: sara, body: {} })).status).toBe(200);

    // امتیاز: هم‌محصول ۱، هم‌دسته ۰٫۶؛ تأمین‌کنندهٔ فقط هم‌گروه (زیردستهٔ خواهر) تطابق حساب نمی‌شود و در فهرست نمی‌آید
    const sib = await json(await post("/catalog/products", sara, { name: "پروژکتور", categoryId: (await json(await post("/catalog/categories", sara, { name: "نمایشگر", parentId: top.id }))).id }));
    const s2 = await json(await post("/suppliers", sara, { name: "فروشگاه نمایش", domain: "namayesh.ir", productNames: ["پروژکتور"] }));
    const s3 = await json(await post("/suppliers", sara, { name: "فروشگاه بلندگو", domain: "boolandgoo.ir", productIds: [speaker.id] }));
    const cands = await json(await call(`/requests/${r.id}/candidates`, { cookie: sara }));
    const byId = new Map<string, any>(cands.map((x: any) => [x.supplierId, x]));
    const note = (id: string) => byId.get(id)?.breakdown.find((b: any) => b.label === "تطابق محصول")?.note;
    expect(note(s1.id)).toBe("تطابق دقیق محصول");
    // هم‌دسته بدون تطابق دقیق محصول و بدون تأیید مدل، از دروازهٔ ارتباط رد می‌شود.
    expect(byId.has(s3.id)).toBe(false);
    expect(byId.has(s2.id)).toBe(false);
    expect(sib.id).toBeGreaterThan(0);
  });

  it("supplier productIds/productNames on create and patch (replace list); invalid id → 400", async () => {
    const p1 = await json(await post("/catalog/products", sara, { name: "کاغذ" }));
    const p2 = await json(await post("/catalog/products", sara, { name: "گلاسه" }));
    expect((await post("/suppliers", sara, { name: "چاپخانه", domain: "chap.ir", productIds: [999999] })).status).toBe(400);
    const s = await json(await post("/suppliers", sara, { name: "چاپخانه", domain: "chap.ir", productIds: [p1.id, p2.id] }));
    expect((await json(await call(`/suppliers/${s.id}`, { cookie: sara }))).products).toEqual(["کاغذ", "گلاسه"]);
    expect((await call(`/suppliers/${s.id}`, { method: "PATCH", cookie: sara, body: { productIds: [p2.id], city: "تهران" } })).status).toBe(200);
    expect((await json(await call(`/suppliers/${s.id}`, { cookie: sara }))).products).toEqual(["گلاسه"]);
    expect((await call(`/suppliers/${s.id}`, { method: "PATCH", cookie: sara, body: { productIds: [123456] } })).status).toBe(400);
    // نام‌ها: محصول ناموجود ساخته می‌شود
    expect((await call(`/suppliers/${s.id}`, { method: "PATCH", cookie: sara, body: { productNames: ["مقوا"] } })).status).toBe(200);
    expect((await json(await call(`/suppliers/${s.id}`, { cookie: sara }))).products).toEqual(["مقوا"]);
    // فیلتر دستهٔ سطح‌اول زیردسته‌ها را هم می‌گیرد
    const top = await json(await post("/catalog/categories", sara, { name: "چاپ" }));
    const sub = await json(await post("/catalog/categories", sara, { name: "کاغذی", parentId: top.id }));
    await call(`/catalog/products/${p2.id}`, { method: "PATCH", cookie: sara, body: { categoryId: sub.id } });
    await call(`/suppliers/${s.id}`, { method: "PATCH", cookie: sara, body: { productIds: [p2.id] } });
    const list = await json(await call(`/suppliers?categoryId=${top.id}`, { cookie: sara }));
    expect(list.items.map((x: any) => x.id)).toContain(s.id);
  });
});
