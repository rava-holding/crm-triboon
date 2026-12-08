import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { rawWebSearch } from "./discovery/websearch";
import { resetSerperBalanceCache } from "./discovery/search-usage";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("search usage and credit cap (integration)", () => {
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
  const put = (key: string, value: unknown) => call(`/settings/${key}`, { method: "PUT", cookie: admin, body: { value } });
  let admin: string;
  const serperOk = () => vi.stubGlobal("fetch", async (u: string) => String(u).endsWith("/account")
    ? new Response(JSON.stringify({ balance: 2400 }))
    : new Response(JSON.stringify({ organic: [{ title: "فروشگاه", link: "https://shop.ir/", snippet: "x" }] })));

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await put("discovery.webSearchProvider", "serper");
    await put("discovery.webSearchKey", "test-key-123");
    await put("discovery.usdPerSearchCredit", 0.002);
    await put("discovery.dailySearchUsdCap", 50);
  });
  afterEach(() => { vi.unstubAllGlobals(); resetSerperBalanceCache(); });
  afterAll(async () => { await close(); });

  it("records one credit per ok search with its purpose, and none for failures", async () => {
    serperOk();
    await rawWebSearch(deps, "الف", undefined, { purpose: "seo" });
    vi.stubGlobal("fetch", async () => new Response("no", { status: 500 }));
    await expect(rawWebSearch(deps, "ب", undefined, { purpose: "discovery" })).rejects.toThrow();
    const u = await json(await call("/integrations/search/usage", { cookie: admin }));
    expect(u.used).toBe(1);
    expect(u.byPurpose).toEqual([{ purpose: "seo", searches: 1, credits: 1 }, { purpose: "discovery", searches: 1, credits: 0 }]);
    expect(u.recent).toHaveLength(2);
    expect(u.recent.some((r: any) => !r.ok && r.credits === 0)).toBe(true);
  });

  it("reads the remaining balance from the service when it answers", async () => {
    serperOk();
    const u = await json(await call("/integrations/search/usage", { cookie: admin }));
    expect(u.balance).toBe(2400);
  });

  it("serper sends page field for pagination requests", async () => {
    let body: { page?: number; num?: number } = {};
    vi.stubGlobal("fetch", async (_u: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ organic: [{ title: "a", link: "https://a.ir/" }] }));
    });
    await rawWebSearch(deps, "عبارت آزمایشی", undefined, { purpose: "discovery", page: 2 });
    expect(body.page).toBe(2);
    expect(body.num).toBe(10);
  });

  it("blocks searches once the cap is reached, and counting from now frees it again", async () => {
    serperOk();
    await db.execute(sql`truncate search_usage`);
    await put("discovery.searchCreditCap", 2);
    await rawWebSearch(deps, "ج");
    await rawWebSearch(deps, "ا");
    await expect(rawWebSearch(deps, "د")).rejects.toThrow(/سقف اعتبار/);
    expect((await json(await call("/integrations/search/usage", { cookie: admin }))).pct).toBe(100);
    await db.execute(sql`truncate search_usage`);
    await put("discovery.searchCreditsFrom", new Date(Date.now() - 60_000).toISOString());
    await put("discovery.searchCreditCap", 2000);
    await expect(rawWebSearch(deps, "ه")).resolves.toBeTruthy();
    expect((await json(await call("/integrations/search/usage", { cookie: admin }))).used).toBe(1);
  });
});
