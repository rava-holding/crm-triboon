import { describe, expect, it } from "vitest";
import {
  discoverySeoCheckTopForScoring,
  discoverySeoStageBudgetMs,
  discoverySeoStageOutcome,
  formatDiscoverySeoStageDetail,
  resolveDiscoverySeoSupplementFlags,
} from "./discovery-seo-supplement-flags";
import { resolveDiscoveryAnalysisExecution } from "./discovery-analysis-mode";

describe("discovery seo supplement flags", () => {
  it("enables phase1 when v3 scoring is on", () => {
    const f = resolveDiscoverySeoSupplementFlags({
      phase1Setting: false,
      phase2Setting: false,
      phase3Setting: false,
      scoringEngineV3: true,
      insightsTarget: 5,
    });
    expect(f.phase1Effective).toBe(true);
    expect(f.runPostRankSupplement).toBe(true);
  });

  it("scales professional seo stage budget with item count", () => {
    const exec = resolveDiscoveryAnalysisExecution("professional", 10);
    expect(discoverySeoStageBudgetMs(exec, 10)).toBe(120_000);
    expect(discoverySeoStageBudgetMs(exec, 25)).toBe(240_000);
    expect(discoverySeoStageBudgetMs(exec, 3)).toBe(90_000);
    const fast = resolveDiscoveryAnalysisExecution("fast", 10);
    expect(discoverySeoStageBudgetMs(fast, 10)).toBe(90_000);
  });

  it("seo stage outcome marks partial when failures or budget skip", () => {
    expect(discoverySeoStageOutcome({ total: 10, ok: 10, budgetSkipped: 0, failedCount: 0 })).toBe("complete");
    expect(discoverySeoStageOutcome({ total: 10, ok: 1, budgetSkipped: 6, failedCount: 3 })).toBe("partial");
    const detail = formatDiscoverySeoStageDetail({ total: 10, ok: 1, budgetSkipped: 6, failedCount: 3, failedReasons: ["timeout"] });
    expect(detail.startsWith("ناقص:")).toBe(true);
    expect(detail).toContain("۶");
  });

  it("forces seo check top for fast mode when scoring depth required", () => {
    const exec = resolveDiscoveryAnalysisExecution("fast", 5);
    expect(exec.seoCheckTop).toBe(0);
    const top = discoverySeoCheckTopForScoring(exec, 5, 3, true, 0);
    expect(top).toBe(3);
  });
});