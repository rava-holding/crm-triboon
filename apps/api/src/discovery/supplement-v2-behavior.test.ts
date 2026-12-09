import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  defaultScoringConfig,
  scoreCandidate,
  sanitizeConfig,
  type BreakdownItem,
  type CandidateFacts,
} from "@triboon/shared";
import { mergeDiscoveryRankedFactsForDbRefresh } from "./discovery-facts-merge";
import { qualifyWebBatch, shouldDeferDiscoveryScoreForPipelineV2 } from "./qualify-web-batch";
import { discoveryScoreOnSavedSliceAfterInsert } from "./saved-slice-discovery-score";
import type { Ranked } from "../scoring/rank";
import {
  passesQualifyMinScoreAdmission,
} from "./v2-qualify-admission";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => {
    if (key === "discovery.enrichTop") return 0;
    if (key === "seo.checkTop") return 0;
    return false;
  }),
}));

vi.mock("./enrich", () => ({
  enrichManyNow: vi.fn(async () => 0),
  loadProfileNames: vi.fn(async () => new Map()),
}));

vi.mock("../scoring/seo", () => ({
  attachSeoFacts: vi.fn(async () => ({ total: 0, ok: 0, failed: [], budgetSkipped: 0, cacheHits: 0, withSignal: 0, noSearch: false })),
}));

vi.mock("./seo-post-rank", () => ({
  runPostRankSeoSupplement: vi.fn(async ({ ranked }: { ranked: unknown[] }) => ranked),
}));

const mocks = vi.hoisted(() => ({
  attachAiAnswers: vi.fn(async () => true),
}));
vi.mock("../scoring/rank", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../scoring/rank")>();
  return {
    ...actual,
    attachAiAnswers: mocks.attachAiAnswers,
    attachSiteText: vi.fn(async () => undefined),
    buildFacts: vi.fn(async (_deps, _req, raws: { domain: string; name: string }[]) =>
      raws.map((r) => ({ name: r.name, domain: r.domain, sources: ["google"] } as CandidateFacts)),
    ),
  };
});
const attachAiAnswers = mocks.attachAiAnswers;

const raw = (domain: string): import("../scoring/rank").RawCandidate => ({
  name: "Shop",
  domain,
  sources: ["google"],
  evidence: ["e"],
  rank: 0,
});

const cfgLegacyAi = () => sanitizeConfig({
  ...defaultScoringConfig(),
  minScore: 40,
  criteria: [
    { id: "ai1", label: "تطابق", kind: "ai", enabled: true, weight: 50, mode: "bonus", params: { prompt: "تطابق با نیاز؟" } },
    { id: "k1", label: "کلمه", kind: "keyword", enabled: true, weight: 20, mode: "bonus", params: { keywords: ["کالا"], match: "any", scopes: ["name"] } },
  ],
});

const cfgAiOnly = () => sanitizeConfig({
  ...defaultScoringConfig(),
  minScore: 55,
  criteria: [
    { id: "ai1", label: "تطابق", kind: "ai", enabled: true, weight: 100, mode: "bonus", params: { prompt: "تطابق با نیاز؟" } },
  ],
});

const baseArgs = () => ({
  cfg: cfgLegacyAi(),
  requestId: 1,
  jobId: 76,
  job: { id: 76, runModels: { scoring: "m/s" } } as never,
  signal: new AbortController().signal,
  log: () => undefined,
  buildOpts: { includeRelevantSiteInTextMatch: false },
  rankOpts: { tieBreakers: false },
  phase3Labels: false,
  phase3Check: false,
  phase3WeakFirst: false,
  overBudget: async () => false,
  maxPre: 4,
  jobNeed: { title: "نیاز", description: "", products: [], constraints: [] } as unknown as import("../scoring/need").NeedContext,
  searchDedupe: { seen: () => false, mark: () => {} } as never,
});

