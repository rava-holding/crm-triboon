import { describe, expect, it } from "vitest";
import { familyMetricHint, formatDiscoverySubscoreDisplay, resolveDiscoveryFamilyDisplay } from "./discovery-score-display";
import type { ScoreFamilyResult } from "./scoring-engine-v3";
import type { SeoDiscoveryScores } from "./seo-discovery-scores";

describe("discovery-score-display", () => {
  it("v3 ignores legacy numeric when insufficient_evidence", () => {
    expect(formatDiscoverySubscoreDisplay(100, "ok", "insufficient_evidence", { engineV3: true })).toBe("شواهد ناکافی");
  });

  it("historical legacy note when v3 display null but legacy score set", () => {
    const scores = {
      seoHealthScore: null,
      seoHealthStatus: "unknown",
      salesOpportunityScore: 100,
      salesOpportunityStatus: "ok",
      scoreFamilies: {
        scoringEngineVersion: "v3",
        salesOpportunity: { displayScore: null, status: "insufficient_evidence" },
        seoHealth: { displayScore: null, status: "insufficient_evidence" },
      },
    } as unknown as SeoDiscoveryScores;
    const d = resolveDiscoveryFamilyDisplay(scores, "salesOpportunity");
    expect(d.label).toBe("شواهد ناکافی");
    expect(d.score).toBeNull();
    expect(d.historicalLegacyNote).toMatch(/۱۰۰/);
  });

  it("sales hides rawScore when v3 display is withheld", () => {
    const scores = {
      salesOpportunityScore: null,
      salesOpportunityStatus: "unknown",
      scoreFamilies: {
        scoringEngineVersion: "v3",
        salesOpportunity: { displayScore: null, rawScore: 55, status: "insufficient_evidence" },
      },
    } as unknown as SeoDiscoveryScores;
    const d = resolveDiscoveryFamilyDisplay(scores, "salesOpportunity");
    expect(d.score).toBeNull();
    expect(d.showRing).toBe(false);
    expect(d.label).toBe("شواهد ناکافی");
  });

  it("resolveDiscoveryFamilyDisplay uses v3 display when ok", () => {
    const scores = {
      salesOpportunityScore: 40,
      salesOpportunityStatus: "provisional",
      scoreFamilies: {
        scoringEngineVersion: "v3",
        salesOpportunity: { displayScore: 72, status: "ok" },
      },
    } as unknown as SeoDiscoveryScores;
    const d = resolveDiscoveryFamilyDisplay(scores, "salesOpportunity");
    expect(d.score).toBe(72);
    expect(d.label).toBe("۷۲");
    expect(d.historicalLegacyNote).toBeNull();
  });

  it("familyMetricHint explains sales insufficient with need fit", () => {
    const family = {
      displayScore: null,
      rawScore: null,
      status: "insufficient_evidence",
      criteriaBreakdown: [{ key: "needFit", state: "measured", note: "", weight: 1, label: "n", value: 70, quality: 1 }],
    } as unknown as ScoreFamilyResult;
    expect(familyMetricHint(family, "salesOpportunity")).toMatch(/ظرفیت تجاری/);
  });
});