import type { SeoAnalysisReport, SeoField } from "./seo-analysis";
import type { SeoDiscoveryScoreWeights } from "./seo-discovery-score-config";
import { DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS } from "./seo-discovery-score-config";
import type { TribunePurchaseSnapshot } from "./seo-discovery-scores";
import {
  scoreExternalComposite,
  scoreExternalCompositeFromSeoFacts,
  scoreGoogle,
  scoreInternal,
  scoreTechnical,
} from "./seo-discovery-scores";
import {
  classifyCriterionEvidence,
  INDEPENDENT_SALES_KEYS,
  NEED_FIT_CRITERION_KINDS,
  type CriterionEvidenceRow,
  type EvidenceQuality,
  type EvidenceState,
} from "./evidence-state";
import { computeFamilyConfidenceV3, type EvidenceFreshnessInput } from "./scoring-confidence-v3";
import {
  EVIDENCE_FRESHNESS_TTL_DAYS,
  NEED_FIT_ENGINE_VERSION,
  resolveEffectiveV3Thresholds,
  SALES_OPPORTUNITY_ENGINE_VERSION,
  SCORING_ENGINE_VERSION,
  SEO_HEALTH_ENGINE_VERSION,
  type ScoringV3RunSnapshot,
  type ScoringV3ThresholdSnapshot,
} from "./scoring-engine-v3-config";
import { passesProductRelevanceGate } from "./product-relevance-gate";
import {
  scoreCandidate,
  type CandidateFacts,
  type ScoringConfig,
  type SeoFacts,
} from "./scoring";

export type ScoreFamilyStatus = "ok" | "provisional" | "insufficient_evidence" | "legacy";

export interface FamilyCriterionBreakdown {
  key: string;
  label: string;
  weight: number;
  state: EvidenceState;
  value: number | null;
  note?: string;
  quality: EvidenceQuality;
}

export interface ScoreFamilyResult {
  rawScore: number | null;
  displayScore: number | null;
  weightedCoverage: number;
  /** پوشش معتبر: فقط measured با کیفیت کامل (نه stale / provisional) */
  validWeightedCoverage: number;
  measuredCount: number;
  applicableCount: number;
  confidence: number;
  status: ScoreFamilyStatus;
  criteriaBreakdown: FamilyCriterionBreakdown[];
  evidenceSources: string[];
  computedAt: string;
  engineVersion: string;
}

export interface ScoreFamiliesV3 {
  scoringEngineVersion: typeof SCORING_ENGINE_VERSION;
  snapshot: ScoringV3RunSnapshot;
  needFit: ScoreFamilyResult;
  seoHealth: ScoreFamilyResult;
  salesOpportunity: ScoreFamilyResult;
  excluded: boolean;
  excludedReason: string | null;
  /** امتیاز عملیاتی legacy برای رتبه‌بندی — بدون تغییر موتور قبلی */
  legacyNeedMatchScore: number;
  legacyConfidence: number;
}

const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

const fieldUsable = <T>(f: SeoField<T> | undefined): f is SeoField<T> & { kind: "documented" | "inferred" } =>
  !!f && (f.kind === "documented" || f.kind === "inferred");

export function buildEvidenceFreshnessInput(args: {
  runAt: string;
  report?: SeoAnalysisReport | null;
  seoFacts?: SeoFacts | null;
  purchases?: TribunePurchaseSnapshot;
}): EvidenceFreshnessInput {
  const verified = args.seoFacts?.samples?.map((s) => s.verifiedAt).filter(Boolean) as string[] | undefined;
  const backlinkAt = verified?.length ? verified.reduce((a, b) => (a > b ? a : b)) : null;
  return {
    runAt: args.runAt,
    seoAnalysisAt: args.report?.analyzedAt ?? null,
    seoBacklinkAt: backlinkAt,
    crmPurchaseAt: args.purchases?.lastPurchaseAt ?? null,
  };
}

function isSeoEvidenceStale(analyzedAt: string | null | undefined, runAt: string): boolean {
  const age = (Date.parse(runAt) - Date.parse(analyzedAt ?? "")) / (1000 * 60 * 60 * 24);
  return !Number.isFinite(age) || age > EVIDENCE_FRESHNESS_TTL_DAYS.seoAnalysis;
}

