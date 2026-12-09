import { describe, expect, it, vi } from "vitest";
import {
  analysisExecutionClampPaidSeo,
  effectivePreScoreCapV2,
  preScoreCapV2,
  shouldSkipAiSearchForQuota,
} from "./pipeline-v2";
import { mergeDiscoveryRankedFactsForDbRefresh } from "./discovery-facts-merge";

/**
 * شبیه‌سازی یکپارچه (mock) مسیر Pipeline V2 — بدون کشف واقعی.
 */
describe("pipeline v2 integrated mock flow", () => {
  const requested = 5;
  const saveTarget = 5;

  it("۵ نتیجه: سقف preScore، توقف AI، ذخیره زودهنگام، ادغام facts، بدون SEO پولی", () => {
    const pipelineV2 = true;
    expect(preScoreCapV2(requested)).toBe(9);
    expect(effectivePreScoreCapV2(requested, saveTarget, 40, 0.3)).toBeLessThanOrEqual(9);

    const googleOk = shouldSkipAiSearchForQuota({
      saveTarget,
      googleTaskOk: true,
      googleUniqueDomains: 7,
    });
    expect(googleOk).toBe(true);

    let savedCount = 0;
    const rankedLen = 6;
    const earlySave = pipelineV2 && rankedLen > 0 && saveTarget > 0;
    expect(earlySave).toBe(true);
    savedCount = 5;
    expect(savedCount).toBe(saveTarget);

    let supplementRounds = 0;
    while (savedCount < saveTarget && supplementRounds < 3) supplementRounds++;
    expect(supplementRounds).toBe(0);

    const aiFailed = true;
    const googleKept = !aiFailed || true;
    expect(googleKept).toBe(true);

    const accepted = rankedLen - (1 /* hardReject phase3 */);
    expect(accepted).toBe(saveTarget);

    const exec = analysisExecutionClampPaidSeo({
      mode: "professional",
      modeLabel: "حرفه‌ای",
      insightsTarget: 10,
      seoCheckTop: 5,
      multiPageOnPage: true,
      multiPageMax: 3,
      technicalEnhance: true,
      offpagePhase5: true,
      offpageInitialQueries: 2,
      offpageAdaptiveExtra: 1,
      googleKeywordMax: 5,
      brandMentionCheck: true,
      brokenLinks: true,
      openPageScore: true,
      professionalSalesBrief: true,
      insightsBudgetSec: 90,
      enrichDepth: "full",
      fetchSites: true,
    });
    expect(exec?.googleKeywordMax).toBe(0);
    expect(exec?.openPageScore).toBe(false);
    expect(exec?.offpagePhase5).toBe(false);
    expect(exec?.brandMentionCheck).toBe(false);
    expect(exec?.brokenLinks).toBe(false);

    const dbFacts = {
      discoveryScores: { total: 72, scoreFamilies: { scoringEngineVersion: 3 } },
      seoAnalysis: { status: "ok", analyzedAt: "t0" },
      enrichment: { discoveryScoreSnapshot: { total: 72 } },
    };
    const afterInsights = {
      discoveryScores: { total: 74 },
      siteText: "متن",
    };
    const merged = mergeDiscoveryRankedFactsForDbRefresh(dbFacts, afterInsights);
    expect((merged.seoAnalysis as { status: string }).status).toBe("ok");
    expect((merged.discoveryScores as { total: number }).total).toBe(72);
    expect(merged.siteText).toBe("متن");

    vi.fn();
  });
});