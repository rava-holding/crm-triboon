import type { SeoAnalysisReport, SeoField } from "./seo-analysis";
import type { SeoDiscoveryScoreWeights } from "./seo-discovery-score-config";
import { DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS } from "./seo-discovery-score-config";
import type { SeoFacts } from "./scoring";

export type BarterEligibilityStatus = "allowed" | "manager_review" | "disallowed" | "unknown";
export type DiscoveryScoreAvailability = "ok" | "provisional" | "unknown";

/** خرید محصول/خدمت از تریبون — نه توافق تهاتر داخلی CRM بارتری. */
export interface TribunePurchaseSnapshot {
  status: "known" | "unknown" | "none";
  purchaseCount: number | null;
  totalAmountRials: number | null;
  lastPurchaseAt: string | null;
  serviceTypes: string[];
  purchaseContinuity: "regular" | "occasional" | "one_time" | "unknown" | null;
  customerStatus: string | null;
  cooperationHistory: string | null;
  /** متادیتای یکپارچه‌سازی — برای امتیازدهی و نمایش؛ nullable. */
  integrationStatus?: import("./crm-integration").CrmIntegrationStatus | null;
  fetchedAt?: string | null;
  source?: string | null;
  trust?: import("./crm-integration").CrmEvidenceTrust | null;
}

export interface BarterEligibilityRule {
  id: string;
  label: string;
  status: Exclude<BarterEligibilityStatus, "unknown">;
  /** شرط‌های ساده (قابل توسعه): حداقل/حداکثر خرید، نیازمند مدیر */
  minPurchaseCount?: number;
  maxPurchaseCount?: number;
  minTotalRials?: number;
  maxTotalRials?: number;
}

export interface SeoDiscoveryScoreBreakdown {
  seoHealth: { internal: number | null; technical: number | null; external: number | null; google: number | null; weighted: number | null; weightsUsed: Record<string, number> };
  salesOpportunity: {
    needFit: number | null;
    commercial: number | null;
    tribuneServiceGap: number | null;
    purchaseContext: number | null;
    weighted: number | null;
    weightsUsed: Record<string, number>;
    fallbackUsed?: boolean;
    fallbackNote?: string;
  };
  coverageNotes: string[];
}

export interface SeoDiscoveryScores {
  seoHealthScore: number | null;
  seoHealthStatus: DiscoveryScoreAvailability;
  salesOpportunityScore: number | null;
  salesOpportunityStatus: DiscoveryScoreAvailability;
  /** موتور v3 — وقتی پرچم scoringEngineV3 روشن باشد */
  scoreFamilies?: import("./scoring-engine-v3").ScoreFamiliesV3;
  salesOpportunityRawScore?: number | null;
  seoHealthRawScore?: number | null;
  analysisCoverage: number;
  analysisConfidence: number;
  barterEligibility: BarterEligibilityStatus;
  barterReason: string;
  breakdown: SeoDiscoveryScoreBreakdown;
  tribunePurchases: TribunePurchaseSnapshot;
  /** وزن‌های لحظهٔ محاسبه؛ توضیح امتیاز فقط از snapshot (و weightsUsed ذخیره‌شده) استفاده می‌کند. */
  weightsSnapshot?: SeoDiscoveryScoreWeights;
}

export const BARTER_ELIGIBILITY_LABEL: Record<BarterEligibilityStatus, string> = {
  allowed: "مجاز به اقدام",
  manager_review: "نیازمند بررسی مدیر",
  disallowed: "غیرمجاز",
  unknown: "نامشخص",
};

const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

const fieldUsable = <T>(f: SeoField<T> | undefined): f is SeoField<T> & { kind: "documented" | "inferred" } =>
  !!f && (f.kind === "documented" || f.kind === "inferred");

function weightedAvg(parts: { key: string; weight: number; value: number | null }[]): { score: number | null; weightsUsed: Record<string, number> } {
  const usable = parts.filter((p) => p.value != null);
  if (!usable.length) return { score: null, weightsUsed: {} };
  const wSum = usable.reduce((s, p) => s + p.weight, 0);
  const score = usable.reduce((s, p) => s + (p.value! * p.weight) / wSum, 0);
  const weightsUsed = Object.fromEntries(usable.map((p) => [p.key, p.weight / wSum]));
  return { score: clamp100(score), weightsUsed };
}