function needFitUsableForSales(needFit: ScoreFamilyResult): boolean {
  if (needFit.status === "insufficient_evidence" || needFit.status === "legacy") return false;
  if (needFit.rawScore == null) return false;
  if (needFit.status === "ok" || needFit.status === "provisional") return true;
  return needFit.displayScore != null;
}

function coverageFromRows(rows: { weight: number; state: EvidenceState; countsTowardValidCoverage: boolean; countsTowardHistoricalCoverage: boolean }[]): {
  weightedCoverage: number;
  validWeightedCoverage: number;
  measuredCount: number;
  applicableCount: number;
} {
  const applicable = rows.filter((r) => r.weight > 0 && r.state !== "not_applicable");
  const applicableWeight = applicable.reduce((s, r) => s + r.weight, 0);
  if (applicableWeight <= 0) {
    return { weightedCoverage: 0, validWeightedCoverage: 0, measuredCount: 0, applicableCount: 0 };
  }
  const historicalWeight = applicable.filter((r) => r.countsTowardHistoricalCoverage).reduce((s, r) => s + r.weight, 0);
  const validWeight = applicable.filter((r) => r.countsTowardValidCoverage).reduce((s, r) => s + r.weight, 0);
  const measuredCount = applicable.filter((r) => r.countsTowardValidCoverage).length;
  return {
    weightedCoverage: historicalWeight / applicableWeight,
    validWeightedCoverage: validWeight / applicableWeight,
    measuredCount,
    applicableCount: applicable.length,
  };
}

function rawFromRows(rows: CriterionEvidenceRow[]): number | null {
  const measured = rows.filter((r) => r.countsTowardValidCoverage && r.value != null);
  if (!measured.length) return null;
  const wSum = measured.reduce((s, r) => s + r.weight, 0);
  if (wSum <= 0) return null;
  const raw = measured.reduce((s, r) => s + r.weight * (r.value ?? 0), 0) / wSum;
  return clamp100(raw * 100);
}

function needFitRows(cfg: ScoringConfig, f: CandidateFacts): CriterionEvidenceRow[] {
  return cfg.criteria
    .filter((c) => c.enabled && c.mode === "bonus" && NEED_FIT_CRITERION_KINDS.has(c.kind))
    .map((c) => classifyCriterionEvidence(c, f));
}

export function computeNeedFitFamilyV3(
  cfg: ScoringConfig,
  f: CandidateFacts,
  thresholds: ScoringV3ThresholdSnapshot,
  computedAt: string,
  freshness: EvidenceFreshnessInput,
): ScoreFamilyResult {
  const rows = needFitRows(cfg, f);
  const cov = coverageFromRows(rows);
  const rawScore = rawFromRows(rows);
  const confidence = computeFamilyConfidenceV3(
    rows.map((r) => ({ quality: r.quality, state: r.state, weight: r.weight, source: "profile" })),
    cov.validWeightedCoverage,
    freshness,
  );
  let status: ScoreFamilyStatus = "insufficient_evidence";
  let displayScore: number | null = null;
  const aiPending = rows.some((r) => r.kind === "ai" && r.weight > 0 && (r.state === "not_checked" || r.state === "failed"));
  if (rawScore != null && cov.applicableCount > 0) {
    if (cov.validWeightedCoverage >= thresholds.needFitMinWeightedCoverage && cov.measuredCount >= thresholds.needFitMinMeasuredCount) {
      status = !aiPending && cov.validWeightedCoverage >= 0.5 ? "ok" : "provisional";
      displayScore = aiPending ? null : rawScore;
    } else if (cov.measuredCount >= 1) {
      status = "provisional";
      displayScore = null;
    }
  }
  return {
    rawScore,
    displayScore,
    weightedCoverage: Math.round(cov.weightedCoverage * 1000) / 1000,
    validWeightedCoverage: Math.round(cov.validWeightedCoverage * 1000) / 1000,
    measuredCount: cov.measuredCount,
    applicableCount: cov.applicableCount,
    confidence: Math.round(confidence * 1000) / 1000,
    status,
    criteriaBreakdown: rows.map((r) => ({
      key: r.id,
      label: r.label,
      weight: r.weight,
      state: r.state,
      value: r.value,
      note: r.note,
      quality: r.quality,
    })),
    evidenceSources: ["scoring_profile", "web_snippet", "site_fetched", "ai_scoring", "crm_internal"].filter((s) => {
      if (s === "ai_scoring") return rows.some((r) => r.kind === "ai" && r.countsTowardValidCoverage);
      if (s === "site_fetched") return !!f.siteText;
      return true;
    }),
    computedAt,
    engineVersion: NEED_FIT_ENGINE_VERSION,
  };
}

