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
    expect(Math.abs(r.score - 87)).toBeLessThanOrEqual(1);
    const used = r.breakdown.filter((b) => b.mode === "bonus" && !b.skipped);
    const pm = used.find((b) => b.kind === "product_match")!;
    const ai = used.find((b) => b.id === "ai_relevance" || b.kind === "ai")!;
    const sum = summarizeScoreCalculation(r.breakdown, r.score);
    expect(sum.reconstructionOk).toBe(true);
    const sumBase = sum.sumBasePoints!;
    expect(pm.points! + ai.points!).toBeCloseTo(sumBase, 1);
    expect(sum.adjustmentFactor).not.toBeNull();
    expect(sum.adjustmentFactor!).toBe(1);
    expect(sum.unroundedComposite!).toBeCloseTo(sumBase, 1);
    expect(r.score).toBe(sum.roundedFinal);
    expect(sum.roundedFinal).toBe(87);
    expect(pm.points).toBeCloseTo(52.5, 0.3);
    expect(ai.points).toBe(34.6);
    const fc = (p: number) => Math.round(p * (sum.adjustmentFactor ?? 1) * 10) / 10;
    expect(fc(pm.points!) + fc(ai.points!)).toBeCloseTo(sumBase, 1);
  });

  it("classifies computed criteria when note is missing", () => {
    const item: BreakdownItem = {
      id: "pm",
      kind: "product_match",
      label: "تطابق",
      mode: "bonus",
      weight: 10,
      value: 0.8,
      points: 8,
      skipped: false,
      note: "",
    };
    expect(classifyCriterionOutcome(item).category).toBe("computed");
    expect(classifyCriterionOutcome({ ...item, note: undefined as unknown as string }).category).toBe("computed");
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