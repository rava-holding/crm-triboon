import { randomBytes } from "node:crypto";
import { encryptSecret } from "../lib/secrets";
import { DEFAULT_SEO_TOOL_REGISTRY, mergeSeoToolRegistryPatch } from "@triboon/shared";
import { sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import type { Db } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { ensureDefaultProfile } from "../scoring/profiles";
import {
  barterRequests,
  discoveryCandidates,
  discoveryJobs,
  settings,
} from "../db/schema";
import { defaultScoringConfig } from "@triboon/shared";
import { kickOffpage, offpageAdmissionIdle, scheduleReview } from "./offpage-worker";
import { clearSeoCache } from "../scoring/seo";
import { flushDeferredOffpageAuthority, resetDeferredOffpageAuthority } from "./offpage-request-authority-flush";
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
  authorityDelayMs: 3,
  inFlight: 0,
  maxConcurrency: 0,
  providerRequests: 0,
  serperRequests: 0,
  oprRequests: 0,
  ahrefsRequests: 0,
  opsRequests: 0,
  killAfterClaims: 0,
  claimsSeen: 0,
  failPageFetches: false,
  /** شکست مستقل یک Provider اعتبار (بدون قطع بقیه) */
  failAuthority: null as null | "opr" | "ahrefs" | "ops",
};

