import { describe, expect, it } from "vitest";
import { isAnalysisExecutionFrozen, resolveDiscoveryAnalysisExecution, stampAnalysisExecutionOnRun } from "./discovery-analysis-mode";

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