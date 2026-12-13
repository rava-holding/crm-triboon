import { describe, expect, it } from "vitest";
import { discoveryEnrichPoolCap, isAnalysisExecutionFrozen, resolveDiscoveryAnalysisExecution, stampAnalysisExecutionOnRun } from "./discovery-analysis-mode";

describe("discovery analysis modes", () => {
  it("professional covers maxResults for insights", () => {
    const e = resolveDiscoveryAnalysisExecution("professional", 30);
    expect(e.insightsTarget).toBe(30);
    expect(e.multiPageOnPage).toBe(true);
  });

  it("fast limits insights", () => {
    const e = resolveDiscoveryAnalysisExecution("fast", 30);
    expect(e.insightsTarget).toBe(3);
  });

  it("discoveryEnrichPoolCap follows maxResults and enrichTop, not fast insights cap", () => {
    const fast = resolveDiscoveryAnalysisExecution("fast", 10);
    const pro = resolveDiscoveryAnalysisExecution("professional", 10);
    expect(fast.insightsTarget).toBe(3);
    expect(discoveryEnrichPoolCap(14, 10, fast, 12)).toBe(10);
    expect(discoveryEnrichPoolCap(14, 10, pro, 12)).toBe(10);
    expect(discoveryEnrichPoolCap(25, 15, fast, 20)).toBe(15);
    expect(discoveryEnrichPoolCap(30, 25, fast, 10)).toBe(25);
    expect(discoveryEnrichPoolCap(10, 25, fast, 10)).toBe(10);
    expect(discoveryEnrichPoolCap(25, 25, fast, 0)).toBe(0);
  });

  it("stamps snapshot", () => {
    const m = stampAnalysisExecutionOnRun({ goal: "balanced" }, 10);
    expect(m.analysisExecution?.insightsTarget).toBe(10);
    expect(m.analysisMode).toBe("standard");
  });

  it("detects frozen execution snapshot", () => {
    const m = stampAnalysisExecutionOnRun({ analysisMode: "professional" }, 12);
    expect(isAnalysisExecutionFrozen(m)).toBe(true);
    expect(isAnalysisExecutionFrozen({ analysisMode: "fast" })).toBe(false);
  });
});