import { describe, expect, it } from "vitest";
import { defaultScoringConfig, type BreakdownItem } from "./scoring";
import { discoveryGoalOverrides } from "./discovery-scoring-goals";
import {
  discoveryCandidateFactsForPreview,
  previewScoreDeltaBetweenOverrides,
  validateDiscoveryCustomizationDraft,
  validateSeoDiscoveryWeights,
} from "./discovery-scoring-preview";
import { DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS } from "./seo-discovery-score-config";

const sampleBreakdown = (): BreakdownItem[] => [
  { id: "pm", kind: "product_match", label: "تطابق", mode: "bonus", weight: 20, value: 0.82, points: 40, note: "" },
  { id: "dh", kind: "deal_history", label: "توافق", mode: "bonus", weight: 15, value: 0.6, points: 18, note: "" },
  { id: "seo", kind: "seo_activity", label: "سئو", mode: "bonus", weight: 10, value: null, points: 0, note: "", skipped: true },
];

describe("discovery scoring preview (modal)", () => {
  it("rejects invalid seo weights", () => {
    const issues = validateSeoDiscoveryWeights({
      seoHealth: { internal: -0.1, technical: 0, external: 0, google: 0 },
      salesOpportunity: { needFit: 0.2, commercial: 0.2, tribuneServiceGap: 0.2, purchaseContext: 0.2 },
    });
    expect(issues.some((i) => i.field === "seoHealth.internal")).toBe(true);
  });

  it("valid draft passes with defaults", () => {
    const base = defaultScoringConfig();
    const draft = discoveryGoalOverrides("balanced", base);
    const issues = validateDiscoveryCustomizationDraft(draft, DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS, []);
    expect(issues).toHaveLength(0);
  });

  it("facts builder returns null without enough measured criteria", () => {
    expect(
      discoveryCandidateFactsForPreview({
        name: "الف",
        domain: "a.ir",
        breakdown: [{ id: "x", kind: "product_match", label: "", mode: "bonus", weight: 10, value: 0.5, points: 10, note: "" }],
      }),
    ).toBeNull();
  });

  it("preview delta between overrides is pure and reflects weight change", () => {
    const profile = defaultScoringConfig();
    const baseline = discoveryGoalOverrides("balanced", profile);
    const dealId = profile.criteria.find((c) => c.kind === "deal_history")!.id;
    const draft: typeof baseline = { ...baseline, weights: { ...(baseline.weights ?? {}), [dealId]: 90 } };
    const built = discoveryCandidateFactsForPreview({
      name: "ب",
      domain: "b.ir",
      source: "google",
      breakdown: sampleBreakdown(),
    });
    expect(built).not.toBeNull();
    const delta = previewScoreDeltaBetweenOverrides(profile, baseline, draft, built!.facts, {
      purchases: built!.purchases,
    });
    expect(delta).not.toBeNull();
    expect(delta!.legacyNeedScore).not.toBe(delta!.legacyNeedScoreAfter);
  });

  it("parallel discovery overrides stay isolated in preview path", () => {
    const base = defaultScoringConfig();
    const j1 = discoveryGoalOverrides("best_supplier", base);
    const j2 = discoveryGoalOverrides("sales_opportunity", base);
    expect(j1.discoveryRun?.goal).not.toBe(j2.discoveryRun?.goal);
    const issues1 = validateDiscoveryCustomizationDraft(j1, j1.discoveryRun!.seoDiscoveryWeights!, []);
    const issues2 = validateDiscoveryCustomizationDraft(j2, j2.discoveryRun!.seoDiscoveryWeights!, []);
    expect(issues1).toHaveLength(0);
    expect(issues2).toHaveLength(0);
  });

  it("cancel scenario: no delta when draft equals baseline", () => {
    const base = defaultScoringConfig();
    const ov = discoveryGoalOverrides("sales_opportunity", base);
    const built = discoveryCandidateFactsForPreview({ name: "ج", domain: "c.ir", breakdown: sampleBreakdown() });
    const delta = previewScoreDeltaBetweenOverrides(base, ov, ov, built!.facts);
    expect(delta).toBeNull();
  });
});