export function scoreInternal(report: SeoAnalysisReport): number | null {
  if (!report.internal) return null;
  const t = report.internal.title;
  const d = report.internal.metaDescription;
  const h = report.internal.headings?.value;
  if (!fieldUsable(t) && !fieldUsable(d) && !h) return null;
  let pts = 0;
  let max = 0;
  if (fieldUsable(t)) {
    max += 35;
    pts += t.value && t.value.length >= 10 ? 35 : 15;
  }
  if (fieldUsable(d)) {
    max += 25;
    pts += d.value && d.value.length >= 40 ? 25 : d.value ? 12 : 0;
  }
  if (h) {
    max += 40;
    if (!h.missingH1 && !h.multipleH1) pts += 25;
    if ((h.h1?.length ?? 0) > 0) pts += 15;
  }
  let score = max ? clamp100((pts / max) * 100) : null;
  const mp = report.multiPage?.value;
  if (score != null && mp?.duplicateTitles?.length) {
    score = clamp100(score - Math.min(12, mp.duplicateTitles.length * 4));
  }
  return score;
}

export function scoreTechnical(report: SeoAnalysisReport): number | null {
  const tech = report.technical;
  if (!tech) return null;
  const bits: { w: number; ok: boolean | null }[] = [
    { w: 20, ok: fieldUsable(tech.httpStatus) ? tech.httpStatus.value != null && tech.httpStatus.value >= 200 && tech.httpStatus.value < 400 : null },
    { w: 15, ok: fieldUsable(tech.mobileViewport) ? tech.mobileViewport.value === true : null },
    { w: 15, ok: fieldUsable(tech.canonical) ? !!tech.canonical.value : null },
    { w: 15, ok: fieldUsable(tech.robotsTxt) ? tech.robotsTxt.value != null : null },
    { w: 15, ok: fieldUsable(tech.sitemap) ? tech.sitemap.value?.reachable === true : null },
    { w: 20, ok: fieldUsable(tech.schemaTypes) ? (tech.schemaTypes.value?.length ?? 0) > 0 : null },
  ].filter((b) => b.ok !== null);
  if (!bits.length) return null;
  const wSum = bits.reduce((s, b) => s + b.w, 0);
  const pts = bits.reduce((s, b) => s + (b.ok ? b.w : 0), 0);
  return clamp100((pts / wSum) * 100);
}

/** بک‌لینک/رپورتاژ فقط از نتیجهٔ جست‌وجوی بک‌لینک — بدون گزارش on-page */
export function scoreExternalFromSeoFacts(seoFacts: SeoFacts | null | undefined): number | null {
  if (!seoFacts) return null;
  const ref = seoFacts.referringHosts ?? null;
  const rep = seoFacts.reportageHosts ?? null;
  if (ref == null && rep == null) return null;
  const refScore = ref == null ? null : ref === 0 ? 50 : clamp100(40 + Math.min(ref, 8) * 7);
  const repScore = rep == null ? null : rep === 0 ? 45 : clamp100(35 + Math.min(rep, 5) * 12);
  const parts = [
    { weight: 0.55, value: refScore },
    { weight: 0.45, value: repScore },
  ];
  const { score } = weightedAvg(parts.map((p, i) => ({ key: i === 0 ? "referring" : "reportage", weight: p.weight, value: p.value })));
  return score;
}

export function scoreLinkEvidence(report: SeoAnalysisReport, seoFacts?: SeoFacts | null): number | null {
  const ext = report.external;
  if (!ext) return null;
  const hosts = ext.referringHosts;
  if (!fieldUsable(hosts) && seoFacts == null) return null;
  const ref = fieldUsable(hosts) ? hosts.value : seoFacts?.referringHosts ?? null;
  const rep = fieldUsable(ext.reportageHosts) ? ext.reportageHosts.value : seoFacts?.reportageHosts ?? null;
  if (ref == null && rep == null) return null;
  const refScore = ref == null ? null : ref === 0 ? 50 : clamp100(40 + Math.min(ref, 8) * 7);
  const repScore = rep == null ? null : rep === 0 ? 45 : clamp100(35 + Math.min(rep, 5) * 12);
  const parts = [
    { weight: 0.55, value: refScore },
    { weight: 0.45, value: repScore },
  ];
  const { score } = weightedAvg(parts.map((p, i) => ({ key: i === 0 ? "referring" : "reportage", weight: p.weight, value: p.value })));
  return score;
}

/** @deprecated alias */
export const scoreExternal = scoreLinkEvidence;

