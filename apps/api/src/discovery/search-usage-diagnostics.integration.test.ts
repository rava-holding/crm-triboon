import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { rawWebSearch } from "./websearch";
import { createJobSearchDedupe } from "./job-search-dedupe";
import { jobCostBreakdown } from "./job-cost";
import { barterRequests, budgetReservations, discoveryJobs, searchUsage } from "../db/schema";
import type { AppDeps } from "../context";
import { clearBudgetLedgerProbe } from "./paid-budget-hub";

const url = process.env.TEST_DATABASE_URL;

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => {
    if (key === "discovery.webSearchProvider") return "serper";
    if (key === "discovery.usdPerSearchCredit") return 0.002;
    if (key === "discovery.dailySearchUsdCap") return 50;
    return null;
  }),
  readSecret: vi.fn(async (_deps, key: string) => (key === "discovery.webSearchKey" ? "test-key" : null)),
}));

describe.skipIf(!url)("search_usage migration 0059 diagnostics", () => {
  const { db, close } = createDb(url!);
  const deps: AppDeps = { db, secretKey: randomBytes(32), secureCookies: false };

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    clearBudgetLedgerProbe();
    const usageCount = await db.execute<{ n: string }>(sql`select count(*)::text n from search_usage`);
    expect(Number(usageCount[0]?.n ?? 0)).toBe(0);
    const cols = await db.execute<{ column_name: string }>(sql`
      select column_name from information_schema.columns where table_name = 'search_usage' and column_name in ('error_kind', 'http_status', 'cache_hit')`);
    expect(cols.map((c) => c.column_name).sort()).toEqual(["cache_hit", "error_kind", "http_status"]);
  });
  afterAll(async () => { await close(); vi.unstubAllGlobals(); });

  async function insertTestJob(): Promise<number> {
    const [req] = await db.insert(barterRequests).values({
      code: `SU-${randomBytes(4).toString("hex")}`,
      title: "تست جست‌وجو",
      status: "open",
      kind: "purchase",
    }).returning({ id: barterRequests.id });
    const [job] = await db.insert(discoveryJobs).values({
      requestId: req!.id,
      status: "running",
      query: "تست",
    }).returning({ id: discoveryJobs.id });
    return job!.id;
  }

  it("records error_kind and http_status on failed search without credits", async () => {
    await db.execute(sql`truncate search_usage`);
    await db.execute(sql`truncate budget_reservations`);
    const jobId = await insertTestJob();
    vi.stubGlobal("fetch", async () => new Response("bad", { status: 429 }));
    await expect(rawWebSearch(deps, "query-fail", undefined, { purpose: "seo", jobId })).rejects.toThrow();
    const rows = await db.select().from(searchUsage);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.ok).toBe(false);
    expect(rows[0]!.credits).toBe(0);
    expect(rows[0]!.errorKind).toBe("rate_limit");
    expect(rows[0]!.httpStatus).toBe(429);
    expect(rows[0]!.cacheHit).toBe(false);
  });

  it("cache_hit rows do not consume credits and concurrent dedupe uses one fetch", async () => {
    await db.execute(sql`truncate search_usage`);
    await db.execute(sql`truncate budget_reservations`);
    const jobId = await insertTestJob();
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      calls++;
      return new Response(JSON.stringify({ organic: [{ link: "https://a.ir/", title: "a" }] }), { status: 200 });
    });
    const dedupe = createJobSearchDedupe();
    await Promise.all([
      rawWebSearch(deps, "dup-q", undefined, { purpose: "seo_insights", jobId, searchDedupe: dedupe }),
      rawWebSearch(deps, "dup-q", undefined, { purpose: "seo_insights", jobId, searchDedupe: dedupe }),
    ]);
    expect(calls).toBe(1);
    const rows = await db.select().from(searchUsage).where(sql`${searchUsage.jobId} = ${jobId}`);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.cacheHit).length).toBe(1);
    expect(rows.reduce((s, r) => s + r.credits, 0)).toBe(1);
    const cost = await jobCostBreakdown(deps, jobId);
    expect(cost.searchCreditsSeoInsights).toBe(1);
    expect(cost.searchCacheHits).toBe(1);
  });

  it("keeps the first reservation after a dispatched 500 and spends a separate retry", async () => {
    await db.execute(sql`truncate search_usage`);
    await db.execute(sql`truncate budget_reservations`);
    const jobId = await insertTestJob();
    const dedupe = createJobSearchDedupe();
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      calls++;
      if (calls === 1) return new Response("err", { status: 500 });
      return new Response(JSON.stringify({ organic: [] }), { status: 200 });
    });
    await rawWebSearch(deps, "retry-q", undefined, { purpose: "seo", jobId, searchDedupe: dedupe });
    expect(calls).toBe(2);
    const rows = await db.select().from(budgetReservations).where(eq(budgetReservations.jobId, jobId));
    expect(rows).toHaveLength(2);
    const held = rows.find((r) => !r.idempotencyKey.endsWith("|retry"));
    const retry = rows.find((r) => r.idempotencyKey.endsWith("|retry"));
    expect(held?.status).toBe("completed");
    expect(held?.providerDispatchedAt).not.toBeNull();
    expect(retry?.status).toBe("completed");
    const usage = await db.select().from(searchUsage).where(eq(searchUsage.jobId, jobId));
    expect(usage.reduce((s, r) => s + r.credits, 0)).toBe(2);
  });
});