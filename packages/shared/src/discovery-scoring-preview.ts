import type { SeoDiscoveryScoreWeights } from "./seo-discovery-score-config";
import { DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS } from "./seo-discovery-score-config";
import { computeScoreFamiliesV3, type ComputeScoreFamiliesV3Input } from "./scoring-engine-v3";
import {
  scoreCandidate,
  applyOverrides,
  sanitizeConfig,
  type BreakdownItem,
  type CandidateFacts,
  type ScoringConfig,
  type ScoringOverrides,
  type SeoFacts,
} from "./scoring";
import type { TribunePurchaseSnapshot, SeoDiscoveryScores } from "./seo-discovery-scores";
import type { SeoAnalysisReport } from "./seo-analysis";
import { effectiveSeoDiscoveryWeights } from "./discovery-scoring-goals";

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

/** اعتبارسنجی پیش‌نویس مودال (وزن‌های پروفایل + فاز ۲ با در نظر گرفتن خاموش‌ها) */
export function validateDiscoveryCustomizationDraft(
  draft: ScoringOverrides,
  seoWeights: SeoDiscoveryScoreWeights,
  disabledSeo: Iterable<string>,
): WeightValidationIssue[] {
  const eff = effectiveSeoDiscoveryWeights(
    { seoDiscoveryWeights: seoWeights, disableSeoDiscovery: [...disabledSeo] },
    DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
  );
  return [...validateProfileWeights(draft.weights ?? {}), ...validateSeoDiscoveryWeights(eff.weights)];
}

export interface DiscoveryPreviewCandidateInput {
  name: string;
  domain: string;
  source?: string;
  breakdown?: BreakdownItem[] | null;
  seoAnalysis?: SeoAnalysisReport | null;
  discoveryScores?: SeoDiscoveryScores | null;
  seoFacts?: SeoFacts | null;
}

/** بازسازی facts از snapshot ذخیره‌شده — فقط برای پیش‌نمایش محلی؛ بدون API */
export function discoveryCandidateFactsForPreview(
  input: DiscoveryPreviewCandidateInput,
): { facts: CandidateFacts; purchases: TribunePurchaseSnapshot; report?: SeoAnalysisReport } | null {
  const measured = (input.breakdown ?? []).filter((b) => b.mode === "bonus" && !b.skipped && b.value != null);
  if (measured.length < 2) return null;

  const facts: CandidateFacts = {
    name: input.name,
    domain: input.domain,
    sources: input.source ? [input.source] : undefined,
    searchedSources: 2,
  };
  const external: Record<string, { value: number }> = {};
  for (const b of measured) {
    const v = b.value!;
    switch (b.kind) {
      case "product_match":
        facts.textMatch = v;
        facts.exactProduct = v >= 0.7;
        facts.sameCategory = v >= 0.4;
        facts.sameGroup = v >= 0.25;
        break;
      case "ai":
        external[b.id] = { value: v };
        break;
      case "deal_history":
        facts.deals = v >= 0.34 ? Math.max(1, Math.round(v * 3)) : 0;
        break;
      case "answer_rate":
        facts.calls = 10;
        facts.answered = Math.max(0, Math.min(10, Math.round(v * 10)));
        break;
      case "cooperation":
        facts.partner = v >= 0.5;
        break;
      case "crm_history":
        facts.crmCustomer = v > 0;
        break;
      case "partner":
        facts.partner = v >= 0.5;
        break;
      case "seo_activity":
        if (input.seoFacts) facts.seo = input.seoFacts;
        else if (v > 0) facts.seo = { referringHosts: 2, reportageHosts: v >= 0.5 ? 1 : 0, followedHosts: 2, opr: null, samples: [] };
        break;
      case "source_rank":
        facts.rank = Math.max(0, Math.round((1 - v) * 12));
        break;
      case "multi_source":
        facts.searchedSources = Math.max(2, Math.round(v * 4));
        break;
      case "keyword":
        facts.textMatch = Math.max(facts.textMatch ?? 0, v);
        break;
      default:
        break;
    }
  }
  if (Object.keys(external).length) facts.external = external;
  if (input.seoAnalysis) facts.seoAnalysis = input.seoAnalysis;
  if (input.discoveryScores) facts.discoveryScores = input.discoveryScores;

  const purchases = input.discoveryScores?.tribunePurchases ?? emptyPurchases();
  return { facts, purchases, report: input.seoAnalysis ?? undefined };
}

export function previewScoreDeltaBetweenOverrides(
  profileBase: ScoringConfig,
  baselineOverrides: ScoringOverrides,
  draftOverrides: ScoringOverrides,
  facts: CandidateFacts,
  extra?: Omit<ComputeScoreFamiliesV3Input, "cfg" | "facts">,
): ScorePreviewDelta | null {
  const beforeCfg = sanitizeConfig(applyOverrides(profileBase, baselineOverrides));
  const afterCfg = sanitizeConfig(applyOverrides(profileBase, draftOverrides));
  if (JSON.stringify(beforeCfg) === JSON.stringify(afterCfg)) return null;
  const purchases = extra?.purchases ?? emptyPurchases();
  const beforeLegacy = scoreCandidate(beforeCfg, facts).score;
  const afterLegacy = scoreCandidate(afterCfg, facts).score;
  const beforeV3 = computeScoreFamiliesV3({ cfg: beforeCfg, facts, purchases, ...extra });
  const afterV3 = computeScoreFamiliesV3({ cfg: afterCfg, facts, purchases, ...extra });
  return {
    legacyNeedScore: beforeLegacy,
    legacyNeedScoreAfter: afterLegacy,
    needFitDisplayBefore: beforeV3.needFit.displayScore,
    needFitDisplayAfter: afterV3.needFit.displayScore,
    salesDisplayBefore: beforeV3.salesOpportunity.displayScore,
    salesDisplayAfter: afterV3.salesOpportunity.displayScore,
  };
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