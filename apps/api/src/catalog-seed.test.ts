import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { seedCatalog, CATALOG } from "./db/seed-catalog";
import { categories, products, users } from "./db/schema";
import { hashPassword } from "./lib/password";
import { useFetchTransportForTests } from "./lib/safe-fetch";
useFetchTransportForTests({ trustHost: () => true });

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("catalog seed + request suggestions (integration)", () => {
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
  let org: string;
  let aiReply: unknown = {};

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.insert(users).values({ username: "org", name: "شرکت", role: "org_member", passwordHash: await hashPassword("org-pass-123") });
    [admin, org] = await Promise.all([login("admin", "admin-pass-123"), login("org", "org-pass-123")]);
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  afterAll(async () => { await close(); });

  it("is additive and idempotent: existing products keep name and category, uncategorised ones get one, a second run adds nothing", async () => {
    const [top] = await db.insert(categories).values({ name: "صوتی و تصویری" }).returning();
    const [other] = await db.insert(categories).values({ name: "سفر و تور" }).returning();
    await db.insert(products).values([
      { name: "میکروفون", categoryId: other.id }, // دستهٔ «غلط» موجود دست نمی‌خورد
      { name: "لوازم تحریر", categoryId: null },
    ]);
    const first = await seedCatalog(db);
    expect(first.categories).toBeGreaterThan(50);
    expect(first.products).toBeGreaterThan(200);
    expect(first.categorized).toBeGreaterThanOrEqual(1);

    // «میکروفون» مستقیم زیر یک دستهٔ اصلی بود؛ به زیردستهٔ دقیقش می‌رود (حتی از دستهٔ اصلیِ دیگر)
    const [mic] = await db.select().from(products).where(eq(products.name, "میکروفون"));
    const [sound] = await db.select().from(categories).where(eq(categories.name, "تجهیزات صدا"));
    expect(mic.categoryId).toBe(sound.id);
    expect(first.moved).toBeGreaterThanOrEqual(1);
    // محصولی که قبلاً زیر زیردسته است دست نمی‌خورد
    const [mine] = await db.insert(categories).values({ name: "دستهٔ دستی من", parentId: top.id }).returning();
    await db.update(products).set({ categoryId: mine.id }).where(eq(products.name, "دستگاه خرد کن"));
    await seedCatalog(db);
    expect((await db.select().from(products).where(eq(products.name, "دستگاه خرد کن")))[0].categoryId).toBe(mine.id);
    const [stat] = await db.select().from(products).where(eq(products.name, "لوازم تحریر"));
    expect(stat.categoryId).not.toBeNull();
    const [reused] = await db.select().from(categories).where(eq(categories.name, "صوتی و تصویری"));
    expect(reused.id).toBe(top.id); // دستهٔ موجود دوباره ساخته نشد
    expect(reused.parentId).toBeNull();

    const second = await seedCatalog(db);
    expect(second).toEqual({ categories: 0, products: 0, categorized: 0, aliases: 0, moved: 0 });
    // دو سطح: هیچ دسته‌ای والدِ والد ندارد
    const all = await db.select().from(categories);
    const byId = new Map(all.map((c) => [c.id, c]));
    expect(all.every((c) => c.parentId == null || byId.get(c.parentId)!.parentId == null)).toBe(true);
    expect(Object.keys(CATALOG).length).toBeGreaterThan(20);
  });

  let aiCalls = 0;
  const mockAi = () => vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    if (String(input).endsWith("/chat/completions")) aiCalls++;
    if (String(input).endsWith("/chat/completions")) return Response.json({ model: "x/m", choices: [{ message: { content: JSON.stringify(aiReply) } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0 } });
    throw new Error("ENOTFOUND");
  });

  it("suggest: 409 without a model; with one it keeps only valid catalog ids and a valid category, works for org_member", async () => {
    const noAi = await call("/catalog/suggest", { method: "POST", cookie: org, body: { title: "دستگاه ضبط صدا", kind: "goods" } });
    expect(noAi.status).toBe(409);

    await call("/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "sk-or-test" } });
    await call("/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "x/m" } });
    const [mic] = await db.select().from(products).where(eq(products.name, "میکروفون"));
    const [sub] = await db.select().from(categories).where(eq(categories.name, "تجهیزات صدا"));
    aiReply = { products: [{ productId: mic.id, confidence: 0.9 }, { productId: 999999, confidence: 0.9 }, { productId: mic.id, confidence: 0.8 }], categoryId: sub.id, reason: "میکروفون کالای صوتی است" };
    mockAi();
    const ok = await json(await call("/catalog/suggest", { method: "POST", cookie: org, body: { title: "دستگاه ضبط صدا برای استودیو", kind: "goods" } }));
    expect(ok.products).toEqual([{ id: mic.id, name: "میکروفون", categoryId: mic.categoryId }]);
    expect(ok.categoryId).toBe(sub.id);
    expect(ok.reason).toContain("میکروفون");

    // نام محصول در عنوان باشد: بدون هیچ پرسشی از مدل، فوری از کاتالوگ
    aiReply = { products: [], categoryId: null };
    mockAi(); aiCalls = 0;
    const local = await json(await call("/catalog/suggest", { method: "POST", cookie: org, body: { title: "خرید میکروفون برای استودیو", kind: "goods" } }));
    expect(local.products.map((p: { id: number }) => p.id)).toContain(mic.id);
    expect(local.reason).toBe("تطابق مستقیم با نام محصول");
    expect(aiCalls).toBe(0);

    aiReply = { products: [], categoryId: 424242 };
    mockAi();
    const none = await json(await call("/catalog/suggest", { method: "POST", cookie: admin, body: { title: "چیز عجیب", kind: null } }));
    // مدل چیزی نخورد و پیشنهادی هم نداد: نام کلی از خود عنوان ساخته می‌شود (کلمه‌های دارای عدد حذف)
    expect(none).toEqual({ proposal: { name: "چیز عجیب", categoryId: null, categoryName: null }, categoryProposal: null, products: [], categoryId: null, categoryName: null, reason: null });

    // هیچ محصولی نخورد: پیشنهاد ساخت محصول تازه (با دستهٔ معتبر)؛ نام تکراری پیشنهاد نمی‌شود و نامعتبر نادیده می‌گیریم
    aiReply = { products: [], categoryId: sub.id, newProduct: { name: "  داکت   اسپلیت  ", categoryId: sub.id } };
    mockAi();
    const prop = await json(await call("/catalog/suggest", { method: "POST", cookie: org, body: { title: "داکت اسپلیت 36000 گرین", kind: "goods" } }));
    expect(prop.products).toEqual([]);
    expect(prop.proposal).toEqual({ name: "داکت اسپلیت", categoryId: sub.id, categoryName: "تجهیزات صدا" });
    aiReply = { products: [], categoryId: null, newProduct: { name: "میکروفون", categoryId: 999999 } };
    mockAi();
    const dupProp = await json(await call("/catalog/suggest", { method: "POST", cookie: org, body: { title: "دستگاه ضبط عجیب", kind: "goods" } }));
    expect(dupProp.proposal).toBeNull(); // همین محصول در کاتالوگ هست
    expect(dupProp.products.map((p: { id: number }) => p.id)).toEqual([mic.id]);
  });
});