export function scoreExternalComposite(report: SeoAnalysisReport, seoFacts?: SeoFacts | null): number | null {
  const link = scoreLinkEvidence(report, seoFacts);
  const opr = seoFacts?.opr != null ? clamp100((seoFacts.opr / 10) * 100) : null;
  const dr = seoFacts?.ahrefsDr != null ? clamp100(seoFacts.ahrefsDr) : null;
  const ops = seoFacts?.opsProfileScore != null ? clamp100(seoFacts.opsProfileScore) : null;
  const { score } = weightedAvg([
    { key: "link_evidence", weight: 0.4, value: link },
    { key: "opr", weight: 0.2, value: opr },
    { key: "ahrefs_dr", weight: 0.2, value: dr },
    { key: "ops_profile", weight: 0.2, value: ops },
  ]);
  return score;
}

export function scoreGoogle(report: SeoAnalysisReport): number | null {
  if (!report.google?.keywords?.length) return null;
  const rows = report.google.keywords.filter((k) => k.kind === "documented" || k.outcome === "ranked" || k.outcome === "not_in_serp");
  if (!rows.length) return null;
  const per = rows.map((k) => {
    if (k.outcome === "ranked" && k.observedPosition != null) return clamp100(100 - (k.observedPosition - 1) * 9);
    if (k.outcome === "not_in_serp") return 25;
    return null;
  }).filter((v): v is number => v != null);
  if (!per.length) return null;
  return clamp100(per.reduce((a, b) => a + b, 0) / per.length);
}

function pillarCoverage(report: SeoAnalysisReport | null | undefined, seoFacts?: SeoFacts | null): { coverage: number; confidence: number; notes: string[] } {
  if (!report || report.status === "error") return { coverage: 0, confidence: 0, notes: ["تحلیل تکمیلی سئو موجود نیست یا ناموفق بود"] };
  const pillars = [
    report.internal ? scoreInternal(report) != null : false,
    report.technical ? scoreTechnical(report) != null : false,
    report.external ? scoreExternal(report, seoFacts) != null : false,
    report.google ? scoreGoogle(report) != null : false,
  ];
  const coverage = pillars.filter(Boolean).length / 4;
  const documented = [
    report.internal?.title?.kind === "documented",
    report.technical?.httpStatus?.kind === "documented",
    report.external?.referringHosts?.kind === "documented",
    report.google?.keywords?.some((k) => k.kind === "documented") ?? false,
  ].filter(Boolean).length;
  const confidence = documented / 4;
  const notes: string[] = [];
  if (coverage < 0.5) notes.push("پوشش تحلیل کمتر از نیمی از ابعاد سئو است؛ امتیازها موقت یا نامشخص اعلام می‌شوند");
  if (report.external && fieldUsable(report.external.referringHosts) && report.external.referringHosts.value === 0) {
    notes.push("صفر بک‌لینک در بررسی انجام‌شده؛ معادل نبود بک‌لینک در کل وب نیست");
  }
  return { coverage, confidence, notes };
}

export function parseBarterEligibilityRules(raw: unknown): BarterEligibilityRule[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const j = JSON.parse(raw) as unknown;
    if (!Array.isArray(j)) return [];
    return j.filter((x): x is BarterEligibilityRule => !!x && typeof x === "object" && typeof (x as BarterEligibilityRule).id === "string");
  } catch {
    return [];
  }
}

export function evaluateBarterEligibility(input: {
  rules: BarterEligibilityRule[];
  purchases: TribunePurchaseSnapshot;
  doNotContact?: boolean;
}): { status: BarterEligibilityStatus; reason: string } {
  if (input.doNotContact) return { status: "disallowed", reason: "تماس نگیرید برای این تأمین‌کننده فعال است" };
  if (!input.rules.length) return { status: "unknown", reason: "قوانین مالی و آستانهٔ خرید تهاتر هنوز پیکربندی نشده است" };
  const p = input.purchases;
  for (const rule of input.rules) {
    if (p.status === "unknown") continue;
    if (rule.minPurchaseCount != null && (p.purchaseCount ?? 0) < rule.minPurchaseCount) continue;
    if (rule.maxPurchaseCount != null && (p.purchaseCount ?? 0) > rule.maxPurchaseCount) continue;
    if (rule.minTotalRials != null && (p.totalAmountRials ?? 0) < rule.minTotalRials) continue;
    if (rule.maxTotalRials != null && (p.totalAmountRials ?? 0) > rule.maxTotalRials) continue;
    return { status: rule.status, reason: rule.label };
  }
  return { status: "unknown", reason: "هیچ قاعدهٔ پیکربندی‌شده با دادهٔ خرید فعلی تطابق نداشت" };
}