describe("supplement v2 discovery_score ordering", () => {
  beforeEach(() => {
    attachAiAnswers.mockClear();
  });

  it("legacy: attachAiAnswers runs inside qualifyWebBatch before any insert", async () => {
    const deps = { db: {} } as never;
    await qualifyWebBatch(deps, {
      ...baseArgs(),
      raws: [raw("a.ir"), raw("b.ir")],
      deferDiscoveryScore: false,
    });
    expect(attachAiAnswers).toHaveBeenCalledTimes(1);
    expect(attachAiAnswers).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(), expect.anything(),
      expect.anything(), expect.anything(),
      expect.objectContaining({ maxStores: 4 }),
    );
  });

  it("v2: qualifyWebBatch defers discovery_score (no attachAiAnswers before insert)", async () => {
    expect(shouldDeferDiscoveryScoreForPipelineV2(true)).toBe(true);
    expect(shouldDeferDiscoveryScoreForPipelineV2(false)).toBe(false);
    const deps = { db: {} } as never;
    await qualifyWebBatch(deps, {
      ...baseArgs(),
      raws: [raw("c.ir")],
      deferDiscoveryScore: true,
    });
    expect(attachAiAnswers).not.toHaveBeenCalled();
  });

  it("saved slice: AI only after insert with maxStores = saved count", async () => {
    const row = (domain: string, score: number): Ranked => ({
      raw: raw(domain),
      score,
      breakdown: [] as BreakdownItem[],
      facts: { name: "S", domain },
      reason: null,
      excluded: false,
      excludedReason: null,
      confidence: 1,
    });
    const slice = [row("s1.ir", 55), row("s2.ir", 58)];
    const refreshed: number[] = [];
    const args = baseArgs();
    const ok = await discoveryScoreOnSavedSliceAfterInsert({
      pipelineV2: true,
      added: 2,
      savedSlice: slice,
      deps: { db: {} } as never,
      ...args,
      restampLocal: () => undefined,
      refreshSavedRows: async (_list, cap) => { refreshed.push(cap); },
      fullRankedList: slice,
    });
    expect(ok).toBe(true);
    expect(attachAiAnswers).toHaveBeenCalledTimes(1);
    expect(attachAiAnswers).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(),
      expect.arrayContaining([expect.objectContaining({ domain: "s1.ir" }), expect.objectContaining({ domain: "s2.ir" })]),
      expect.anything(), expect.anything(),
      expect.objectContaining({ maxStores: 2 }),
    );
    expect(refreshed).toEqual([2]);
  });

  it("empty saved slice: no AI contact", async () => {
    const args = baseArgs();
    const ok = await discoveryScoreOnSavedSliceAfterInsert({
      pipelineV2: true,
      added: 0,
      savedSlice: [],
      deps: { db: {} } as never,
      ...args,
      restampLocal: () => undefined,
      refreshSavedRows: async () => undefined,
      fullRankedList: [],
    });
    expect(ok).toBe(false);
    expect(attachAiAnswers).not.toHaveBeenCalled();
  });

  it("preserves evaluationInitial and evaluationSupplemental on DB refresh merge", () => {
    const prev = {
      evaluationInitial: { score: 50, breakdown: [], at: "t0" },
      evaluationSupplemental: { score: 62, at: "t1", discoveryScores: null },
      seoAnalysis: { status: "ok" },
    };
    const merged = mergeDiscoveryRankedFactsForDbRefresh(prev, { siteText: "x" });
    expect(merged.evaluationInitial).toEqual(prev.evaluationInitial);
    expect(merged.evaluationSupplemental).toEqual(prev.evaluationSupplemental);
    expect((merged.seoAnalysis as { status: string }).status).toBe("ok");
  });
});

describe("v2 qualify admission (AI deferred)", () => {
  it("admits relevant candidate below minScore while AI is still pending", () => {
    const c = cfgAiOnly();
    const baseFacts: CandidateFacts = {
      name: "فروشگاه عمومی",
      domain: "q.ir",
      sources: ["google"],
      evidenceTextMatch: 0.55,
    };
    const withoutAi = scoreCandidate(c, baseFacts);
    const withAi = scoreCandidate(c, {
      ...baseFacts,
      external: { ai1: { value: 0.95, note: "تطابق قوی" } },
    });
    expect(withoutAi.score).toBeLessThan(c.minScore);
    expect(withAi.score).toBeGreaterThanOrEqual(c.minScore);
    expect(passesQualifyMinScoreAdmission(c, {
      excluded: withoutAi.excluded,
      score: withoutAi.score,
      breakdown: withoutAi.breakdown,
      facts: baseFacts,
    }, true)).toBe(true);
  });

  it("rejects irrelevant candidate without non-AI relevance signals", () => {
    const c = cfgAiOnly();
    const baseFacts: CandidateFacts = { name: "نامعتبر", domain: "x.ir", sources: ["google"] };
    const r = scoreCandidate(c, baseFacts);
    expect(passesQualifyMinScoreAdmission(c, {
      excluded: r.excluded,
      score: r.score,
      breakdown: r.breakdown,
      facts: baseFacts,
    }, true)).toBe(false);
  });

  it("legacy path: below minScore never admitted when defer is off", () => {
    const c = cfgAiOnly();
    const baseFacts: CandidateFacts = {
      name: "فروشگاه عمومی",
      domain: "q.ir",
      sources: ["google"],
      evidenceTextMatch: 0.55,
    };
    const r = scoreCandidate(c, baseFacts);
    expect(passesQualifyMinScoreAdmission(c, {
      excluded: r.excluded,
      score: r.score,
      breakdown: r.breakdown,
      facts: baseFacts,
    }, false)).toBe(false);
  });
});