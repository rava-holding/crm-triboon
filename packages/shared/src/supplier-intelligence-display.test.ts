import { describe, expect, it } from "vitest";
import {
  buildStructuredRecommendationReason,
  formatDiscoveryEngineFlagState,
  isStrongProductMatchCriterion,
  enrichmentRunPreview,
  ENRICHMENT_PAID_EXECUTION_ENABLED,
  ENRICHMENT_PAID_UI_ENABLED,
  resolveNeedFitDisplay,
  buildScoreTimeline,
  listUnverifiedOrWeakFindings,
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
      { id: "dh", kind: "deal_history", label: "سابقه توافق", mode: "bonus", weight: 20, value: 0.7, points: 18, note: "۲ توافق", skipped: false },
      { id: "pm", kind: "product_match", label: "تطابق محصول", mode: "bonus", weight: 40, value: 0.85, points: 32, note: "محصول دقیق", skipped: false },
    ];
    expect(buildStructuredRecommendationReason(bd)).toContain("تطابق محصول");
  });

  it("excludes weak same-category product_match from reason", () => {
    const weak: BreakdownItem[] = [
      { id: "pm", kind: "product_match", label: "تطابق محصول", mode: "bonus", weight: 40, value: 0.6, points: 20, note: "هم‌دسته", skipped: false },
      { id: "ar", kind: "answer_rate", label: "نرخ پاسخ", mode: "bonus", weight: 10, value: 0.5, points: 8, note: "۵ تماس", skipped: false },
    ];
    const reason = buildStructuredRecommendationReason(weak);
    expect(reason).not.toContain("هم‌دسته");
    expect(reason).toContain("نرخ پاسخ");
    expect(isStrongProductMatchCriterion(weak[0]!)).toBe(false);
  });
});

describe("formatDiscoveryEngineFlagState", () => {
  it("detects live off + snapshot v3", () => {
    const s = formatDiscoveryEngineFlagState(false, "v3");
    expect(s.showMismatchHint).toBe(true);
  });
  it("detects live on + snapshot legacy", () => {
    const s = formatDiscoveryEngineFlagState(true, "legacy");
    expect(s.showMismatchHint).toBe(true);
  });
  it("aligned on", () => {
    expect(formatDiscoveryEngineFlagState(true, "v3").showMismatchHint).toBe(false);
  });
  it("aligned off", () => {
    expect(formatDiscoveryEngineFlagState(false, "legacy").showMismatchHint).toBe(false);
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

  it("allows paid sections under discovery-aligned billing", () => {
    const r = enrichmentRunPreview(basePlan, ["google_visibility"]);
    expect(r.canSubmit).toBe(true);
  });

  it("allows free sections", () => {
    const r = enrichmentRunPreview(basePlan, ["open_page_score"]);
    expect(r.canSubmit).toBe(true);
  });
});

describe("listUnverifiedOrWeakFindings", () => {
  it("explains CRM history when integration is unavailable", () => {
    const bd: BreakdownItem[] = [
      {
        id: "crm_history",
        kind: "crm_history",
        label: "سابقه در CRM تریبون",
        mode: "bonus",
        weight: 15,
        value: null,
        points: 0,
        skipped: true,
        note: "اتصال به CRM تریبون برقرار نیست (در محاسبه نیامد)",
      },
    ];
    const lines = listUnverifiedOrWeakFindings(bd);
    expect(lines[0]).toContain("نیاز به اتصال CRM تریبون");
  });
});

describe("buildScoreTimeline", () => {
  it("keeps discovery snapshot separate from enrichment scores", () => {
    const snap = { seoHealthScore: 40, seoHealthStatus: "ok" as const, salesOpportunityScore: null, salesOpportunityStatus: "unknown" as const, analysisCoverage: 0.5, analysisConfidence: 0.5, barterEligibility: "unknown" as const, barterReason: "", breakdown: { seoHealth: { internal: null, technical: null, external: null, google: null, weighted: null, weightsUsed: {} }, salesOpportunity: { needFit: null, commercial: null, tribuneServiceGap: null, purchaseContext: null, weighted: null, weightsUsed: {} }, coverageNotes: [] }, tribunePurchases: { status: "unknown" as const, purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null } };
    const newer = { ...snap, seoHealthScore: 70 };
    const tl = buildScoreTimeline(newer, { discoveryScoreSnapshot: snap, enrichmentScores: newer, rescoredAt: "2026-01-01T00:00:00Z", sections: {} });
    expect(tl).toHaveLength(2);
    expect(tl[0]!.scores.seoHealthScore).toBe(40);
    expect(tl[1]!.scores.seoHealthScore).toBe(70);
  });
});

describe("ENRICHMENT_PAID_UI_ENABLED", () => {
  it("is false for release QA", () => {
    expect(ENRICHMENT_PAID_UI_ENABLED).toBe(false);
    expect(ENRICHMENT_PAID_EXECUTION_ENABLED).toBe(false);
  });
});