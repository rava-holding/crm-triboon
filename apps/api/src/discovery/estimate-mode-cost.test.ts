import { describe, expect, it } from "vitest";
import { applyOverrides, defaultScoringConfig, sanitizeConfig, stampAnalysisExecutionOnRun } from "@triboon/shared";
import { plannedSearchCredits } from "./search-cost-plan";
import { analysisExecutionClampPaidSeo } from "./pipeline-v2";

/** تفاوت برآورد اعتبار وب و کار تحلیلی بین حالت‌ها (بدون DB) */
describe("discovery mode cost shape", () => {
  const base = (mode: "fast" | "standard" | "professional", maxResults = 10) => {
    const run = stampAnalysisExecutionOnRun({ analysisMode: mode }, maxResults);
    return sanitizeConfig(applyOverrides(defaultScoringConfig(), { maxResults, discoveryRun: run }));
  };

  it("fast uses fewer serper credits than standard when google phrases are on", () => {
    const fastExec = analysisExecutionClampPaidSeo(base("fast").discoveryRun!.analysisExecution!)!;
    const stdExec = analysisExecutionClampPaidSeo(base("standard").discoveryRun!.analysisExecution!)!;
    const fastPlan = plannedSearchCredits({ googleSource: true, googlePhrases: 7, maxResults: 10, exec: fastExec, openPageRankConfigured: false });
    const stdPlan = plannedSearchCredits({ googleSource: true, googlePhrases: 7, maxResults: 10, exec: stdExec, openPageRankConfigured: false });
    expect(stdPlan.serper).toBeGreaterThan(fastPlan.serper);
    expect(fastPlan.offpage).toBe(0);
    expect(stdPlan.offpage).toBeGreaterThan(0);
  });

  it("insights target differs between fast and professional at same quota", () => {
    const fast = base("fast", 10).discoveryRun!.analysisExecution!.insightsTarget;
    const pro = base("professional", 10).discoveryRun!.analysisExecution!.insightsTarget;
    expect(fast).toBe(3);
    expect(pro).toBe(10);
  });
});