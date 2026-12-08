import { describe, expect, it } from "vitest";
import { formatDiscoverySubscoreDisplay, resolveDiscoveryFamilyDisplay } from "./discovery-score-display";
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
});