type SeoPillarKey = "internal" | "technical" | "external" | "google";

function pillarState(
  key: SeoPillarKey,
  report: SeoAnalysisReport | null | undefined,
  seoFacts: SeoFacts | null | undefined,
): { state: EvidenceState; value: number | null; quality: EvidenceQuality; note: string } {
  const reportUsable = !!report && (report.status === "ok" || report.status === "partial");
  if (key === "external" && !reportUsable && seoFacts) {
    const v = scoreExternalCompositeFromSeoFacts(seoFacts);
    if (v != null) {
      return { state: "measured", value: v, quality: "documented", note: "از جست‌وجوی بک‌لینک/رپورتاژ" };
    }
  }
  if (!reportUsable) {
    return { state: "unavailable", value: null, quality: "unknown", note: "تحلیل تکمیلی موجود نیست" };
  }
  const rep = report!;
  if (key === "google") {
    const keywords = rep.google?.keywords ?? [];
    const unchecked = keywords.length === 0 || keywords.every((k) => k.outcome === "unchecked" || k.kind === "unavailable");
    if (unchecked) return { state: "not_checked", value: null, quality: "unknown", note: "جست‌وجوی گوگل انجام نشد" };
  }
  if (key === "external" && (!rep.external || !fieldUsable(rep.external.referringHosts)) && seoFacts == null) {
    return { state: "not_checked", value: null, quality: "unknown", note: "بک‌لینک بررسی نشده" };
  }
  const v =
    key === "internal"
      ? scoreInternal(rep)
      : key === "technical"
        ? scoreTechnical(rep)
        : key === "external"
          ? scoreExternalComposite(rep, seoFacts)
          : scoreGoogle(rep);
  if (v == null) return { state: "unavailable", value: null, quality: "unknown", note: "داده ناکافی" };
  return { state: "measured", value: v, quality: "documented", note: "" };
}

export function computeSeoHealthFamilyV3(
  report: SeoAnalysisReport | null | undefined,
  seoFacts: SeoFacts | null | undefined,
  weights: SeoDiscoveryScoreWeights,
  disabled: Set<string>,
  thresholds: ScoringV3ThresholdSnapshot,
  computedAt: string,
  freshness: EvidenceFreshnessInput,
): ScoreFamilyResult {
  const pillars: SeoPillarKey[] = ["internal", "technical", "external", "google"];
  const rows: FamilyCriterionBreakdown[] = [];
  let applicableWeight = 0;
  let historicalWeight = 0;
  let validWeight = 0;
  let measuredCount = 0;
  let rawSum = 0;
  let rawW = 0;
  for (const key of pillars) {
    if (disabled.has(key)) continue;
    const w = weights.seoHealth[key];
    if (w <= 0) continue;
    applicableWeight += w;
    const p = pillarState(key, report, seoFacts);
    if (p.state === "not_applicable") continue;
    historicalWeight += w;
    rows.push({
      key,
      label: key,
      weight: w,
      state: p.state,
      value: p.value,
      note: p.note,
      quality: p.quality,
    });
    const stale = report?.analyzedAt && p.state === "measured" ? isSeoEvidenceStale(report.analyzedAt, computedAt) : false;
    if (stale && p.state === "measured") {
      rows[rows.length - 1]!.state = "stale";
    }
    if (p.state === "measured" && p.value != null && !stale) {
      validWeight += w;
      measuredCount++;
      rawSum += w * p.value;
      rawW += w;
    }
  }
  const weightedCoverage = applicableWeight > 0 ? historicalWeight / applicableWeight : 0;
  const validWeightedCoverage = applicableWeight > 0 ? validWeight / applicableWeight : 0;
  const rawScore = rawW > 0 ? clamp100(rawSum / rawW) : null;
  const confidence = computeFamilyConfidenceV3(
    rows.map((r) => ({ quality: r.quality, state: r.state, weight: r.weight, source: "seo" })),
    validWeightedCoverage,
    freshness,
  );
  let status: ScoreFamilyStatus = "insufficient_evidence";
  let displayScore: number | null = null;
  if (measuredCount >= thresholds.seoMinPillarsForDisplay && rawScore != null) {
    status = measuredCount >= 4 ? "ok" : "provisional";
    displayScore = rawScore;
  } else if (measuredCount >= 1) {
    status = "provisional";
    displayScore = null;
  }
  return {
    rawScore,
    displayScore,
    weightedCoverage: Math.round(weightedCoverage * 1000) / 1000,
    validWeightedCoverage: Math.round(validWeightedCoverage * 1000) / 1000,
    measuredCount,
    applicableCount: rows.length,
    confidence: Math.round(confidence * 1000) / 1000,
    status,
    criteriaBreakdown: rows,
    evidenceSources: report?.status === "ok" ? ["seo_analysis", "seo_check"] : [],
    computedAt,
    engineVersion: SEO_HEALTH_ENGINE_VERSION,
  };
}

