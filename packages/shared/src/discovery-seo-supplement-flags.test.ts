import { describe, expect, it } from "vitest";
import { discoverySeoCheckTopForScoring, resolveDiscoverySeoSupplementFlags } from "./discovery-seo-supplement-flags";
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

  it("forces seo check top for fast mode when scoring depth required", () => {
    const exec = resolveDiscoveryAnalysisExecution("fast", 5);
    expect(exec.seoCheckTop).toBe(0);
    const top = discoverySeoCheckTopForScoring(exec, 5, 3, true, 0);
    expect(top).toBe(3);
  });
});