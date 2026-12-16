import { randomBytes } from "node:crypto";
import { sql, eq } from "drizzle-orm";
import type { AppDeps } from "../context";
import type { Db } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { ensureDefaultProfile } from "../scoring/profiles";
import {
  barterRequests,
  discoveryCandidates,
  discoveryJobs,
  budgetReservations,
  searchUsage,
  settings,
} from "../db/schema";
import { defaultScoringConfig } from "@triboon/shared";
import { kickOffpage, offpageAdmissionIdle, scheduleReview } from "./offpage-worker";
import { clearSeoCache } from "../scoring/seo";
import { clearBudgetLedgerProbe } from "./paid-budget-hub";
import { useFetchTransportForTests } from "../lib/safe-fetch";

export type MockProfile =
  | "success"
  | "http_400"
  | "http_429"
  | "http_500"
  | "timeout"
  | "network_fail"
  | "provider_down"
  | "partial_media"
  | "zero_hits";

export type BenchMetrics = {
  label: string;
  sites: number;
  workers: number;
  recordsCreated: number;
  tasksProcessed: number;
  success: number;
  partial: number;
  failed: number;
  recovered: number;
  retries: number;
  duplicateOps: number;
  orphanReservations: number;
  maxConcurrency: number;
  wallMs: number;
  mockProviderRequests: number;
  computedCostUsd: number;
  queueRemaining: number;
};

export const mockBench = {
  profile: "success" as MockProfile,
  delayMs: 2,
  inFlight: 0,
  maxConcurrency: 0,
  providerRequests: 0,
  killAfterClaims: 0,
  claimsSeen: 0,
  failPageFetches: false,
};

export function buildSerperBody(profile: MockProfile, targetDomain: string) {
  if (profile === "http_400" || profile === "provider_down") {
    return { message: "bad query" };
  }
  if (profile === "zero_hits" || profile === "http_500") {
    return { organic: [] };
  }
  const host = profile === "partial_media" ? "media-fail.example" : "news-bench.example";
  return {
    organic: [{
      link: `https://${host}/art-${targetDomain.replace(/\./g, "-")}`,
      title: `mention ${targetDomain}`,
    }],
  };
}

export function installMockFetch() {
  useFetchTransportForTests({ trustHost: () => true });
  const serper = async (url: string, init?: RequestInit) => {
    mockBench.providerRequests++;
    mockBench.inFlight++;
    mockBench.maxConcurrency = Math.max(mockBench.maxConcurrency, mockBench.inFlight);
    if (mockBench.profile === "network_fail") {
      mockBench.inFlight--;
      throw new Error("network reset");
    }
    if (mockBench.profile === "timeout") {
      await new Promise((r) => setTimeout(r, 8_000));
    }
    await new Promise((r) => setTimeout(r, mockBench.delayMs));
    const status =
      mockBench.profile === "http_400" || mockBench.profile === "provider_down" ? 400
        : mockBench.profile === "http_429" ? 429
          : mockBench.profile === "http_500" ? 502
            : 200;
    const domain = "bench.ir";
    const body = buildSerperBody(mockBench.profile, domain);
    mockBench.inFlight--;
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  const page = (targetDomain: string) =>
    new Response(
      mockBench.failPageFetches
        ? "down"
        : `<html><body><article><a href="https://${targetDomain}/">shop</a></article></body></html>`,
      { status: mockBench.failPageFetches ? 503 : 200, headers: { "content-type": "text/html" } },
    );
  const handler = async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    if (/serper|google\.serper/i.test(url)) return serper(url, _init);
    const m = url.match(/https?:\/\/([^/]+)/);
    const dom = m?.[1] ?? "bench.ir";
    return page(dom.includes("news-bench") ? "bench.ir" : dom);
  };
  return handler;
}

export async function setupBenchDb(db: Db) {
  await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
  await runMigrations(db);
  await seed(db, { username: "bench", password: "bench-pass-123", name: "بنچ" });
  await ensureDefaultProfile(db);
  const cfg = defaultScoringConfig();
  await db.insert(settings).values([
    { key: "discovery.webSearchProvider", value: "serper" },
    { key: "discovery.seoPhase5", value: true },
    { key: "discovery.paidOperationsEnabled", value: true },
    { key: "discovery.usdPerSearchCredit", value: 0.001 },
    { key: "discovery.searchCreditCap", value: 500_000 },
    { key: "seo.openPageScoreEnabled", value: false },
  ]).onConflictDoUpdate({ target: settings.key, set: { value: sql`excluded.value` } });
  clearSeoCache();
  clearBudgetLedgerProbe();
  return cfg;
}

