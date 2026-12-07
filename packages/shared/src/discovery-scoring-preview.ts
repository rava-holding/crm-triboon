import type { SeoDiscoveryScoreWeights } from "./seo-discovery-score-config";
import { computeScoreFamiliesV3, type ComputeScoreFamiliesV3Input } from "./scoring-engine-v3";
import { scoreCandidate, applyOverrides, sanitizeConfig, type CandidateFacts, type ScoringConfig, type ScoringOverrides } from "./scoring";
import type { TribunePurchaseSnapshot } from "./seo-discovery-scores";

export interface WeightValidationIssue {
  field: string;
  message: string;
}

/** اعتبارسنجی وزن‌های فاز ۲ — جمع منفی / NaN / صفر */
export function validateSeoDiscoveryWeights(w: SeoDiscoveryScoreWeights): WeightValidationIssue[] {
  const issues: WeightValidationIssue[] = [];
  const groups: [string, Record<string, number>][] = [
    ["seoHealth", w.seoHealth],
    ["salesOpportunity", w.salesOpportunity],
  ];
  for (const [g, obj] of groups) {
    let sum = 0;
    for (const [k, v] of Object.entries(obj)) {
      if (!Number.isFinite(v) || Number.isNaN(v)) issues.push({ field: `${g}.${k}`, message: "عدد نامعتبر" });
      if (v < 0) issues.push({ field: `${g}.${k}`, message: "وزن منفی مجاز نیست" });
      sum += v > 0 ? v : 0;
    }
    if (sum <= 0) issues.push({ field: g, message: "مجموع وزن‌های فعال صفر است" });
  }
  return issues;
}

export function validateProfileWeights(weights: Record<string, number>): WeightValidationIssue[] {
  const issues: WeightValidationIssue[] = [];
  for (const [k, v] of Object.entries(weights)) {
    if (!Number.isFinite(v) || Number.isNaN(v)) issues.push({ field: k, message: "عدد نامعتبر" });
    if (v < 0) issues.push({ field: k, message: "وزن منفی مجاز نیست" });
  }
  return issues;
}

export interface ScorePreviewDelta {
  legacyNeedScore: number;
  legacyNeedScoreAfter: number;
  needFitDisplayBefore: number | null;
  needFitDisplayAfter: number | null;
  salesDisplayBefore: number | null;
  salesDisplayAfter: number | null;
}

const emptyPurchases = (): TribunePurchaseSnapshot => ({
  status: "unknown",
  purchaseCount: null,
  totalAmountRials: null,
  lastPurchaseAt: null,
  serviceTypes: [],
  purchaseContinuity: null,
  customerStatus: null,
  cooperationHistory: null,
});

/** pure — بدون API؛ برای مودال سفارشی‌سازی */
export function previewScoreDelta(
  baseCfg: ScoringConfig,
  facts: CandidateFacts,
  override: ScoringOverrides,
  extra?: Omit<ComputeScoreFamiliesV3Input, "cfg" | "facts">,
): ScorePreviewDelta {
  const beforeCfg = sanitizeConfig(baseCfg);
  const afterCfg = sanitizeConfig(applyOverrides(baseCfg, override));
  const beforeLegacy = scoreCandidate(beforeCfg, facts).score;
  const afterLegacy = scoreCandidate(afterCfg, facts).score;
  const beforeV3 = computeScoreFamiliesV3({ cfg: beforeCfg, facts, purchases: extra?.purchases ?? emptyPurchases(), ...extra });
  const afterV3 = computeScoreFamiliesV3({ cfg: afterCfg, facts, purchases: extra?.purchases ?? emptyPurchases(), ...extra });
  return {
    legacyNeedScore: beforeLegacy,
    legacyNeedScoreAfter: afterLegacy,
    needFitDisplayBefore: beforeV3.needFit.displayScore,
    needFitDisplayAfter: afterV3.needFit.displayScore,
    salesDisplayBefore: beforeV3.salesOpportunity.displayScore,
    salesDisplayAfter: afterV3.salesOpportunity.displayScore,
  };
}