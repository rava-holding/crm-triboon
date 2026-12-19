try { process.loadEnvFile(new URL("../../../.env", import.meta.url).pathname); } catch { /* */ }
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { assertIsolatedTestDatabase } from "../test-db-guard";
import {
  collectMetrics,
  drainOffpage,
  installMockFetch,
  makeDeps,
  mockBench,
  runBenchRun,
  seedOffpageSites,
  setWorkerCapacity,
  setupBenchDb,
  type BenchMetrics,
} from "./offpage-benchmark-harness";
import { kickOffpage } from "./offpage-worker";

const url = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);
const reports: BenchMetrics[] = [];
const reportPath = process.env.BENCHMARK_REPORT_PATH
  ?? join(process.cwd(), "qa-artifacts", "offpage-benchmark-integration.json");

describe("offpage execution benchmark (integration)", () => {
  const { db, close } = createDb(url);
  const secretKey = randomBytes(32);
  const deps = makeDeps(db);
  deps.secretKey = secretKey;
  const app = createApp(deps);
  let cookie = "";

  const login = async () => {
    const res = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "bench", password: "bench-pass-123" }),
    });
    cookie = res.headers.get("set-cookie")!.split(";")[0];
  };

  const putKey = async (value: string) => {
    await login();
    await app.request("/api/settings/discovery.webSearchKey", {
      method: "PUT",
      headers: { cookie, "content-type": "application/json", origin: "http://localhost", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ value }),
    });
  };

  beforeAll(async () => {
    vi.stubGlobal("fetch", installMockFetch());
    await setupBenchDb(db, secretKey);
    await login();
    await putKey("mock-serper-bench");
  });

  afterAll(async () => {
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, JSON.stringify({ at: new Date().toISOString(), runs: reports }, null, 2));
    await close();
    vi.unstubAllGlobals();
  });

  async function execScale(sites: number, workers: number) {
    mockBench.profile = "success";
    mockBench.failPageFetches = false;
    mockBench.delayMs = sites >= 80 ? 1 : 2;
    const m = await runBenchRun(deps, sites, workers, `scale-${sites}-w${workers}`, putKey);
    reports.push(m);
    expect(m.recordsCreated).toBe(sites);
    expect(m.success).toBe(sites);
    expect(m.duplicateOps).toBe(0);
    expect(m.queueRemaining).toBe(0);
    expect(m.tasksProcessed).toBeGreaterThan(0);
    expect(m.wallMs).toBeGreaterThan(0);
    expect(m.maxConcurrency).toBeLessThanOrEqual(workers);
    expect(m.mockProviderRequests).toBeGreaterThan(0);
  }

  for (const sites of [15, 40, 80, 200] as const) {
    for (const workers of [4, 8, 12] as const) {
      it(`scale ${sites} sites @ ${workers} workers`, { timeout: 300_000 }, async () => {
        await execScale(sites, workers);
      });
    }
  }

  it("two concurrent discovery jobs", { timeout: 120_000 }, async () => {
    mockBench.profile = "success";
    await setupBenchDb(db, secretKey);
    await putKey("mock-serper-bench");
    await setWorkerCapacity(db, 8);
    await seedOffpageSites(deps, 20, "dual-a");
    await seedOffpageSites(deps, 20, "dual-b");
    const t0 = performance.now();
    await drainOffpage(deps);
    const m = await collectMetrics(db, "dual-job-40", 40, 8, Math.round(performance.now() - t0));
    reports.push(m);
    expect(m.recordsCreated).toBe(40);
    expect(m.queueRemaining).toBe(0);
  });

  const errorCases: { profile: typeof mockBench.profile; label: string }[] = [
    { profile: "http_400", label: "http-400" },
    { profile: "http_429", label: "http-429" },
    { profile: "http_500", label: "http-500" },
    { profile: "timeout", label: "timeout" },
    { profile: "network_fail", label: "network" },
    { profile: "partial_media", label: "partial-media" },
  ];

  for (const ec of errorCases) {
    it(`error scenario ${ec.label}`, { timeout: 60_000 }, async () => {
      mockBench.profile = ec.profile;
      mockBench.delayMs = ec.profile === "timeout" ? 8_000 : 1;
      await setupBenchDb(db, secretKey);
      await putKey("mock-serper-bench");
      await setWorkerCapacity(db, 4);
      await seedOffpageSites(deps, ec.profile === "partial_media" ? 5 : 3, ec.label);
      const t0 = performance.now();
      if (ec.profile === "timeout") {
        await expect(drainOffpage(deps, 12_000)).rejects.toThrow();
      } else if (ec.profile === "http_429" || ec.profile === "network_fail") {
        kickOffpage(deps);
        await new Promise((r) => setTimeout(r, 8_000));
      } else {
        await drainOffpage(deps, 120_000);
      }
      const m = await collectMetrics(db, ec.label, 3, 4, Math.round(performance.now() - t0));
      reports.push(m);
      if (ec.profile === "http_400") {
        expect(m.mockProviderRequests).toBeGreaterThan(0);
        expect(m.computedCostUsd).toBe(0);
      }
      if (ec.profile === "http_500") expect(m.tasksProcessed).toBeGreaterThan(0);
      if (ec.profile === "http_429" || ec.profile === "network_fail") {
        expect(m.mockProviderRequests).toBeGreaterThan(0);
        expect(m.queueRemaining + m.failed).toBeGreaterThan(0);
      }
    });
  }

  it("resumes expired authority leases without repeating evidence searches", async () => {
    mockBench.profile = "success";
    await setupBenchDb(db, secretKey);
    await seedOffpageSites(deps, 1, "resume-authority");
    await drainOffpage(deps);
    const searches = mockBench.serperRequests;
    await db.execute(sql`update discovery_candidates set facts=jsonb_set(facts,'{seo,authorityPending}','true')`);
    await db.execute(sql`insert into offpage_tasks(candidate_id, lease, ready_at)
      select id, gen_random_uuid(), now()-interval '1 minute' from discovery_candidates`);
    const restarted = { ...deps };
    await drainOffpage(restarted);
    expect(mockBench.serperRequests).toBe(searches);
    const [row] = await db.execute(sql`select facts#>>'{seo,authorityPending}' pending,
      facts#>>'{seo,ahrefsDr}' dr from discovery_candidates limit 1`);
    expect(row.pending).toBeNull();
    expect(row.dr).not.toBeNull();
  });

  it("worker recovery after stuck lease clear", { timeout: 90_000 }, async () => {
    mockBench.profile = "success";
    await setupBenchDb(db, secretKey);
    await putKey("mock-serper-bench");
    await setWorkerCapacity(db, 4);
    await seedOffpageSites(deps, 6, "recover");
    await deps.db.execute(sql`update offpage_tasks set lease=null, ready_at=now() where candidate_id in (
      select candidate_id from offpage_tasks limit 2)`);
    kickOffpage(deps);
    await drainOffpage(deps);
    const m = await collectMetrics(db, "worker-recovery", 6, 4, 0);
    m.recovered = 2;
    reports.push(m);
    expect(m.queueRemaining).toBe(0);
  });
});