export interface ComputeSeoDiscoveryScoresInput {
  report: SeoAnalysisReport | null | undefined;
  seoFacts?: SeoFacts | null;
  textMatch?: number | null;
  deals?: number | null;
  partner?: boolean | null;
  purchases: TribunePurchaseSnapshot;
  barterRules: BarterEligibilityRule[];
  doNotContact?: boolean;
  weights?: SeoDiscoveryScoreWeights;
  disabledSeoDiscovery?: string[];
}

const COVERAGE_MIN_OK = 0.5;

/** امتیازهای مستقل فاز ۲؛ موتور امتیاز تطابق نیاز را تغییر نمی‌دهد. */
export function computeSeoDiscoveryScores(input: ComputeSeoDiscoveryScoresInput): SeoDiscoveryScores {
  const { report, seoFacts, purchases, barterRules } = input;
  const disabled = new Set(input.disabledSeoDiscovery ?? []);
  const rawW = input.weights ?? DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS;
  const z = (key: string, v: number) => (disabled.has(key) ? 0 : v);
  const w: SeoDiscoveryScoreWeights = {
    seoHealth: {
      internal: z("internal", rawW.seoHealth.internal),
      technical: z("technical", rawW.seoHealth.technical),
      external: z("external", rawW.seoHealth.external),
      google: z("google", rawW.seoHealth.google),
    },
    salesOpportunity: {
      needFit: z("needFit", rawW.salesOpportunity.needFit),
      commercial: z("commercial", rawW.salesOpportunity.commercial),
      tribuneServiceGap: z("tribuneServiceGap", rawW.salesOpportunity.tribuneServiceGap),
      purchaseContext: z("purchaseContext", rawW.salesOpportunity.purchaseContext),
    },
  };
  const { coverage, confidence, notes } = pillarCoverage(report, seoFacts);

  const internal = report ? scoreInternal(report) : null;
  const technical = report ? scoreTechnical(report) : null;
  const external = report
    ? (seoFacts && (seoFacts.ahrefsDr != null || seoFacts.opsProfileScore != null)
      ? scoreExternalComposite(report, seoFacts)
      : scoreLinkEvidence(report, seoFacts))
    : null;
  const google = report ? scoreGoogle(report) : null;

  const healthParts = weightedAvg([
    { key: "internal", weight: w.seoHealth.internal, value: internal },
    { key: "technical", weight: w.seoHealth.technical, value: technical },
    { key: "external", weight: w.seoHealth.external, value: external },
    { key: "google", weight: w.seoHealth.google, value: google },
  ]);

  let seoHealthStatus: DiscoveryScoreAvailability = "unknown";
  let seoHealthScore: number | null = null;
  if (coverage >= COVERAGE_MIN_OK && healthParts.score != null) {
    seoHealthStatus = confidence >= 0.35 ? "ok" : "provisional";
    seoHealthScore = healthParts.score;
  } else if (coverage > 0 && healthParts.score != null) {
    seoHealthStatus = "provisional";
    seoHealthScore = healthParts.score;
  }

  const needFit = input.textMatch != null ? clamp100(input.textMatch * 100) : null;
  const commercial = (() => {
    let pts: number | null = null;
    if (report?.technologies?.value?.some((t) => t.category === "cms" || /shop|store|woo|commerce|فروش/i.test(t.name))) pts = 70;
    else if (input.deals != null && input.deals > 0) pts = 65;
    else if (input.partner) pts = 60;
    return pts;
  })();

  const tribuneServiceGap = (() => {
    if (commercial == null || commercial < 40) return null;
    const rep = fieldUsable(report?.external?.reportageHosts) ? report!.external.reportageHosts.value : seoFacts?.reportageHosts;
    const hasDocRep = rep != null;
    if (!hasDocRep) return null;
    if (rep === 0) return 55;
    if (rep != null && rep <= 1) return 40;
    return 20;
  })();

  const purchaseContext = (() => {
    if (purchases.status === "unknown") return null;
    if (purchases.status === "none") return 75;
    if ((purchases.purchaseCount ?? 0) >= 3) return 35;
    if ((purchases.purchaseCount ?? 0) >= 1) return 50;
    return 45;
  })();

  const salesParts = weightedAvg([
    { key: "needFit", weight: w.salesOpportunity.needFit, value: needFit },
    { key: "commercial", weight: w.salesOpportunity.commercial, value: commercial },
    { key: "tribuneServiceGap", weight: w.salesOpportunity.tribuneServiceGap, value: tribuneServiceGap },
    { key: "purchaseContext", weight: w.salesOpportunity.purchaseContext, value: purchaseContext },
  ]);

  let salesStatus: DiscoveryScoreAvailability = "unknown";
  let salesScore: number | null = null;
  let fallbackUsed = false;
  let fallbackNote: string | undefined;
  if (salesParts.score != null && (needFit != null || commercial != null)) {
    salesStatus = purchases.status === "unknown" && tribuneServiceGap == null ? "provisional" : "ok";
    salesScore = salesParts.score;
  } else if (needFit != null) {
    salesStatus = "unknown";
    salesScore = null;
    fallbackNote = "فرصت فروش بدون شواهد تجاری یا شکاف خدمات محاسبه نمی‌شود.";
  }

  const barter = evaluateBarterEligibility({ rules: barterRules, purchases, doNotContact: input.doNotContact });

  return {
    seoHealthScore,
    seoHealthStatus,
    salesOpportunityScore: salesScore,
    salesOpportunityStatus: salesStatus,
    analysisCoverage: Math.round(coverage * 100) / 100,
    analysisConfidence: Math.round(confidence * 100) / 100,
    barterEligibility: barter.status,
    barterReason: barter.reason,
    tribunePurchases: purchases,
    weightsSnapshot: w,
    breakdown: {
      seoHealth: { internal, technical, external, google, weighted: healthParts.score, weightsUsed: healthParts.weightsUsed },
      salesOpportunity: {
        needFit,
        commercial,
        tribuneServiceGap,
        purchaseContext,
        weighted: salesParts.score,
        weightsUsed: salesParts.weightsUsed,
        ...(fallbackUsed ? { fallbackUsed, fallbackNote } : {}),
      },
      coverageNotes: notes,
    },
  };
}

