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

  it.each(["network_fail", "partial_media"] as const)("retains authority without inventing a zero on %s", async profile => {
    const { checkSeoActivity, peekSeoCache } = await import("../scoring/seo");
    const previous = mockBench.profile;
    try {
      mockBench.profile = profile;
      mockBench.failPageFetches = profile === "partial_media";
      const domain = profile === "partial_media" ? "no-pages.example" : "no-search.example";
      const r = await checkSeoActivity(deps, domain, "نمونه", undefined, true);
      expect(r.facts?.offpageProviders?.serper_search?.state).toBe("failed");
      expect(r.facts?.opr).toEqual(expect.any(Number));
      expect(r.facts?.referringHosts).toBeUndefined();
      expect(await peekSeoCache(deps, domain)).toBeNull();
    } finally { mockBench.profile = previous; mockBench.failPageFetches = false; }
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
    expect(mockBench.ahrefsRequests).toBe(1); // No immediate retry on 429.
    expect(mockBench.oprRequests).toBeGreaterThan(0);
    expect(mockBench.opsRequests).toBeGreaterThan(0);
    mockBench.failAuthority = null;
  });

  it("retries a transient OPS failure once without rerunning other tools", async () => {
    const registry = await loadSeoToolRegistry(deps);
    let attempts = 0;
    const out = await runAuthorityProvidersBatch(deps, ["retry.example"], registry, undefined, {
      phase5: true, onlyProviders: ["openpagescore"],
      fetchImpl: async (url, init) => {
        if (++attempts === 1) throw new TypeError("fetch failed");
        return fetch(url, init);
      },
    });
    expect(out.metrics).toMatchObject({ opsHttpRequests: 2, oprHttpRequests: 0, ahrefsHttpRequests: 0 });
    expect(out.byDomain.get("retry.example")?.providers.openpagescore?.state).toBe("completed");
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
    expect(facts.offpageProviders?.serper_search?.cached).toBe(true);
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

  it("uses each selected tool alone and respects the off-page category switch", async () => {
    const { checkSeoActivity } = await import("../scoring/seo");
    const { OFFPAGE_PROVIDER_IDS, mergeSeoToolRegistryPatch } = await import("@triboon/shared");
    const registry = await loadSeoToolRegistry(deps);
    for (const selected of OFFPAGE_PROVIDER_IDS) {
      const tools = Object.fromEntries(OFFPAGE_PROVIDER_IDS.map(id => [id, { enabled: selected === id, priority: 1 }]));
      const custom = mergeSeoToolRegistryPatch(registry, { tools });
      const check = await checkSeoActivity(deps, "only-" + selected.replaceAll("_", "-") + ".example", "نمونه", undefined, true, { registry: custom });
      for (const id of OFFPAGE_PROVIDER_IDS) {
        expect(check.facts?.offpageProviders?.[id]?.state).toBe(id === selected ? "completed" : "skipped");
      }
    }
    const spy = vi.fn(installMockFetch());
    vi.stubGlobal("fetch", spy);
    await checkSeoActivity(deps, "only-serper-search.example", "نمونه", undefined, true,
      { registry: { ...registry, categories: { ...registry.categories, off_page: false } } });
    expect(spy).not.toHaveBeenCalled();
  });

  it("distinguishes a missing DR from a measured zero", async () => {
    vi.stubGlobal("fetch", async () => Response.json({
      domain_rating: { targets: [{ target: "example.com/", domain_rating: 94 }, { target: "zero.ir", domain_rating: 0 }, { target: "bad.ir", domain_rating: 150 }] },
    }));
    const registry = await loadSeoToolRegistry(deps);
    const { byDomain } = await runAuthorityProvidersBatch(deps, ["example.com", "zero.ir", "absent.ir", "bad.ir"], registry, undefined,
      { onlyProviders: ["ahrefs_dr"] });
    expect(byDomain.get("example.com")?.patch.ahrefsDr).toBe(94);
    expect(byDomain.get("zero.ir")?.patch.ahrefsDr).toBe(0);
    for (const domain of ["absent.ir", "bad.ir"]) {
      expect(byDomain.get(domain)?.patch.ahrefsDr).toBeUndefined();
      expect(byDomain.get(domain)?.providers.ahrefs_dr?.state).toBe("partial");
    }
  });
});