function commercialScore(report: SeoAnalysisReport | null | undefined, deals: number | null | undefined, partner: boolean | null | undefined): {
  value: number | null;
  state: EvidenceState;
  note: string;
} {
  if (report?.technologies?.value?.some((t) => /shop|store|woo|commerce|فروش/i.test(t.name))) {
    return { value: 70, state: "measured", note: "CMS فروشگاهی" };
  }
  if (deals != null && deals > 0) return { value: 65, state: "measured", note: "سابقه توافق" };
  if (partner) return { value: 60, state: "measured", note: "پارتنر" };
  const pages = report?.multiPage?.value?.pages ?? [];
  let product = false;
  let cart = false;
  let company = false;
  for (const p of pages) {
    const role = p.role;
    const url = p.url.toLowerCase();
    if (role === "product" || role === "category" || role === "service" || /\/(product|products|shop|item)\b|محصول/.test(url)) product = true;
    if (role === "commercial" || /cart|checkout|basket|سبد|قیمت/.test(url)) cart = true;
    if (role === "about" || role === "contact" || /about|contact|درباره|تماس/.test(url)) company = true;
  }
  if (product && (cart || company)) return { value: 62, state: "measured", note: "صفحه محصول و نشانه تجاری در سایت" };
  if (product || cart) return { value: 55, state: "measured", note: "صفحه محصول یا مسیر خرید در سایت" };
  return { value: null, state: "not_checked", note: "شواهد تجاری مستقل نیامد" };
}

// Only count explicit advertising evidence. Ordinary backlinks do not imply spend.
function salesSignals(report: SeoAnalysisReport | null | undefined, seo: SeoFacts | null | undefined, facts?: CandidateFacts) {
  const text = (facts?.siteText ?? "").slice(0, 12000);
  const shop = /افزودن به سبد|ثبت سفارش|خرید آنلاین|قیمت محصول|فروش عمده|درخواست پیش فاکتور|add to cart/i.test(text);
  const content = /وبلاگ|مقالات|مجله|blog/i.test(text);
  const hosts = new Set(seo?.samples?.filter(s => s.type === "reportage" && s.mediaType !== "directory").map(s => s.host.toLowerCase()));
  const count = seo?.samples?.length ? hosts.size : Math.max(hosts.size, seo?.reportageHosts ?? 0,
    fieldUsable(report?.external?.reportageHosts) ? report!.external.reportageHosts.value ?? 0 : 0);
  const refs = seo?.referringHosts;
  const reach = refs != null && refs >= 0 && refs >= count ? refs : null;
  return { shop, content, count, reach };
}

