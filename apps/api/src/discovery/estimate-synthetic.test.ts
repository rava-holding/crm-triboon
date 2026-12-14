import { describe, expect, it } from "vitest";
import { applyDiscoveryModeTypicalFloor, enforceModeCostOrdering, syntheticOrderedTotals, type SyntheticCostInput } from "./estimate-synthetic";

describe("synthetic discovery cost ordering", () => {
  const input: SyntheticCostInput = {
    maxResults: 10,
    googlePhrases: 7,
    googleSource: true,
    enrichTop: 10,
    usdPerCredit: 0.012,
    oprReserveUsd: 0,
    aiSearchUsd: 0.04,
    queryGenUsd: 0.002,
    scoringUsdPerCall: 0.006,
    profileUsdPerCall: 0.01,
    insightUsdPerPass: 0.0035,
    seoInsightsOn: true,
  };

  it("budgets every smart finalist when enrichment is enabled", () => {
    const off = syntheticOrderedTotals({ ...input, enrichTop: 0 });
    const on = syntheticOrderedTotals({ ...input, enrichTop: 1 });
    expect(on.smart - off.smart).toBeCloseTo(input.maxResults * input.profileUsdPerCall, 4);
  });

  it("orders fast < standard < professional", () => {
    const t = syntheticOrderedTotals(input);
    expect(t.fast).toBeLessThan(t.standard);
    expect(t.standard).toBeLessThan(t.professional);
  });

  it("professional exceeds standard when Serper-heavy standard (like plan UI)", () => {
    const t = syntheticOrderedTotals(input);
    expect(t.professional).toBeGreaterThan(t.standard + 0.01);
  });

  it("applyDiscoveryModeTypicalFloor lifts professional above standard-like formula", () => {
    const ordered = syntheticOrderedTotals(input);
    const proFormula = 0.1696;
    const stdFormula = 0.1825;
    const floored = applyDiscoveryModeTypicalFloor("professional", proFormula, ordered, input, 0.05);
    expect(floored).toBeGreaterThan(stdFormula);
  });

  it("enforceModeCostOrdering fixes inverted inputs", () => {
    const fixed = enforceModeCostOrdering({ fast: 0.2, standard: 0.15, professional: 0.1, smart: 0.05 });
    expect(fixed.fast).toBeLessThan(fixed.standard);
    expect(fixed.standard).toBeLessThan(fixed.professional);
  });
});