export type DiscoverySortablePhase2 = {
  score: number;
  discoveryScores?: SeoDiscoveryScores | null;
} & import("./discovery-display").DiscoverySortable;

/** امتیاز مؤثر فرصت فروش. نبود شواهد یعنی null، نه صفر و نه کسر تطابق نیاز. */
export function effectiveSalesOpportunityScore(ds: SeoDiscoveryScores | null | undefined): number | null {
  if (!ds) return null;
  const fam = ds.scoreFamilies?.salesOpportunity;
  if (fam && fam.status !== "legacy") {
    if (fam.status === "insufficient_evidence" || fam.displayScore == null) return null;
    return fam.displayScore;
  }
  if (ds.salesOpportunityScore != null) return ds.salesOpportunityScore;
  const weighted = ds.breakdown?.salesOpportunity?.weighted;
  if (weighted != null) return weighted;
  return null;
}

function salesOpportunitySortValue(ds: DiscoverySortablePhase2["discoveryScores"]): number | null {
  return effectiveSalesOpportunityScore(ds);
}

export function compareDiscoveryBySalesOpportunity(a: DiscoverySortablePhase2, b: DiscoverySortablePhase2): number {
  const sa = salesOpportunitySortValue(a.discoveryScores);
  const sb = salesOpportunitySortValue(b.discoveryScores);
  if (sa == null && sb == null) return 0;
  if (sa == null) return 1;
  if (sb == null) return -1;
  if (sa !== sb) return sb - sa;
  return 0;
}
/** Only completed manual checks count. Discovery evidence alone cannot unlock an SEO grade. */
export function manualSeoGrades(report: SeoAnalysisReport | null | undefined, facts: SeoFacts | null | undefined,
  sections: Partial<Record<string, { status: string } | undefined>> = {}) {
  const done = (...ids: string[]) => ids.every(id => sections[id]?.status === "done");
  const grade = (n: number | null) => n != null && Number.isFinite(n) ? Math.min(100, Math.max(1, Math.round(n))) : null;
  const on_page = done("on_page_seo") && report?.internal ? grade(scoreInternal(report)) : null;
  const technical = done("technical_seo", "broken_links") && report?.technical ? grade(scoreTechnical(report)) : null;
  const off_page = done("backlink_evidence", "open_page_score")
    ? grade(report?.external ? scoreExternalComposite(report, facts) : scoreExternalFromSeoFacts(facts)) : null;
  const total = off_page && on_page && technical ? grade(0.4 * off_page + 0.3 * on_page + 0.3 * technical) : null;
  return { on_page, off_page, technical, total };
}
