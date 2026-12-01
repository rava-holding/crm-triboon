/**
 * کنترل بصری سبک: کلاس‌های روشن/تاریک و ساختار متن کارت/مودال از fixture ثابت.
 * (رندر React در این پکیج نیست؛ محتوای قابل‌نمایش از همان دادهٔ pardispcp است.)
 */
import { describe, expect, it } from "vitest";
import { defaultScoringConfig, scoreCandidate } from "./scoring";
import { scoreCoverageFromBreakdown, summarizeScoreCalculation } from "./score-display";

const FIXTURE = () => {
  const r = scoreCandidate(defaultScoringConfig(), {
    name: "پاردیس",
    domain: "pardispcp.com",
    sources: ["web"],
    searchedSources: 1,
    textMatch: 1,
    external: { ai_relevance: { value: 0.9, note: "فروشگاه مبل" } },
  });
  return { score: r.score, breakdown: r.breakdown };
};

describe("score UI fixture (pardispcp)", () => {
  it("card meta copy", () => {
    const { breakdown } = FIXTURE();
    const cov = scoreCoverageFromBreakdown(breakdown);
    expect(cov.computedBonusCount).toBe(2);
    expect(cov.activeBonusCount).toBe(9);
    expect(Math.round(cov.weightCoverage * 100)).toBe(37);
    expect(cov.lowData).toBe(true);
  });

  it("modal summary arithmetic", () => {
    const { score, breakdown } = FIXTURE();
    const calc = summarizeScoreCalculation(breakdown, score);
    expect(calc.reconstructionOk).toBe(true);
    expect(calc.sumBasePoints).toBeCloseTo(87, 0.2);
    expect(calc.roundedFinal).toBe(87);
  });

  it("design token classes present in web components (grep guard)", async () => {
    const { readFile } = await import("node:fs/promises");
    const { resolve } = await import("node:path");
    const root = resolve(import.meta.dirname, "../../../apps/web/src/components");
    const discovery = await readFile(resolve(root, "Discovery.tsx"), "utf8");
    const explain = await readFile(resolve(root, "ScoreExplain.tsx"), "utf8");
    expect(discovery).toMatch(/BarChart3/);
    expect(discovery).not.toMatch(/ScoreCardMeta/);
    expect(explain).toMatch(/ScoreOverview/);
    expect(explain).toMatch(/dark:from-panel/);
    expect(explain).toMatch(/bg-growth\/10|text-growth-deep/);
  });
});