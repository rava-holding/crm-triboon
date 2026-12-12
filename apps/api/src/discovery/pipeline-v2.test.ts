import { describe, expect, it } from "vitest";
import {
  analysisExecutionClampPaidSeo,
  effectivePreScoreCapV2,
  preScoreCapV2,
  shouldSkipAiSearchForQuota,
} from "./pipeline-v2";

describe("pipeline v2 caps", () => {
  it("preScoreCapV2 scales with quota not fixed 10", () => {
    expect(preScoreCapV2(5)).toBe(9);
    expect(preScoreCapV2(5)).toBeLessThan(10);
  });

  it("effectivePreScoreCapV2 respects small quotas", () => {
    expect(effectivePreScoreCapV2(5, 3, 20, null)).toBeLessThanOrEqual(9);
    expect(effectivePreScoreCapV2(5, 0, 20, null)).toBe(5);
  });
});

describe("shouldSkipAiSearchForQuota", () => {
  it("skips AI when google domains enough for target", () => {
    expect(shouldSkipAiSearchForQuota({ saveTarget: 5, googleTaskOk: true, googleUniqueDomains: 7 })).toBe(true);
    expect(shouldSkipAiSearchForQuota({ saveTarget: 5, googleTaskOk: true, googleUniqueDomains: 3 })).toBe(false);
  });
});

describe("analysisExecutionClampPaidSeo", () => {
  it("disables paid visibility on professional under v2 clamp", () => {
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
    expect(exec?.openPageScore).toBe(true);
    expect(exec?.brokenLinks).toBe(true);
    expect(exec?.offpagePhase5).toBe(true);
    expect(exec?.offpageInitialQueries).toBe(2);
    expect(exec?.brandMentionCheck).toBe(false);
  });
});