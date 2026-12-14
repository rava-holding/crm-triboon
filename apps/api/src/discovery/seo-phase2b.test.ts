import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  defaultScoringConfig,
  deriveSeoInsightsStatus,
  scoreCandidate,
} from "@triboon/shared";
import { pickInsightsTargetsFromRanked } from "./seo-post-rank";
import type { Ranked, RawCandidate } from "../scoring/rank";
import { attachSeoFacts, clearSeoCache, peekSeoCache } from "../scoring/seo";
import { createJobSearchDedupe } from "./job-search-dedupe";
import { rawWebSearch } from "./websearch";
import { classifySearchFailure } from "./search-error";

const deps = {
  db: {
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(async () => []) })) })) })),
    insert: vi.fn(async () => undefined),
  },
  secretKey: Buffer.alloc(32),
  secureCookies: false,
} as unknown as import("../context").AppDeps;

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => {
    if (key === "discovery.webSearchProvider") return "serper";
    if (key === "discovery.usdPerSearchCredit") return 0.002;
    if (key === "discovery.dailySearchUsdCap") return 50;
    if (key === "discovery.seoPhase5") return false;
    if (key === "reach.enabled") return false;
    return null;
  }),
  readSecret: vi.fn(async () => "test-key"),
}));

vi.mock("./search-usage", () => ({
  assertSearchBudget: vi.fn(async () => undefined),
  recordSearch: vi.fn(async () => undefined),
  CREDITS_PER_SEARCH: 1,
}));

vi.mock("./paid-budget-hub", () => ({
  assertPaidWebSearchAllowed: vi.fn(async () => undefined),
  finalizeBudgetReservation: vi.fn(async () => undefined),
  releaseBudgetReservation: vi.fn(async () => undefined),
  loadPaidBudgetPolicy: vi.fn(async () => ({
    paidOperationsEnabled: false,
    usdPerSearchCredit: 0.002,
    dailySearchUsdCap: 50,
    enrichmentMaxUsdPerCandidate: 0,
    searchCreditCap: 0,
  })),
}));

function raw(domain: string, scoreBoost = 0): RawCandidate {
  return {
    name: domain, domain, sources: ["google"], rank: 10, evidence: ["x"],
    external: scoreBoost ? { ai1: { value: scoreBoost, note: "ai" } } : undefined,
  };
}

function mkRanked(domain: string, score: number, excluded = false): Ranked {
  return {
    raw: raw(domain),
    facts: { name: domain, domain, rank: 1, evidence: [], sources: ["google"], searchedSources: 1 },
    score,
    confidence: 1,
    breakdown: [],
    excluded,
    excludedReason: excluded ? "تست" : null,
    reason: null,
  };
}

