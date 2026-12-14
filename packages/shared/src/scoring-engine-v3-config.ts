import type { SeoDiscoveryScoreWeights } from "./seo-discovery-score-config";
import { DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS } from "./seo-discovery-score-config";
import type { ScoringConfig } from "./scoring";

export const SCORING_ENGINE_VERSION = "v3" as const;
export const NEED_FIT_ENGINE_VERSION = "v3";
export const SEO_HEALTH_ENGINE_VERSION = "v3";
export const SALES_OPPORTUNITY_ENGINE_VERSION = "v3.1";

/** آستانه‌های versioned — در snapshot کشف ذخیره می‌شوند */
export interface ScoringV3ThresholdSnapshot {
  needFitMinWeightedCoverage: number;
  needFitMinMeasuredCount: number;
  salesMinWeightedCoverage: number;
  salesMinMeasuredCriteria: number;
  seoMinPillarsForDisplay: number;
}

export const DEFAULT_V3_THRESHOLDS: ScoringV3ThresholdSnapshot = {
  needFitMinWeightedCoverage: 0.35,
  needFitMinMeasuredCount: 2,
  salesMinWeightedCoverage: 0.55,
  salesMinMeasuredCriteria: 2,
  seoMinPillarsForDisplay: 2,
};

/** TTL تازگی (روز) — قرارداد موجود SEO cache ~۳۰ روز */
export const EVIDENCE_FRESHNESS_TTL_DAYS = {
  seoAnalysis: 30,
  seoBacklink: 30,
  crmPurchase: 90,
  profileCriterion: 365,
} as const;

export interface ScoringV3RunSnapshot {
  scoringEngineVersion: typeof SCORING_ENGINE_VERSION | "legacy";
  needFitEngineVersion: string;
  seoHealthEngineVersion: string;
  salesOpportunityEngineVersion: string;
  thresholds: ScoringV3ThresholdSnapshot;
  seoWeights: SeoDiscoveryScoreWeights;
  disabledSeoDiscovery: string[];
}

export function defaultV3RunSnapshot(weights = DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS, disabled: string[] = []): ScoringV3RunSnapshot {
  return {
    scoringEngineVersion: SCORING_ENGINE_VERSION,
    needFitEngineVersion: NEED_FIT_ENGINE_VERSION,
    seoHealthEngineVersion: SEO_HEALTH_ENGINE_VERSION,
    salesOpportunityEngineVersion: SALES_OPPORTUNITY_ENGINE_VERSION,
    thresholds: { ...DEFAULT_V3_THRESHOLDS },
    seoWeights: weights,
    disabledSeoDiscovery: [...disabled],
  };
}

export function parseV3ThresholdSnapshot(raw: Partial<ScoringV3ThresholdSnapshot> | undefined): ScoringV3ThresholdSnapshot {
  const d = DEFAULT_V3_THRESHOLDS;
  if (!raw) return { ...d };
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
  return {
    needFitMinWeightedCoverage: num(raw.needFitMinWeightedCoverage, d.needFitMinWeightedCoverage),
    needFitMinMeasuredCount: Math.round(num(raw.needFitMinMeasuredCount, d.needFitMinMeasuredCount)),
    salesMinWeightedCoverage: num(raw.salesMinWeightedCoverage, d.salesMinWeightedCoverage),
    salesMinMeasuredCriteria: Math.round(num(raw.salesMinMeasuredCriteria, d.salesMinMeasuredCriteria)),
    seoMinPillarsForDisplay: Math.round(num(raw.seoMinPillarsForDisplay, d.seoMinPillarsForDisplay)),
  };
}

/** override نمی‌تواند آستانه‌های حداقل شواهد را زیر پیش‌فرض ببرد */
export function stampScoringV3DiscoveryRun(
  cfg: ScoringConfig,
  weights = DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
  disabled: string[] = [],
): ScoringConfig {
  const scoringV3 = defaultV3RunSnapshot(weights, disabled);
  return {
    ...cfg,
    discoveryRun: {
      ...cfg.discoveryRun,
      scoringEngineVersion: SCORING_ENGINE_VERSION,
      scoringV3,
    },
  };
}

export function resolveEffectiveV3Thresholds(raw?: Partial<ScoringV3ThresholdSnapshot>): ScoringV3ThresholdSnapshot {
  const p = parseV3ThresholdSnapshot(raw);
  const d = DEFAULT_V3_THRESHOLDS;
  return {
    needFitMinWeightedCoverage: Math.max(p.needFitMinWeightedCoverage, d.needFitMinWeightedCoverage),
    needFitMinMeasuredCount: Math.max(p.needFitMinMeasuredCount, d.needFitMinMeasuredCount),
    salesMinWeightedCoverage: Math.max(p.salesMinWeightedCoverage, d.salesMinWeightedCoverage),
    salesMinMeasuredCriteria: Math.max(p.salesMinMeasuredCriteria, d.salesMinMeasuredCriteria),
    seoMinPillarsForDisplay: Math.max(p.seoMinPillarsForDisplay, d.seoMinPillarsForDisplay),
  };
}