function purchaseContext(purchases: TribunePurchaseSnapshot): { value: number | null; state: EvidenceState; note: string } {
  if (purchases.integrationStatus === "stale" && purchases.status === "known") {
    const n = purchases.purchaseCount ?? 0;
    const val = n >= 3 ? 35 : n >= 1 ? 50 : 45;
    return { value: val, state: "stale", note: "سابقهٔ خرید CRM قدیمی است" };
  }
  if (purchases.integrationStatus === "authentication_failed" || purchases.integrationStatus === "service_unavailable"
    || purchases.integrationStatus === "integration_disabled" || purchases.integrationStatus === "not_configured"
    || purchases.integrationStatus === "ambiguous") {
    return { value: null, state: "unavailable", note: "CRM در دسترس نیست یا تطبیق نامشخص است" };
  }
  if (purchases.status === "unknown") return { value: null, state: "unavailable", note: "CRM/خرید بررسی نشد" };
  if (purchases.status === "none") return { value: 75, state: "measured", note: "بدون خرید تأییدشده از تریبون" };
  if ((purchases.purchaseCount ?? 0) >= 3) return { value: 35, state: "measured", note: "خرید مکرر" };
  if ((purchases.purchaseCount ?? 0) >= 1) return { value: 50, state: "measured", note: "خرید ثبت‌شده" };
  return { value: 45, state: "measured", note: "وضعیت خرید" };
}

