/**
 * Fault isolation — mock Provider، PostgreSQL ایزوله.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertIsolatedTestDatabase } from "../test-db-guard";
import { createDb } from "../db/client";
import { installMockFetch, makeDeps, mockBench, setupBenchDb } from "../discovery/offpage-benchmark-harness";
import { loadSeoToolRegistry } from "./load-registry";
import { runAuthorityProvidersBatch } from "./offpage-authority-batch";
import { runCandidateOffpageAnalysis } from "./offpage-orchestrator";
import { scoreExternalCompositeFromSeoFacts } from "@triboon/shared";

const url = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);

describe("offpage orchestrator fault isolation", () => {
  const secretKey = randomBytes(32);
  const { db, close } = createDb(url);
  const deps = makeDeps(db);
  deps.secretKey = secretKey;

  beforeAll(async () => {
    vi.stubGlobal("fetch", installMockFetch());
    await setupBenchDb(db, secretKey);
  });

  afterAll(async () => {
    await close();
    vi.unstubAllGlobals();
  });

  it("Ahrefs fails independently; OPR and OPS succeed", async () => {
    mockBench.failAuthority = "ahrefs";
    mockBench.oprRequests = 0;
    mockBench.opsRequests = 0;
    mockBench.ahrefsRequests = 0;
    const registry = await loadSeoToolRegistry(deps);
    const domains = ["fault-a.example", "fault-b.example"];
    const { byDomain } = await runAuthorityProvidersBatch(deps, domains, registry, undefined, { phase5: true });
    expect(byDomain.size).toBe(2);
    for (const d of domains) {
      const row = byDomain.get(d)!;
      expect(row.providers.open_pagerank?.state).toBe("completed");
      expect(row.providers.openpagescore?.state).toBe("completed");
      expect(["retry_pending", "failed", "partial"]).toContain(row.providers.ahrefs_dr?.state);
      expect(row.patch.opr).not.toBeNull();
      expect(row.patch.opsProfileScore).not.toBeNull();
    }
    expect(mockBench.oprRequests).toBeGreaterThan(0);
    expect(mockBench.opsRequests).toBeGreaterThan(0);
    mockBench.failAuthority = null;
  });

  it("manual stored_evidence uses four providers (Serper from cache + authority)", async () => {
    mockBench.failAuthority = null;
    const registry = await loadSeoToolRegistry(deps);
    const existing = {
      referringHosts: 2,
      reportageHosts: 1,
      samples: [{ host: "news.example", url: "https://news.example/p", type: "link" as const, rel: "followed" as const, verifiedAt: new Date().toISOString(), liveBacklinkVerified: true, documented: true, activity: "backlink" as const }],
      offpageProviders: {
        serper_search: { state: "completed" as const, at: new Date().toISOString(), cached: true },
      },
    };
    const { facts } = await runCandidateOffpageAnalysis(deps, {
      domain: "manual-stored.example",
      name: "Manual",
      existing,
      registry,
      mode: "stored_evidence",
    });
    expect(facts.offpageProviders?.open_pagerank?.state).toBe("completed");
    expect(facts.offpageProviders?.ahrefs_dr?.state).toBe("completed");
    expect(facts.offpageProviders?.openpagescore?.state).toBe("completed");
    expect(scoreExternalCompositeFromSeoFacts(facts)).not.toBeNull();
  });

  it("authority_retry does not re-hit completed providers", async () => {
    mockBench.failAuthority = "ahrefs";
    const registry = await loadSeoToolRegistry(deps);
    const base = {
      opr: 5.1,
      opsProfileScore: 60,
      offpageProviders: {
        serper_search: { state: "completed" as const, at: new Date().toISOString() },
        open_pagerank: { state: "completed" as const, at: new Date().toISOString(), lastSuccessAt: new Date().toISOString() },
        openpagescore: { state: "completed" as const, at: new Date().toISOString(), lastSuccessAt: new Date().toISOString() },
        ahrefs_dr: { state: "failed" as const, at: new Date().toISOString() },
      },
    };
    mockBench.oprRequests = 0;
    mockBench.opsRequests = 0;
    const { facts } = await runCandidateOffpageAnalysis(deps, {
      domain: "retry-only.example",
      name: "Retry",
      existing: base,
      registry,
      mode: "authority_retry",
    });
    expect(mockBench.oprRequests).toBe(0);
    expect(mockBench.opsRequests).toBe(0);
    expect(facts.opr).toBe(5.1);
    expect(facts.opsProfileScore).toBe(60);
    expect(facts.offpageProviders?.open_pagerank?.state).toBe("completed");
    mockBench.failAuthority = null;
  });
});