describe("seo phase 2b pipeline helpers", () => {
  beforeEach(() => clearSeoCache());
  afterEach(() => vi.unstubAllGlobals());

  it("picks insights targets from final rank order, not pre-order", () => {
    const ranked = [mkRanked("low.ir", 35), mkRanked("high.ir", 92)];
    const top = pickInsightsTargetsFromRanked(ranked, 1);
    expect(top[0]?.raw.domain).toBe("high.ir");
  });

  it("excludes gate-failed candidates from insights targets", () => {
    const ranked = [mkRanked("ok.ir", 80), mkRanked("bad.ir", 90, true)];
    const top = pickInsightsTargetsFromRanked(ranked, 5);
    expect(top).toHaveLength(1);
    expect(top[0]?.raw.domain).toBe("ok.ir");
  });

  it("keeps main score stable when seoAnalysis is attached", () => {
    const cfg = defaultScoringConfig();
    const f = { name: "a", domain: "a.ir", rank: 2, evidence: [] as string[], sources: ["g"], searchedSources: 1 };
    const base = scoreCandidate(cfg, f as never);
    const withSeo = scoreCandidate(cfg, {
      ...f,
      seoAnalysis: { status: "ok", analyzedAt: new Date().toISOString(), internal: {} as never, technical: {} as never, google: { keywords: [], organicTraffic: { value: null, kind: "unavailable" } }, external: { documented: [], inferred: [], referringHosts: { value: 1, kind: "documented" }, reportageHosts: { value: 0, kind: "documented" }, followedHosts: { value: 0, kind: "documented" }, brandMention: { value: null, kind: "unavailable" } }, technologies: { value: [], kind: "documented" } },
      discoveryScores: { salesOpportunityScore: 88 } as never,
    } as never);
    expect(withSeo.score).toBe(base.score);
  });

  it("dedupes identical queries within job dedupe map", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      calls++;
      return new Response(JSON.stringify({ organic: [{ link: "https://a.ir/", title: "a" }] }), { status: 200 });
    });
    const dedupe = createJobSearchDedupe();
    await rawWebSearch(deps, "same-q", undefined, { purpose: "seo", searchDedupe: dedupe });
    await rawWebSearch(deps, "same-q", undefined, { purpose: "seo", searchDedupe: dedupe });
    expect(calls).toBe(1);
  });

  it("classifies serper errors from mocks", () => {
    expect(classifySearchFailure(new Error("Serper 429: x")).kind).toBe("rate_limit");
    expect(classifySearchFailure(new Error("Serper 500"), 500).kind).toBe("http_error");
    expect(classifySearchFailure(new Error("پاسخ JSON نامعتبر")).kind).toBe("parsing_error");
    const ac = new AbortController();
    ac.abort();
    expect(classifySearchFailure(ac.signal.reason ?? new Error("aborted")).kind).toBe("cancelled");
  });

  it("separates budget_skipped from service failed when stage budget is expired", async () => {
    const budgetDone = new AbortController();
    budgetDone.abort();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(budgetDone.signal);
  const items = [
      { domain: "a.ir", name: "a", set: vi.fn(), fail: vi.fn(), setStatus: vi.fn() },
      { domain: "b.ir", name: "b", set: vi.fn(), fail: vi.fn(), setStatus: vi.fn() },
    ];
    const r = await attachSeoFacts(deps, items, undefined, undefined, { searchDedupe: createJobSearchDedupe() });
    timeoutSpy.mockRestore();
    expect(r.budgetSkipped).toBe(2);
    expect(r.failed).toHaveLength(0);
    expect(items.every((it) => it.setStatus.mock.calls.some((c) => c[0] === "budget_skipped"))).toBe(true);
  });

  it("records a successful empty backlink search as zero, not a provider error", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ organic: [] }));
    const item = { domain: "clean-example.ir", name: "نمونه", set: vi.fn(), setStatus: vi.fn() };
    const result = await attachSeoFacts(deps, [item], undefined, undefined, { purpose: "discovery_backlink" });
    expect(result).toMatchObject({ ok: 1, failed: [], withSignal: 0 });
    expect(item.set).toHaveBeenCalledWith(expect.objectContaining({ referringHosts: 0, reportageHosts: 0 }));
    expect(item.setStatus).toHaveBeenCalledWith("completed_no_evidence");
  });

  it("peekSeoCache returns without fetch", async () => {
    const hit = await peekSeoCache(deps, "none.ir");
    expect(hit).toBeNull();
  });

  it("derives partial insights when google unchecked", () => {
    const st = deriveSeoInsightsStatus({
      status: "partial",
      analyzedAt: new Date().toISOString(),
      internal: {} as never,
      technical: {} as never,
      google: { keywords: [{ keyword: "k", observedPosition: null, outcome: "unchecked", kind: "unavailable", note: "" }], organicTraffic: { value: null, kind: "unavailable" } },
      external: { documented: [], inferred: [], referringHosts: { value: null, kind: "unavailable" }, reportageHosts: { value: null, kind: "unavailable" }, followedHosts: { value: null, kind: "unavailable" }, brandMention: { value: null, kind: "unavailable" } },
      technologies: { value: [], kind: "unavailable" },
    });
    expect(st).toBe("partial");
  });
});