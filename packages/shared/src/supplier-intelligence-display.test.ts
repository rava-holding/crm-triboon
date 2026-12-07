import { describe, expect, it } from "vitest";
import {
  buildStructuredRecommendationReason,
  enrichmentRunPreview,
  ENRICHMENT_PAID_UI_ENABLED,
  resolveNeedFitDisplay,
  buildScoreTimeline,
} from "./supplier-intelligence-display";
import type { EnrichmentCompletionPlan } from "./candidate-enrichment";
import type { BreakdownItem } from "./scoring";

describe("resolveNeedFitDisplay", () => {
  it("does not fallback legacy when v3 displayScore is null", () => {
    const d = resolveNeedFitDisplay(
      {
        seoHealthScore: null,
        seoHealthStatus: "unknown",
        salesOpportunityScore: null,
        salesOpportunityStatus: "unknown",
        analysisCoverage: 0,
        analysisConfidence: 0,
        barterEligibility: "unknown",
        barterReason: "",
        breakdown: { seoHealth: { internal: null, technical: null, external: null, google: null, weighted: null, weightsUsed: {} }, salesOpportunity: { needFit: null, commercial: null, tribuneServiceGap: null, purchaseContext: null, weighted: null, weightsUsed: {} }, coverageNotes: [] },
        tribunePurchases: { status: "unknown", purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null },
        scoreFamilies: {
          scoringEngineVersion: "v3",
          needFit: { displayScore: null, rawScore: 55, confidence: 0.5, status: "insufficient_evidence", weightedCoverage: 0.2, validWeightedCoverage: 0.1, measuredCount: 1, applicableCount: 4, criteriaBreakdown: [], evidenceSources: [], computedAt: "2026-01-01T00:00:00Z", engineVersion: "v3" },
          seoHealth: { displayScore: null, rawScore: null, confidence: 0, status: "insufficient_evidence", weightedCoverage: 0, validWeightedCoverage: 0, measuredCount: 0, applicableCount: 0, criteriaBreakdown: [], evidenceSources: [], computedAt: "2026-01-01T00:00:00Z", engineVersion: "v3" },
          salesOpportunity: { displayScore: null, rawScore: null, confidence: 0, status: "insufficient_evidence", weightedCoverage: 0, validWeightedCoverage: 0, measuredCount: 0, applicableCount: 0, criteriaBreakdown: [], evidenceSources: [], computedAt: "2026-01-01T00:00:00Z", engineVersion: "v3" },
          legacyNeedMatchScore: 72,
          legacyConfidence: 0.8,
          excluded: false,
          excludedReason: null,
          snapshot: { scoringEngineVersion: "v3", needFitEngineVersion: "v3", seoHealthEngineVersion: "v3", salesOpportunityEngineVersion: "v3", thresholds: {} as never, seoWeights: {} as never, disabledSeoDiscovery: [] },
        },
      },
      72,
    );
    expect(d.score).toBeNull();
    expect(d.label).toBe("شواهد ناکافی");
    expect(d.showRing).toBe(false);
    expect(d.legacyOperationalScore).toBe(72);
  });
});

describe("buildStructuredRecommendationReason", () => {
  it("builds from breakdown not ai", () => {
    const bd: BreakdownItem[] = [
      { id: "pm", kind: "product_match", label: "تطابق محصول", mode: "bonus", weight: 40, value: 0.8, points: 32, note: "کالای هم‌دسته", skipped: false },
    ];
    expect(buildStructuredRecommendationReason(bd)).toContain("تطابق محصول");
  });
});

describe("enrichmentRunPreview", () => {
  const basePlan: EnrichmentCompletionPlan = {
    sections: [
      {
        id: "open_page_score",
        label: "OPS",
        completeness: "not_checked",
        source: "none",
        costClass: "free_allowed",
        recoverableFromCache: false,
        requiresPaidApproval: false,
        estimatedRequests: 1,
        estimatedUsd: 0,
      },
      {
        id: "google_visibility",
        label: "گوگل",
        completeness: "not_checked",
        source: "none",
        costClass: "paid_api",
        recoverableFromCache: false,
        requiresPaidApproval: true,
        estimatedRequests: 2,
        estimatedUsd: null,
      },
    ],
    totals: { sectionsComplete: 0, sectionsActionable: 2, freeOperations: 1, paidOperations: 1, unknownCostOperations: 1, estimatedUsd: null, maxRequests: 3 },
  };

  it("blocks paid with unknown cost", () => {
    const r = enrichmentRunPreview(basePlan, ["google_visibility"]);
    expect(r.canSubmit).toBe(false);
  });

  it("allows free sections", () => {
    const r = enrichmentRunPreview(basePlan, ["open_page_score"]);
    expect(r.canSubmit).toBe(true);
  });
});

describe("buildScoreTimeline", () => {
  it("keeps discovery snapshot separate from enrichment scores", () => {
    const snap = { seoHealthScore: 40, seoHealthStatus: "ok" as const, salesOpportunityScore: null, salesOpportunityStatus: "unknown" as const, analysisCoverage: 0.5, analysisConfidence: 0.5, barterEligibility: "unknown" as const, barterReason: "", breakdown: { seoHealth: { internal: null, technical: null, external: null, google: null, weighted: null, weightsUsed: {} }, salesOpportunity: { needFit: null, commercial: null, tribuneServiceGap: null, purchaseContext: null, weighted: null, weightsUsed: {} }, coverageNotes: [] }, tribunePurchases: { status: "unknown" as const, purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null } };
    const newer = { ...snap, seoHealthScore: 70 };
    const tl = buildScoreTimeline(newer, { discoveryScoreSnapshot: snap, enrichmentScores: newer, rescoredAt: "2026-01-01T00:00:00Z" });
    expect(tl).toHaveLength(2);
    expect(tl[0]!.scores.seoHealthScore).toBe(40);
    expect(tl[1]!.scores.seoHealthScore).toBe(70);
  });
});

describe("ENRICHMENT_PAID_UI_ENABLED", () => {
  it("is false for release QA", () => {
    expect(ENRICHMENT_PAID_UI_ENABLED).toBe(false);
  });
});