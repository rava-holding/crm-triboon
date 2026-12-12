import { describe, expect, it } from "vitest";
import { applyOverrides, defaultScoringConfig, sanitizeConfig, stampAnalysisExecutionOnRun } from "@triboon/shared";
import { splitEstimateUsd } from "./estimate";

/**
 * برآورد ترکیبی: Serper (استاندارد بیشتر) + مدل (حرفه‌ای بیشتر).
 * این تست فقط شکل منطقی اجزا را چک می‌کند؛ estimate کامل در integration با DB است.
 */
describe("estimate pricing shape by mode", () => {
  const cfgFor = (mode: "fast" | "standard" | "professional") => {
    const run = stampAnalysisExecutionOnRun({ analysisMode: mode }, 10);
    return sanitizeConfig(applyOverrides(defaultScoringConfig(), { maxResults: 10, discoveryRun: run, sources: { ...defaultScoringConfig().sources, google: true, ai: true } }));
  };

  it("insights and page depth increase with mode", () => {
    const fast = cfgFor("fast").discoveryRun!.analysisExecution!;
    const std = cfgFor("standard").discoveryRun!.analysisExecution!;
    const pro = cfgFor("professional").discoveryRun!.analysisExecution!;
    expect(fast.insightsTarget).toBeLessThan(std.insightsTarget);
    expect(pro.multiPageMax).toBeGreaterThan(std.multiPageMax);
    expect(pro.professionalSalesBrief).toBe(true);
    expect(fast.professionalSalesBrief).toBe(false);
  });

  it("splitEstimateUsd separates search rows", () => {
    const items = [
      { step: "ai_search:x", label: "a", model: "m", calls: 1, usd: 0.05, basis: "price" as const },
      { step: "search_discovery", label: "b", model: "—", calls: 1, usd: 0.02, basis: "price" as const },
      { step: "search_offpage", label: "c", model: "—", calls: 1, usd: 0.1, basis: "price" as const },
    ];
    const s = splitEstimateUsd(items);
    expect(s.aiUsd).toBeCloseTo(0.05, 4);
    expect(s.searchUsd).toBeCloseTo(0.12, 4);
  });
});