export function computeSalesOpportunityFamilyV3(
  needFit: ScoreFamilyResult,
  report: SeoAnalysisReport | null | undefined,
  seoFacts: SeoFacts | null | undefined,
  purchases: TribunePurchaseSnapshot,
  deals: number | null | undefined,
  partner: boolean | null | undefined,
  weights: SeoDiscoveryScoreWeights,
  disabled: Set<string>,
  thresholds: ScoringV3ThresholdSnapshot,
  computedAt: string,
  freshness: EvidenceFreshnessInput,
  facts?: CandidateFacts,
): ScoreFamilyResult {
  const parts: { key: string; label: string; weight: number; value: number | null; state: EvidenceState; quality: EvidenceQuality; note: string }[] = [];
  const add = (key: string, label: string, w: number, value: number | null, state: EvidenceState, note: string, quality: EvidenceQuality = "documented") => {
    if (disabled.has(key) || w <= 0) return;
    parts.push({ key, label, weight: w, value, state, quality, note });
  };

  if (needFitUsableForSales(needFit)) {
    const tradeSignals = [
      partner && "همکاری ثبت‌شده",
      deals != null && deals > 0 && "سابقهٔ توافق",
      facts?.hasPhone && "شمارهٔ تماس",
    ].filter(Boolean);
    add(
      "needFit",
      "تناسب تأمین برای تهاتر",
      weights.salesOpportunity.needFit,
      clamp100(needFit.rawScore! + 3 * tradeSignals.length),
      "measured",
      ["تطابق نیاز", ...tradeSignals, "پذیرش تهاتر نیاز به تأیید دارد"].join(" · "),
      needFit.status === "provisional" ? "inferred" : "documented",
    );
  } else {
    add("needFit", "تناسب تأمین برای تهاتر", weights.salesOpportunity.needFit, null, "not_checked", "Need Fit ناکافی برای فروش");
  }
  const { shop, content, count, reach } = salesSignals(report, seoFacts, facts);
  const com = commercialScore(report, deals, partner);
  const capacity = shop ? Math.max(75, com.value ?? 0) : com.value;
  add("commercial", "ظرفیت تجاری", weights.salesOpportunity.commercial, capacity,
    shop ? "measured" : com.state, shop ? "نشانهٔ سفارش یا فروش در متن سایت" : com.note);
  add("advertising", "سابقهٔ تبلیغات", weights.salesOpportunity.advertising ?? 0.25,
    count ? Math.min(95, 55 + 10 * count) : null, count ? "measured" : "not_checked",
    count ? `شواهد رپورتاژ یا لینک تبلیغاتی در ${count} دامنه` : "سابقهٔ تبلیغات تأیید نشده");
  // Heuristic for outreach prioritization, never a probability of conversion.
  const missingMeta = report?.internal?.metaDescription?.kind === "documented" && !report.internal.metaDescription.value;
  const gap = capacity == null || (!content && reach == null && !missingMeta) ? null
    : (content ? 60 : 45) + (reach != null && reach < 3 ? 20 : 0) + (missingMeta ? 10 : 0);
  add("tribuneServiceGap", "نیاز احتمالی به خدمات", weights.salesOpportunity.tribuneServiceGap,
    gap, gap == null ? "not_checked" : "measured",
    [missingMeta && "توضیح متا یافت نشد", content && "بخش محتوایی سایت", reach != null && `${reach} دامنهٔ ارجاع در نمونهٔ بررسی‌شده`].filter(Boolean).join(" · ") || "شواهد کافی نیست", "inferred");
  const pur = purchaseContext(purchases);
  add("purchaseContext", "سابقهٔ خرید خدمات", weights.salesOpportunity.purchaseContext, pur.value, pur.state, pur.note);

  const applicable = parts.filter((p) => p.state !== "not_applicable" && !(p.key === "purchaseContext" && p.state === "unavailable"));
  const applicableWeight = applicable.reduce((s, p) => s + p.weight, 0);
  const validParts = applicable.filter((p) => p.state === "measured" && p.value != null);
  const validWeight = validParts.reduce((s, p) => s + p.weight, 0);
  const historicalWeight = applicable
    .filter((p) => p.state === "measured" || p.state === "provisional" || p.state === "stale")
    .reduce((s, p) => s + p.weight, 0);
  const weightedCoverage = applicableWeight > 0 ? historicalWeight / applicableWeight : 0;
  const validWeightedCoverage = applicableWeight > 0 ? validWeight / applicableWeight : 0;
  const independentCount = validParts.filter((p) => (INDEPENDENT_SALES_KEYS as readonly string[]).includes(p.key)).length;
  const rawScore = validWeight > 0 ? clamp100(validParts.reduce((s, p) => s + p.value! * p.weight, 0) / validWeight) : null;

  const hasNeed = validParts.some((p) => p.key === "needFit");
  const commercialIndependent = validParts.some((p) => p.key === "commercial" || p.key === "purchaseContext");
  const meetsCoverage = validWeightedCoverage >= thresholds.salesMinWeightedCoverage;
  const meetsCount = independentCount >= thresholds.salesMinMeasuredCriteria;
  const meetsCommercial = commercialIndependent;

  let status: ScoreFamilyStatus = "insufficient_evidence";
  let displayScore: number | null = null;
  if (meetsCoverage && meetsCount && meetsCommercial && hasNeed && rawScore != null) {
    status = "ok";
    displayScore = rawScore;
  } else if (validParts.length >= 1) {
    status = "insufficient_evidence";
    displayScore = null;
  }

  const confidence = computeFamilyConfidenceV3(
    parts.map((p) => ({ quality: p.quality, state: p.state, weight: p.weight, source: p.key })),
    validWeightedCoverage,
    freshness,
  );

  return {
    rawScore,
    displayScore,
    weightedCoverage: Math.round(weightedCoverage * 1000) / 1000,
    validWeightedCoverage: Math.round(validWeightedCoverage * 1000) / 1000,
    measuredCount: independentCount,
    applicableCount: applicable.length,
    confidence: Math.round(confidence * 1000) / 1000,
    status,
    criteriaBreakdown: parts.map((p) => ({
      key: p.key,
      label: p.label,
      weight: p.weight,
      state: p.state,
      value: p.value,
      note: p.note,
      quality: p.quality,
    })),
    evidenceSources: [
      ...(hasNeed ? ["need_fit_family"] : []),
      ...(report ? ["seo_analysis"] : []),
      ...(seoFacts ? ["backlink_evidence"] : []),
      ...(facts?.siteText ? ["site_fetched"] : []),
      ...(deals || partner || pur.state === "measured" ? ["crm_internal"] : []),
    ],
    computedAt,
    engineVersion: SALES_OPPORTUNITY_ENGINE_VERSION,
  };
}