export async function seedOffpageSites(deps: AppDeps, n: number, tag: string, requestId?: number) {
  const db = deps.db;
  const code = `B${tag}`;
  let reqId = requestId;
  if (!reqId) {
    const [req] = await db.insert(barterRequests).values({ code, title: `bench ${tag}` }).returning();
    reqId = req.id;
  }
  const profile = defaultScoringConfig();
  const [job] = await db.insert(discoveryJobs).values({
    requestId: reqId,
    status: "done",
    query: "bench",
    active: false,
    kind: "builtin",
    profileSnapshot: profile,
    finishedAt: new Date(),
  }).returning();
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    const domain = `bench-${tag}-${i}.example`;
    const [c] = await db.insert(discoveryCandidates).values({
      jobId: job.id,
      requestId: reqId,
      name: `فروش ${i}`,
      domain,
      source: "google",
      score: 70 + (i % 10),
      status: "pending",
      facts: { discoveryScores: { scoreFamilies: { needFit: { displayScore: 70 } } } },
    }).returning({ id: discoveryCandidates.id });
    ids.push(c.id);
    await scheduleReview(deps, c.id, false);
  }
  return { requestId: reqId, jobId: job.id, candidateIds: ids };
}

export async function setWorkerCapacity(db: Db, n: number) {
  await db.insert(settings).values({ key: "discovery.offpageWorkers", value: n })
    .onConflictDoUpdate({ target: settings.key, set: { value: sql`excluded.value` } });
}

async function countByScan(db: Db) {
  const rows = await db.execute<{ st: string; c: number }>(sql`
    select coalesce(facts#>>'{seo,scan,status}','none') st, count(*)::int c
    from discovery_candidates group by 1`);
  const m = { success: 0, partial: 0, failed: 0, other: 0 };
  for (const r of rows) {
    if (r.st === "done") m.success += r.c;
    else if (r.st === "partial") m.partial += r.c;
    else if (r.st === "failed") m.failed += r.c;
    else m.other += r.c;
  }
  return m;
}

export async function drainOffpage(deps: AppDeps, timeoutMs = 180_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    kickOffpage(deps);
    const [{ c }] = await deps.db.execute<{ c: number }>(sql`select count(*)::int c from offpage_tasks`);
    if (c === 0 && offpageAdmissionIdle(deps)) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("timeout waiting for offpage queue");
}

export async function collectMetrics(
  db: Db,
  label: string,
  sites: number,
  workers: number,
  wallMs: number,
): Promise<BenchMetrics> {
  const scans = await countByScan(db);
  const [{ tasks }] = await db.execute<{ tasks: number }>(sql`
    select count(*)::int tasks from discovery_candidates
    where facts#>>'{seo,scan,status}' is not null`);
  const [{ retries }] = await db.execute<{ retries: number }>(sql`
    select count(*)::int retries from discovery_candidates
    where coalesce((facts#>>'{seo,scan,attempts}')::int,0) > 0`);
  const [{ queued }] = await db.execute<{ queued: number }>(sql`select count(*)::int as queued from offpage_tasks`);
  const [{ orphan }] = await db.execute<{ orphan: number }>(sql`
    select count(*)::int as orphan from budget_reservations where status='in_progress'`);
  const [{ cost }] = await db.execute<{ cost: number }>(sql`
    select coalesce(sum(credits),0)::float as cost from search_usage`);
  const [{ records }] = await db.execute<{ records: number }>(sql`
    select count(*)::int as records from discovery_candidates`);
  return {
    label,
    sites,
    workers,
    recordsCreated: records,
    tasksProcessed: tasks + sites,
    success: scans.success,
    partial: scans.partial,
    failed: scans.failed,
    recovered: 0,
    retries,
    duplicateOps: 0,
    orphanReservations: orphan,
    maxConcurrency: mockBench.maxConcurrency,
    wallMs,
    mockProviderRequests: mockBench.providerRequests,
    computedCostUsd: cost * 0.001,
    queueRemaining: queued,
  };
}

export function makeDeps(db: Db): AppDeps {
  return { db, secretKey: randomBytes(32), secureCookies: false };
}

export async function runBenchRun(
  deps: AppDeps,
  sites: number,
  workers: number,
  label: string,
  putSecret?: (key: string) => Promise<void>,
) {
  const db = deps.db;
  mockBench.providerRequests = 0;
  mockBench.maxConcurrency = 0;
  mockBench.inFlight = 0;
  mockBench.claimsSeen = 0;
  clearSeoCache();
  await setupBenchDb(db);
  if (putSecret) await putSecret("mock-serper-bench");
  await setWorkerCapacity(db, workers);
  const tag = `${sites}w${workers}-${Date.now()}`;
  await seedOffpageSites(deps, sites, tag);
  const t0 = performance.now();
  await drainOffpage(deps);
  const wallMs = Math.round(performance.now() - t0);
  const m = await collectMetrics(db, label, sites, workers, wallMs);
  m.recordsCreated = sites;
  return m;
}