// Count repeated provider inputs within a single benchmark run, including
// domains repeated across different authority batches.
const seenInputs = new Set<string>();
let repeatedInputs = 0;
function trackInputs(provider: string, inputs: string[]) {
  for (const input of inputs) {
    const key = provider + "|" + input;
    if (seenInputs.has(key)) repeatedInputs++;
    seenInputs.add(key);
  }
}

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
  const serper = async (_url: string) => {
    mockBench.providerRequests++;
    mockBench.serperRequests++;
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
  const authorityDelay = async () => {
    await new Promise((r) => setTimeout(r, mockBench.authorityDelayMs));
  };

  const handler = async (input: string | URL | Request, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = req.url;
    if (/serper|google\.serper/i.test(url)) {
      trackInputs("serper", [url + "|" + await req.clone().text()]);
      return serper(url);
    }
    if (/openpagerank\.keywordseverywhere/i.test(url)) {
      mockBench.providerRequests++;
      mockBench.oprRequests++;
      await authorityDelay();
      if (mockBench.failAuthority === "opr") {
        return new Response(JSON.stringify({ message: "bad" }), { status: 400, headers: { "content-type": "application/json" } });
      }
      let domains: string[] = [];
      try {
        const body = JSON.parse(await req.clone().text() || "{}") as { domains?: string[] };
        domains = body.domains ?? [];
      } catch { domains = ["example.com"]; }
      trackInputs("opr", domains);
      if (!domains.length) domains = ["example.com"];
      return new Response(JSON.stringify({
        results: domains.map((domain) => ({ domain, found: true, open_page_rank: 5.2 })),
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (/api\.ahrefs\.com/i.test(url)) {
      mockBench.providerRequests++;
      mockBench.ahrefsRequests++;
      await authorityDelay();
      if (mockBench.failAuthority === "ahrefs") {
        return new Response(JSON.stringify({ error: "rate" }), { status: 429, headers: { "content-type": "application/json" } });
      }
      const body = JSON.parse(await req.clone().text() || "{}") as { targets?: string[] };
      const targets = body.targets ?? ["example.com"];
      trackInputs("ahrefs", targets);
      return new Response(JSON.stringify({
        domain_rating: {
          targets: targets.map((target) => ({ target, domain_rating: 37 + (target.length % 10) })),
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (/openpagescore\.com\/api/i.test(url)) {
      mockBench.providerRequests++;
      mockBench.opsRequests++;
      await authorityDelay();
      if (mockBench.failAuthority === "ops") {
        return new Response(JSON.stringify({ error: "down" }), { status: 500, headers: { "content-type": "application/json" } });
      }
      const q = new URL(url).searchParams.get("domains") ?? "";
      const domains = q.split(",").filter(Boolean);
      trackInputs("ops", domains);
      return new Response(JSON.stringify({
        release: "bench",
        results: (domains.length ? domains : ["example.com"]).map((domain) => ({
          query: domain,
          domain,
          status: "ok",
          openpage_score: 61,
          domains_in: 12,
        })),
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    const m = url.match(/https?:\/\/([^/]+)/);
    const dom = m?.[1] ?? "bench.ir";
    return page(dom.includes("news-bench") ? "bench.ir" : dom);
  };
  return handler;
}

export async function setupBenchDb(db: Db, secretKey: Buffer = randomBytes(32)) {
  seenInputs.clear();
  repeatedInputs = 0;
  await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
  await runMigrations(db);
  await seed(db, { username: "bench", password: "bench-pass-123", name: "بنچ" });
  await ensureDefaultProfile(db);
  const cfg = defaultScoringConfig();
  const registry = mergeSeoToolRegistryPatch(
    { ...DEFAULT_SEO_TOOL_REGISTRY, customized: false, tools: { ...DEFAULT_SEO_TOOL_REGISTRY.tools } },
    {
      customized: true,
      categories: { on_page: true, off_page: true, technical: true },
      tools: {
        serper_search: { enabled: true, priority: 5 },
        open_pagerank: { enabled: true, priority: 10 },
        ahrefs_dr: { enabled: true, priority: 20 },
        openpagescore: { enabled: true, priority: 30 },
      },
    },
  );
  await db.insert(settings).values([
    { key: "discovery.webSearchProvider", value: "serper" },
    { key: "discovery.seoPhase5", value: true },
    { key: "discovery.paidOperationsEnabled", value: true },
    { key: "discovery.usdPerSearchCredit", value: 0.001 },
    { key: "discovery.searchCreditCap", value: 500_000 },
    { key: "seo.openPageScoreEnabled", value: true },
    { key: "seo.toolRegistry", value: registry as unknown as Record<string, unknown> },
  ]).onConflictDoUpdate({ target: settings.key, set: { value: sql`excluded.value` } });
  await db.execute(sql`
    insert into settings (key, value, secret_ciphertext) values
      (${"seo.openPageRankKey"}, null, ${encryptSecret("bench-opr-key", secretKey)}),
      (${"seo.ahrefsApiKey"}, null, ${encryptSecret("bench-ahrefs-key", secretKey)}),
      (${"discovery.webSearchKey"}, null, ${encryptSecret("mock-serper-bench", secretKey)})
    on conflict (key) do update set secret_ciphertext = excluded.secret_ciphertext
  `);
  clearSeoCache();
  clearBudgetLedgerProbe();
  resetDeferredOffpageAuthority({ db } as import("../context").AppDeps);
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
  let queueEmptySince = 0;
  while (Date.now() - start < timeoutMs) {
    kickOffpage(deps);
    const [{ c }] = await deps.db.execute<{ c: number }>(sql`select count(*)::int c from offpage_tasks`);
    if (c === 0) {
      if (!queueEmptySince) queueEmptySince = Date.now();
      const admissionReady = offpageAdmissionIdle(deps);
      const drained = Date.now() - queueEmptySince >= 250;
      if (admissionReady || drained) {
        if (!admissionReady && drained) await new Promise((r) => setTimeout(r, 80));
        await flushDeferredOffpageAuthority(deps);
        const [{ c: again }] = await deps.db.execute<{ c: number }>(sql`select count(*)::int c from offpage_tasks`);
        if (again === 0 && (offpageAdmissionIdle(deps) || drained)) return;
      }
    } else queueEmptySince = 0;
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
    duplicateOps: repeatedInputs,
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
  await setupBenchDb(db, deps.secretKey);
  if (putSecret) await putSecret("mock-serper-bench");
  await setWorkerCapacity(db, workers);
  const tag = `${sites}w${workers}-${Date.now()}`;
  const t0 = performance.now();
  await seedOffpageSites(deps, sites, tag);
  await drainOffpage(deps);
  const wallMs = Math.round(performance.now() - t0);
  const m = await collectMetrics(db, label, sites, workers, wallMs);
  return m;
}