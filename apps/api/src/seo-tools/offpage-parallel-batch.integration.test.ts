/**
 * تحلیل یکپارچه off-page — ۴۰ دامنه، mock چهار Provider، DB ایزوله.
 */
import { randomBytes } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { assertIsolatedTestDatabase } from "../test-db-guard";
import { createDb } from "../db/client";
import {
  drainOffpage,
  installMockFetch,
  makeDeps,
  mockBench,
  seedOffpageSites,
  setWorkerCapacity,
  setupBenchDb,
} from "../discovery/offpage-benchmark-harness";
import { runAuthorityProvidersBatch } from "./offpage-authority-batch";
import { loadSeoToolRegistry } from "./load-registry";
import { fetchAhrefsDomainRatings } from "../integrations/ahrefs-dr-client";
import { fetchOpsBulk } from "../integrations/open-page-score-client";
import { openPageRankGated } from "../discovery/open-pagerank-gated";

const url = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);
const reportPath = join(process.cwd(), "qa-artifacts", "offpage-parallel-batch-report.json");

type Report = {
  at: string;
  fortySites: {
    wallMs: number;
    serperRequests: number;
    oprRequests: number;
    ahrefsRequests: number;
    opsRequests: number;
    providersOnAllDomains: Record<string, number>;
    compositeScores: number;
  };
  authorityOnly: {
    sequentialMs: number;
    parallelMs: number;
    sequentialHttp: number;
    parallelHttp: number;
  };
};

const report: Report = {
  at: new Date().toISOString(),
  fortySites: {
    wallMs: 0,
    serperRequests: 0,
    oprRequests: 0,
    ahrefsRequests: 0,
    opsRequests: 0,
    providersOnAllDomains: {},
    compositeScores: 0,
  },
  authorityOnly: { sequentialMs: 0, parallelMs: 0, sequentialHttp: 0, parallelHttp: 0 },
};

describe("offpage parallel batch (integration)", () => {
  const secretKey = randomBytes(32);
  const { db, close } = createDb(url);
  const deps = makeDeps(db);
  deps.secretKey = secretKey;

  beforeAll(async () => {
    vi.stubGlobal("fetch", installMockFetch());
    await setupBenchDb(db, secretKey);
    await setWorkerCapacity(db, 8);
  });

  afterAll(async () => {
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, JSON.stringify(report, null, 2));
    await close();
    vi.unstubAllGlobals();
  });

  it("authority providers: parallel faster than sequential (mock)", async () => {
    const domains = Array.from({ length: 40 }, (_, i) => `parallel-${i}.example`);
    const registry = await loadSeoToolRegistry(deps);
    mockBench.authorityDelayMs = 8;
    mockBench.oprRequests = 0;
    mockBench.ahrefsRequests = 0;
    mockBench.opsRequests = 0;

    const seqT0 = performance.now();
    await openPageRankGated(deps, domains, undefined, null);
    await fetchAhrefsDomainRatings("bench-ahrefs-key", domains, "dr3");
    await fetchOpsBulk(domains);
    report.authorityOnly.sequentialMs = Math.round(performance.now() - seqT0);
    report.authorityOnly.sequentialHttp = mockBench.oprRequests + mockBench.ahrefsRequests + mockBench.opsRequests;

    mockBench.oprRequests = 0;
    mockBench.ahrefsRequests = 0;
    mockBench.opsRequests = 0;
    const parT0 = performance.now();
    const out = await runAuthorityProvidersBatch(deps, domains, registry, undefined, { phase5: true });
    report.authorityOnly.parallelMs = Math.round(performance.now() - parT0);
    report.authorityOnly.parallelHttp = out.metrics.oprHttpRequests + out.metrics.ahrefsHttpRequests + out.metrics.opsHttpRequests;

    expect(out.byDomain.size).toBe(40);
    for (const d of domains) {
      const row = out.byDomain.get(d)!;
      expect(row.providers.open_pagerank?.state).toBe("completed");
      expect(row.providers.ahrefs_dr?.state).toBe("completed");
      expect(row.providers.openpagescore?.state).toBe("completed");
      expect(row.patch.opr).not.toBeNull();
      expect(row.patch.ahrefsDr).not.toBeNull();
      expect(row.patch.opsProfileScore).not.toBeNull();
    }
    expect(report.authorityOnly.parallelMs).toBeLessThan(report.authorityOnly.sequentialMs);
  });

  it("40-site offpage worker uses all four providers", { timeout: 300_000 }, async () => {
    mockBench.profile = "success";
    mockBench.delayMs = 1;
    mockBench.authorityDelayMs = 2;
    const reqBase = {
      serper: mockBench.serperRequests,
      opr: mockBench.oprRequests,
      ahrefs: mockBench.ahrefsRequests,
      ops: mockBench.opsRequests,
    };
    await setupBenchDb(db, secretKey);
    await setWorkerCapacity(db, 8);
    await seedOffpageSites(deps, 40, "four-provider");
    const t0 = performance.now();
    await drainOffpage(deps, 240_000);
    report.fortySites.wallMs = Math.round(performance.now() - t0);
    report.fortySites.serperRequests = mockBench.serperRequests - reqBase.serper;
    report.fortySites.oprRequests = mockBench.oprRequests - reqBase.opr;
    report.fortySites.ahrefsRequests = mockBench.ahrefsRequests - reqBase.ahrefs;
    report.fortySites.opsRequests = mockBench.opsRequests - reqBase.ops;

    const rows = await db.execute<{
      domain: string;
      seo: unknown;
    }>(sql`
      select domain, facts->'seo' as seo from discovery_candidates
      where domain like 'bench-four-provider-%'`);
    expect(rows.length).toBe(40);

    let composite = 0;
    const providerHits: Record<string, number> = {
      serper_search: 0,
      open_pagerank: 0,
      ahrefs_dr: 0,
      openpagescore: 0,
    };

    for (const row of rows) {
      const seo = row.seo as {
        offpageProviders?: Record<string, { state?: string }>;
        offpageCompositeScore?: number | null;
        ahrefsDr?: number | null;
        opsProfileScore?: number | null;
        opr?: number | null;
        referringHosts?: number | null;
      } | null;
      expect(seo?.referringHosts).not.toBeNull();
      expect(seo?.referringHosts).not.toBeUndefined();
      if (seo?.offpageCompositeScore != null) composite++;
      for (const id of Object.keys(providerHits)) {
        const st = seo?.offpageProviders?.[id]?.state;
        if (st === "completed" || st === "partial") providerHits[id]++;
      }
      expect(seo?.opr).not.toBeNull();
      expect(seo?.ahrefsDr).not.toBeNull();
      expect(seo?.opsProfileScore).not.toBeNull();
    }
    report.fortySites.providersOnAllDomains = providerHits;
    report.fortySites.compositeScores = composite;
    expect(providerHits.serper_search).toBeGreaterThanOrEqual(35);
    expect(providerHits.open_pagerank).toBeGreaterThanOrEqual(35);
    expect(providerHits.ahrefs_dr).toBeGreaterThanOrEqual(35);
    expect(providerHits.openpagescore).toBeGreaterThanOrEqual(35);
    expect(composite).toBeGreaterThanOrEqual(35);
    expect(report.fortySites.oprRequests).toBeLessThanOrEqual(2);
    expect(report.fortySites.ahrefsRequests).toBeLessThanOrEqual(2);
    expect(report.fortySites.opsRequests).toBeLessThanOrEqual(2);
  });
});