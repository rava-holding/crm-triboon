import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, isNull, sql } from "drizzle-orm";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { seedCatalog } from "../db/seed-catalog";
import { categories, products, users } from "../db/schema";
import { hashPassword } from "../lib/password";
import { useFetchTransportForTests } from "../lib/safe-fetch";
import { squashKey } from "@triboon/shared";
import { clearSuggestCacheForTests } from "./suggest";

useFetchTransportForTests({ trustHost: () => true });

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("request smart suggest (phase 2)", () => {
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

  let admin: string;
  let sara: string;
  let aiCalls = 0;
  let aiReply: unknown = {};
  let lastAiBody: string | null = null;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.insert(users).values({ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") });
    [admin, sara] = await Promise.all([login("admin", "admin-pass-123"), login("sara", "sara-pass-123")]);
    await seedCatalog(db);
    await db.execute(sql`delete from ai_providers`);
    await call("/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "sk-or-test" } });
    await call("/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "x/m" } });
  });
  afterEach(() => { vi.unstubAllGlobals(); clearSuggestCacheForTests(); aiCalls = 0; lastAiBody = null; });
  afterAll(async () => { await close(); });

  const mockAi = () => vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    if (u.includes("/chat/completions")) {
      aiCalls++;
      lastAiBody = typeof init?.body === "string" ? init.body : null;
      return Response.json({ model: "x/m", choices: [{ message: { content: JSON.stringify(aiReply) } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0 } });
    }
    throw new Error("ENOTFOUND");
  });

  const suggest = (title: string, kind: string | null = "goods", forceAi = false) =>
    call("/catalog/suggest", { method: "POST", cookie: sara, body: { title, kind, ...(forceAi ? { forceAi: true } : {}) } });

  it("existing category via exact product title — no AI", async () => {
    const [mic] = await db.select().from(products).where(eq(products.name, "میکروفون"));
    mockAi();
    const r = await json(await suggest(`خرید ${mic.name} برای استودیو`));
    expect(r.products.map((p: { id: number }) => p.id)).toContain(mic.id);
    expect(aiCalls).toBe(0);
  });

  it("forceAi skips local exact match and calls the configured model", async () => {
    const [mic] = await db.select({ id: products.id, categoryId: products.categoryId, name: products.name }).from(products).where(eq(products.name, "میکروفون"));
    await call("/settings/ai.suggestModel", { method: "PUT", cookie: admin, body: { value: "x/m" } });
    aiReply = { products: [{ productId: mic.id, confidence: 0.9 }], categoryId: mic.categoryId, uncertain: false, reason: "از مدل" };
    mockAi();
    const r = await json(await call("/catalog/suggest", { method: "POST", cookie: sara, body: { title: `خرید ${mic.name} برای استودیو`, kind: "goods", forceAi: true } }));
    expect(aiCalls).toBe(1);
    expect(r.products.map((p: { id: number }) => p.id)).toContain(mic.id);
    expect(lastAiBody).toContain('"model":"x/m"');
  });

  it("category keyword / synonym match via local path when possible", async () => {
    const [sub] = await db.select().from(categories).where(eq(categories.name, "تجهیزات صدا"));
    await db.update(categories).set({ keywords: ["میکروفون", "اسپیکر"] }).where(eq(categories.id, sub.id));
    const [p] = await db.insert(products).values({ name: "باند اکتیو", categoryId: sub.id }).returning();
    mockAi();
    const r = await json(await suggest("اسپیکر استیج", "goods"));
    expect(r.categoryId === sub.id || r.categoryProposal || aiCalls === 1).toBe(true);
    await db.delete(products).where(eq(products.id, p.id));
  });

  it("proposes new product and new category from AI; dedupes same title", async () => {
    const [top] = await db.select().from(categories).where(isNull(categories.parentId)).limit(1);
    aiReply = { products: [], categoryId: null, uncertain: false, newProduct: { name: "داکت اسپلیت", categoryId: null }, newCategory: { name: "سرمایش صنعتی", parentId: top.id }, reason: "دستهٔ جدید" };
    mockAi();
    const a = await json(await suggest("داکت اسپلیت 36000 گرین", "goods", true));
    expect(a.proposal).toBeFalsy();
    expect(a.products.map((p: { name: string }) => p.name)).toContain("داکت اسپلیت");
    expect(a.categoryName).toMatch(/سرمایش صنعتی/);
    expect(aiCalls).toBe(1);
    const before = aiCalls;
    const again = await json(await suggest("داکت اسپلیت 36000 گرین", "goods", true));
    expect(aiCalls).toBe(before);
    expect(again.products.map((p: { name: string }) => p.name)).toContain("داکت اسپلیت");
  });

  it("does not duplicate category name on concurrent create", async () => {
    const [top] = await db.select().from(categories).where(isNull(categories.parentId)).limit(1);
    const catName = "دسته تست همزمان فاز۲";
    const body = { title: "نیاز هم‌زمان A", productIds: [], newCategory: { name: catName, parentId: top.id } };
    const body2 = { title: "نیاز هم‌زمان B", productIds: [], newCategory: { name: catName, parentId: top.id } };
    const [r1, r2] = await Promise.all([
      json(await call("/requests", { method: "POST", cookie: sara, body })),
      json(await call("/requests", { method: "POST", cookie: sara, body: body2 })),
    ]);
    expect(r1.categoryId).toBe(r2.categoryId);
    const key = squashKey(catName);
    const all = await db.select().from(categories);
    expect(all.filter((c) => squashKey(c.name) === key).length).toBe(1);
  });

  it("vague title: uncertain without forced categoryId", async () => {
    aiReply = { products: [], categoryId: null, uncertain: true, reason: "عنوان مبهم است", newProduct: null, newCategory: null };
    mockAi();
    const r = await json(await suggest("چیز", "goods", true));
    expect(r.categoryId).toBeNull();
    expect(r.reason).toMatch(/مبهم/);
    expect(r.products.length + (r.uncertain ? 1 : 0)).toBeGreaterThan(0);
  });

  it("API error surfaces as uncertain suggestion (no crash)", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("network"); });
    const r = await json(await suggest("دستگاه ضبط صدا", "goods", true));
    expect(r.reason).toMatch(/network|Provider|نامشخص/i);
    expect(r.products).toEqual([]);
    expect(r.uncertain).toBe(true);
    expect(await db.select().from(products).where(eq(products.name, "دستگاه ضبط صدا"))).toHaveLength(0);
  });

  it("classifies an exact unclassified product once and reuses both ids after cache eviction", async () => {
    const [box] = await db.insert(products).values({ name: "جعبه" }).returning();
    aiReply = { products: [], newCategory: { name: "بسته‌بندی سفارشی", parentId: null }, uncertain: false };
    mockAi();
    const first = await json(await suggest("جعبه"));
    expect(first.categoryId).toBeTruthy();
    expect(first.products).toEqual([{ id: box.id, name: "جعبه", categoryId: first.categoryId }]);
    clearSuggestCacheForTests();
    const next = await json(await suggest("جعبه"));
    expect(next.products).toEqual(first.products);
    expect(next.categoryId).toBe(first.categoryId);
    expect(aiCalls).toBe(1);
  });

  it("clarifies a gift card and persists only a platform-specific digital product", async () => {
    expect((await json(await suggest("گیفت کارت"))).uncertain).toBe(true);
    const first = await json(await suggest("گیفت کارت اپل"));
    expect(first.products.map((p: { name: string }) => p.name)).toEqual(["گیفت کارت اپل"]);
    expect(first.categoryId).toBeTruthy();
    clearSuggestCacheForTests();
    expect((await json(await suggest("گیفت کارت اپل"))).products).toEqual(first.products);
  });

  it("persists a distinct product and category despite a broad prefix match", async () => {
    aiReply = { products: [], newProduct: { name: "جعبه پیتزا", categoryId: null },
      newCategory: { name: "بسته بندی غذای گرم", parentId: null }, uncertain: false };
    mockAi();
    const first = await json(await suggest("جعبه پیتزا"));
    expect(first.products[0].name).toBe("جعبه پیتزا");
    expect(first.categoryId).toBeTruthy();
    clearSuggestCacheForTests();
    expect((await json(await suggest("جعبه پیتزا"))).products).toEqual(first.products);
    expect(aiCalls).toBe(1);
  });

  it("does not persist ambiguous proposals or malformed model output", async () => {
    mockAi();
    for (const reply of [{ products: [], uncertain: true }, { products: "oops", uncertain: false }]) {
      aiReply = { ...reply, newProduct: { name: "مورد نامعلوم" }, newCategory: { name: "گروه نامعلوم" } };
      expect((await json(await suggest("مورد نامعلوم", "goods", true))).uncertain).toBe(true);
    }
    expect(await db.select().from(products).where(eq(products.name, "مورد نامعلوم"))).toHaveLength(0);
    expect(await db.select().from(categories).where(eq(categories.name, "گروه نامعلوم"))).toHaveLength(0);
  });

  it("new category persists after request submit and is reused", async () => {
    const [top] = await db.select().from(categories).where(isNull(categories.parentId)).limit(1);
    const name = "زیردستهٔ پایدار فاز۲";
    const created = await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "نیاز با دستهٔ تازه", newCategory: { name, parentId: top.id } } }));
    expect(created.categoryId).toBeTruthy();
    const again = await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "نیاز دوم همان دسته", newCategory: { name, parentId: top.id } } }));
    expect(again.categoryId).toBe(created.categoryId);
  });

  it("does not send full catalog ids in AI payload — capped candidates", async () => {
    clearSuggestCacheForTests();
    const total = (await db.select().from(products)).length;
    aiReply = { products: [], categoryId: null, uncertain: true, reason: "تست" };
    mockAi();
    await suggest("xyzqwerty-نامشخص-فاز۲-۹۹۹");
    expect(aiCalls).toBe(1);
    expect(lastAiBody).toBeTruthy();
    const reqBody = JSON.parse(lastAiBody!);
    const userMsg = (reqBody.messages as { role: string; content: string }[]).find((m) => m.role === "user")!.content;
    const sent = JSON.parse(userMsg).products ?? [];
    expect(sent.length).toBeLessThan(total);
    expect(sent.length).toBeLessThanOrEqual(55);
  });

  it("legacy requests without newCategory still work", async () => {
    const [p] = await db.select().from(products).limit(1);
    const r = await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "نیاز قدیمی", productIds: [p.id] } }));
    expect(r.id).toBeTruthy();
  });

  it("suggest materializes new category and product in the catalog", async () => {
    const [top] = await db.select().from(categories).where(isNull(categories.parentId)).limit(1);
    const before = (await db.select().from(categories)).length;
    aiReply = { products: [], categoryId: null, uncertain: false, newCategory: { name: "دستهٔ فقط پیشنهاد", parentId: top.id }, reason: "x" };
    mockAi();
    const r = await json(await suggest("کالای رندوم پیشنهاد دسته", "goods", true));
    expect(r.categoryProposal).toBeFalsy();
    expect(r.categoryId).toBeTruthy();
    expect((await db.select().from(categories)).length).toBeGreaterThan(before);
    expect(r.products.length).toBeGreaterThan(0);
  });

  it("PUT details can attach newCategory on successful save", async () => {
    const [top] = await db.select().from(categories).where(isNull(categories.parentId)).limit(1);
    const req = await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "نیاز ویرایش دسته" } }));
    const name = "دسته از ویرایش";
    await json(await call(`/requests/${req.id}/details`, { method: "PUT", cookie: sara, body: { newCategory: { name, parentId: top.id } } }));
    const detail = await json(await call(`/requests/${req.id}`, { cookie: sara }));
    expect(detail.categoryId).toBeTruthy();
  });

  it("matching existing category blocks duplicate newCategory proposal", async () => {
    const [sub] = await db.select().from(categories).where(eq(categories.name, "تجهیزات صدا"));
    aiReply = { products: [], categoryId: sub.id, uncertain: false, newCategory: { name: "تجهیزات صدا", parentId: null }, reason: "ok" };
    mockAi();
    const r = await json(await suggest("ضبط صدا", "goods", true));
    expect(r.categoryId).toBe(sub.id);
    expect(r.categoryProposal).toBeFalsy();
  });
});