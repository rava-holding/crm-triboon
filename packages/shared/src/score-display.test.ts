import { describe, expect, it } from "vitest";
import {
  classifyCriterionOutcome,
  scoreCoverageFromBreakdown,
  summarizeScoreCalculation,
} from "./score-display";
import { defaultScoringConfig, scoreCandidate, type BreakdownItem } from "./scoring";

describe("score-display", () => {
  it("coverage for pardispcp-like two-criterion score", () => {
    const cfg = defaultScoringConfig();
    const r = scoreCandidate(cfg, {
      name: "پاردیس",
      domain: "pardispcp.com",
      sources: ["web"],
      searchedSources: 1,
      textMatch: 1,
      external: { ai_relevance: { value: 0.9, note: "فروشگاه مبل" } },
    });
    const cov = scoreCoverageFromBreakdown(r.breakdown);
    expect(cov.computedBonusCount).toBe(2);
    expect(cov.activeBonusCount).toBe(9);
    expect(Math.abs(r.score - 96)).toBeLessThanOrEqual(1);
    const used = r.breakdown.filter((b) => b.mode === "bonus" && !b.skipped);
    const pm = used.find((b) => b.kind === "product_match")!;
    const ai = used.find((b) => b.id === "ai_relevance" || b.kind === "ai")!;
    expect(pm.points).toBe(61.5);
    expect(ai.points).toBe(34.6);
    expect(pm.points + ai.points).toBe(96.1);

    const sum = summarizeScoreCalculation(r.breakdown, r.score);
    expect(sum.reconstructionOk).toBe(true);
    expect(sum.sumBasePoints).toBe(96.1);
    expect(sum.adjustmentFactor).toBe(1);
    expect(sum.unroundedComposite).toBe(96.1);
    expect(sum.roundedFinal).toBe(96);
    const fc = (p: number) => Math.round(p * (sum.adjustmentFactor ?? 1) * 10) / 10;
    expect(fc(pm.points) + fc(ai.points)).toBe(96.1);
  });

  it("classifies skip reasons without guessing", () => {
    const item: BreakdownItem = {
      id: "a",
      kind: "answer_rate",
      label: "نرخ پاسخ",
      mode: "bonus",
      weight: 30,
      value: null,
      points: 0,
      note: "تأمین‌کنندهٔ جدید (در محاسبه نیامد)",
      skipped: true,
    };
    expect(classifyCriterionOutcome(item).category).toBe("no_history");
  });

  it("seo timeout maps to timeout category", () => {
    const item: BreakdownItem = {
      id: "s",
      kind: "seo_activity",
      label: "سئو",
      mode: "bonus",
      weight: 12,
      value: null,
      points: 0,
      note: "بررسی نشد: بودجهٔ زمانی مرحله تمام شد (در محاسبه نیامد)",
      skipped: true,
    };
    expect(classifyCriterionOutcome(item, { seoNote: "بودجهٔ زمانی مرحله تمام شد" }).category).toBe("timeout");
  });
});