export interface ComputeScoreFamiliesV3Input {
  cfg: ScoringConfig;
  facts: CandidateFacts;
  report?: SeoAnalysisReport | null;
  seoFacts?: SeoFacts | null;
  purchases: TribunePurchaseSnapshot;
  deals?: number | null;
  partner?: boolean | null;
  weights?: SeoDiscoveryScoreWeights;
  disabledSeoDiscovery?: string[];
  snapshot?: ScoringV3RunSnapshot;
  /** زمان مرجع محاسبه — برای TTL؛ پیش‌فرض همین لحظه */
  computedAt?: string;
}

export function computeScoreFamiliesV3(input: ComputeScoreFamiliesV3Input): ScoreFamiliesV3 {
  const computedAt = input.computedAt ?? new Date().toISOString();
  const weights = input.weights ?? DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS;
  const disabled = new Set(input.disabledSeoDiscovery ?? []);
  const thresholds = resolveEffectiveV3Thresholds(input.snapshot?.thresholds);
  const freshness = buildEvidenceFreshnessInput({
    runAt: computedAt,
    report: input.report,
    seoFacts: input.seoFacts,
    purchases: input.purchases,
  });
  const legacy = scoreCandidate(input.cfg, input.facts);
  const excluded = legacy.excluded;
  const excludedReason = legacy.excludedReason;

  if (input.cfg.requireProductMatch !== false && !excluded && !passesProductRelevanceGate(input.cfg, input.facts)) {
    // gate already applied in scoreCandidate
  }

  const needFit = computeNeedFitFamilyV3(input.cfg, input.facts, thresholds, computedAt, freshness);
  const seoHealth = computeSeoHealthFamilyV3(input.report, input.seoFacts ?? null, weights, disabled, thresholds, computedAt, freshness);
  const salesOpportunity = computeSalesOpportunityFamilyV3(
    needFit,
    input.report,
    input.seoFacts ?? null,
    input.purchases,
    input.deals,
    input.partner,
    weights,
    disabled,
    thresholds,
    computedAt,
    freshness,
    input.facts,
  );

  const snapshot =
    input.snapshot ??
    ({
      scoringEngineVersion: SCORING_ENGINE_VERSION,
      needFitEngineVersion: NEED_FIT_ENGINE_VERSION,
      seoHealthEngineVersion: SEO_HEALTH_ENGINE_VERSION,
      salesOpportunityEngineVersion: SALES_OPPORTUNITY_ENGINE_VERSION,
      thresholds: { ...thresholds },
      seoWeights: weights,
      disabledSeoDiscovery: [...disabled],
    } satisfies ScoringV3RunSnapshot);

  return {
    scoringEngineVersion: SCORING_ENGINE_VERSION,
    snapshot,
    needFit,
    seoHealth,
    salesOpportunity,
    excluded,
    excludedReason,
    legacyNeedMatchScore: legacy.score,
    legacyConfidence: legacy.confidence ?? 1,
  };
}

function mapFamilyToAvailability(s: ScoreFamilyStatus): import("./seo-discovery-scores").DiscoveryScoreAvailability {
  if (s === "ok") return "ok";
  if (s === "provisional") return "provisional";
  return "unknown";
}

/** v3 را روی خروجی فاز ۲ می‌نشاند — barter و breakdown قبلی حفظ می‌شود */
export function applyV3ToDiscoveryScores(
  legacy: import("./seo-discovery-scores").SeoDiscoveryScores,
  families: ScoreFamiliesV3,
): import("./seo-discovery-scores").SeoDiscoveryScores {
  return {
    ...legacy,
    scoreFamilies: families,
    seoHealthScore: families.seoHealth.displayScore,
    seoHealthRawScore: families.seoHealth.rawScore,
    seoHealthStatus: mapFamilyToAvailability(families.seoHealth.status === "legacy" ? "provisional" : families.seoHealth.status),
    salesOpportunityScore: families.salesOpportunity.displayScore,
    salesOpportunityRawScore: families.salesOpportunity.rawScore,
    salesOpportunityStatus: mapFamilyToAvailability(families.salesOpportunity.status),
    analysisCoverage: families.seoHealth.weightedCoverage,
    analysisConfidence: families.seoHealth.confidence,
  };
}