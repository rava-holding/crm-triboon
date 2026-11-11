import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { defaultScoringConfig, normalizeProgress, emptyJobProgress } from "@triboon/shared";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { discoveryCandidates, discoveryJobs } from "./db/schema";
import { runHistoryStage } from "./discovery/history";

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

  it("history stage scores past barter vendors that fit the need and saves them as candidates once", async () => {
    const prod = await json(await call("/catalog/products", { method: "POST", cookie: admin, body: { name: "ناهار شرکتی" } }));
    const sup = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "ناهار سبز", domain: "nahar-sabz.ir", yektanetBarter: true, productIds: [prod.id] } }));
    const other = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "بدون سابقه", domain: "no-history.ir", productIds: [prod.id] } }));
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "ناهار همکاران", productIds: [prod.id] } }));
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, query: "ناهار", status: "done" }).returning({ id: discoveryJobs.id });
    const logs: string[] = [];
    const first = await runHistoryStage(deps, { jobId: job.id, requestId: req.id, cfg: defaultScoringConfig(), log: (m) => logs.push(m), skipAi: true });
    expect(first.considered).toBeGreaterThanOrEqual(1);
    const rows = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.requestId, req.id));
    const mine = rows.find((r) => r.domain === "nahar-sabz.ir");
    expect(mine).toMatchObject({ source: "history", existingSupplierId: sup.id });
    expect(mine!.score).toBeGreaterThan(0);
    expect(rows.some((r) => r.existingSupplierId === other.id)).toBe(false); // بدون سابقهٔ تهاتر
    const again = await runHistoryStage(deps, { jobId: job.id, requestId: req.id, cfg: defaultScoringConfig(), log: () => undefined, skipAi: true });
    expect(again.considered).toBe(0); // قبلاً کاندید شده‌اند
  });

  it("old progress without the history stage is normalised", () => {
    const old = emptyJobProgress();
    delete (old.stages as Record<string, unknown>).history;
    expect(normalizeProgress(old).stages.history.state).toBe("skipped");
  });
});
