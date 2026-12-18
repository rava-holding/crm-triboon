import type { SeoAnalysisInternal, SeoAnalysisReport, SeoField } from "./seo-analysis";
import type { SeoDiscoveryScoreWeights } from "./seo-discovery-score-config";
import { DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS } from "./seo-discovery-score-config";
import { faNum } from "./format";
import type { CandidateEnrichmentState } from "./candidate-enrichment";
import { offpageCoverageIsMateriallyIncomplete, offpageScanEffectiveStatus } from "./offpage-outcome";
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

function normPageUrl(u: string): string {
  try {
    const x = new URL(u);
    return `${x.origin}${x.pathname.replace(/\/+$/, "") || "/"}`;
  } catch {
    return u;
  }
}

/** امتیاز On-page یک صفحه از عنوان، متا و تیترها */
export function scoreInternalPage(internal: SeoAnalysisInternal): number | null {
  const t = internal.title;
  const d = internal.metaDescription;
  const h = internal.headings?.value;
  if (!fieldUsable(t) && !fieldUsable(d) && !h) return null;
  let pts = 0;
  let max = 0;
  if (fieldUsable(t)) {
    max += 35;
    pts += t.value && t.value.length >= 10 ? 35 : t.value ? 15 : 0;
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
  return max ? clamp100((pts / max) * 100) : null;
}

export function scoreInternal(report: SeoAnalysisReport): number | null {
  if (!report.internal) return null;
  const homeScore = scoreInternalPage(report.internal);
  if (homeScore == null) return null;

  const mp = report.multiPage?.value;
  let score = homeScore;
  const accessible = mp?.pages?.filter((p) => !p.inaccessible) ?? [];
  if (accessible.length > 0) {
    const byUrl = new Map<string, number>();
    for (const p of accessible) {
      const isHome = p.role === "home";
      const ps = isHome ? homeScore : scoreInternalPage(p.internal);
      if (ps != null) byUrl.set(normPageUrl(p.url), ps);
    }
    const vals = [...byUrl.values()];
    if (vals.length > 1) {
      score = clamp100(vals.reduce((s, v) => s + v, 0) / vals.length);
    }
  }

  if (mp?.duplicateTitles?.length) {
    score = clamp100(score - Math.min(12, mp.duplicateTitles.length * 4));
  }
  return score;
}

function technicalChecks(report: SeoAnalysisReport): { label: string; why: string; w: number; ok: boolean }[] {
  const tech = report.technical;
  if (!tech) return [];
  const bits: { label: string; why: string; w: number; ok: boolean | null }[] = [
    {
      label: "کد HTTP",
      w: 20,
      ok: fieldUsable(tech.httpStatus) ? tech.httpStatus.value != null && tech.httpStatus.value >= 200 && tech.httpStatus.value < 400 : null,
      why: !fieldUsable(tech.httpStatus) || tech.httpStatus.value == null
        ? "کد HTTP ثبت نشده"
        : tech.httpStatus.value >= 200 && tech.httpStatus.value < 400
          ? `کد ${faNum(tech.httpStatus.value)} است و صفحه در دسترس است`
          : `کد ${faNum(tech.httpStatus.value)} است و صفحه سالم برنگشته`,
    },
    {
      label: "نمایش موبایل",
      w: 15,
      ok: fieldUsable(tech.mobileViewport) ? tech.mobileViewport.value === true : null,
      why: tech.mobileViewport?.value === true ? "تگ viewport هست" : "تگ viewport نیست",
    },
    {
      label: "آدرس کانونیکال",
      w: 15,
      ok: fieldUsable(tech.canonical) ? !!tech.canonical.value : null,
      why: tech.canonical?.value ? "آدرس کانونیکال ثبت شده" : "آدرس کانونیکال نیست",
    },
    {
      label: "robots.txt",
      w: 15,
      ok: fieldUsable(tech.robotsTxt) ? tech.robotsTxt.value != null : null,
      why: tech.robotsTxt?.value?.disallowRoot ? "robots کل سایت را برای ربات‌ها بسته" : tech.robotsTxt?.value ? "robots خوانده شد و بستن کل ریشه دیده نشد" : "robots خوانده نشد",
    },
    {
      label: "نقشهٔ سایت",
      w: 15,
      ok: fieldUsable(tech.sitemap) ? tech.sitemap.value?.reachable === true : null,
      why: tech.sitemap?.value?.reachable === true ? "نقشهٔ سایت در دسترس است" : "نقشهٔ سایت در دسترس نیست",
    },
    {
      label: "دادهٔ ساختاریافته",
      w: 20,
      ok: fieldUsable(tech.schemaTypes) ? (tech.schemaTypes.value?.length ?? 0) > 0 : null,
      why: (tech.schemaTypes?.value?.length ?? 0) > 0
        ? `Schema دیده شد: ${tech.schemaTypes!.value!.slice(0, 3).join("، ")}`
        : "در HTML نوع Schema دیده نشد",
    },
  ];
  return bits.filter((b): b is { label: string; why: string; w: number; ok: boolean } => b.ok !== null);
}

export function scoreTechnical(report: SeoAnalysisReport): number | null {
  const bits = technicalChecks(report);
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
  const refScore = ref == null ? null : clamp100(50 + Math.min(ref, 8) * 46 / 8);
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
  const refScore = ref == null ? null : clamp100(50 + Math.min(ref, 8) * 46 / 8);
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

function externalAuthorityParts(seoFacts?: SeoFacts | null) {
  const metric = (v: number | null | undefined, max: number, state?: string) =>
    v != null && Number.isFinite(v) && v >= 0 && v <= max && (!state || state === "completed")
      ? clamp100(v * 100 / max) : null;
  const runs = seoFacts?.offpageProviders;
  const opr = metric(seoFacts?.opr, 10, runs?.open_pagerank?.state);
  const dr = metric(seoFacts?.ahrefsDr, 100, runs?.ahrefs_dr?.state);
  const ops = metric(seoFacts?.opsProfileScore, 100, runs?.openpagescore?.state);
  return { opr, dr, ops };
}

// Only graded scans carry provider or coverage metadata. Older manual link reports
// retain their separate link-only grade when this metadata is absent.
export function externalScoreCoverage(f?: SeoFacts | null) {
  const count = Object.values(externalAuthorityParts(f)).filter(n => n != null).length;
  const tracked = !!(f?.offpageProviders || f?.coverage || f?.authorityPending);
  const search = f?.offpageProviders?.serper_search;
  const readable = !!(f?.coverage?.pages || f?.samples?.length || f?.referringHosts);
  const links = readable && !offpageCoverageIsMateriallyIncomplete(f?.coverage)
    && (!search || search.state === "completed" || search.state === "partial");
  const usable = !f?.authorityPending && links && count > 0;
  const confidence = !usable ? "insufficient" : count >= 2 && !f?.coverage?.partial &&
    search?.state === "completed" ? "high" : "limited";
  return { tracked, count, links, usable, confidence };
}

export function scoreExternalComposite(report: SeoAnalysisReport, seoFacts?: SeoFacts | null): number | null {
  const coverage = externalScoreCoverage(seoFacts);
  if (coverage.tracked && !coverage.usable) return null;
  const link = scoreLinkEvidence(report, seoFacts) ?? scoreExternalFromSeoFacts(seoFacts);
  const { opr, dr, ops } = externalAuthorityParts(seoFacts);
  const { score } = weightedAvg([
    { key: "link_evidence", weight: 0.4, value: link },
    { key: "opr", weight: 0.2, value: opr },
    { key: "ahrefs_dr", weight: 0.2, value: dr },
    { key: "ops_profile", weight: 0.2, value: ops },
  ]);
  return score;
}

/** امتیاز خارجی فقط از SeoFacts (بدون گزارش تحلیل تکمیلی) */
export function scoreExternalCompositeFromSeoFacts(seoFacts?: SeoFacts | null): number | null {
  const coverage = externalScoreCoverage(seoFacts);
  if (coverage.tracked && !coverage.usable) return null;
  const link = scoreExternalFromSeoFacts(seoFacts);
  const { opr, dr, ops } = externalAuthorityParts(seoFacts);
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
  const external = report ? scoreExternalComposite(report, seoFacts)
    : seoFacts && externalScoreCoverage(seoFacts).tracked ? scoreExternalCompositeFromSeoFacts(seoFacts) : null;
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
/** شمارش بک‌لینک/رپورتاژ ثبت شده (حتی صفر) پس از اجرای offpage. */
export function hasExternalSeoReport(facts?: SeoFacts | null): boolean {
  return facts?.referringHosts != null && facts.reportageHosts != null;
}

/** نمونهٔ لینک یا دامنهٔ لینک‌دهنده/رپورتاژ مثبت — بدون آن «گزارش کامل» در UI نشان داده نمی‌شود. */
export function hasOffpageLinkEvidence(facts?: SeoFacts | null): boolean {
  if (!facts) return false;
  if ((facts.samples?.length ?? 0) > 0) return true;
  return (facts.referringHosts ?? 0) > 0 || (facts.reportageHosts ?? 0) > 0;
}

export function hasOffpageReviewCompleted(
  facts?: SeoFacts | null,
  seoSections?: CandidateEnrichmentState["sections"],
): boolean {
  const st = offpageScanEffectiveStatus(facts, seoSections) ?? facts?.scan?.status;
  if (st === "done" || st === "partial") return true;
  return hasExternalSeoReport(facts);
}

/** کشف offpage تمام شده و نیاز به تلاش مجدد کاربر ندارد (حتی با صفر لینک). */
export function offpageExternalSeoSettled(
  facts?: SeoFacts | null,
  seoSections?: CandidateEnrichmentState["sections"],
): boolean {
  if (!hasOffpageReviewCompleted(facts, seoSections)) return false;
  return !facts?.scan || offpageScanEffectiveStatus(facts, seoSections) === "done";
}

export function manualSeoGrades(report: SeoAnalysisReport | null | undefined, facts: SeoFacts | null | undefined,
  sections: Partial<Record<string, { status: string } | undefined>> = {}) {
  const done = (...ids: string[]) => ids.every(id => sections[id]?.status === "done");
  const grade = (n: number | null) => n != null && Number.isFinite(n) ? Math.min(100, Math.max(1, Math.round(n))) : null;
  const on_page = done("on_page_seo") && report?.internal ? grade(scoreInternal(report)) : null;
  const technical = done("technical_seo", "broken_links") && report?.technical ? grade(scoreTechnical(report)) : null;
  const offScoreRaw = report?.external
    ? scoreExternalComposite(report, facts)
    : scoreExternalCompositeFromSeoFacts(facts);
  const off_page = (!facts?.scan || offpageScanEffectiveStatus(facts) === "done") &&
    (hasExternalSeoReport(facts) || done("backlink_evidence", "open_page_score"))
    ? grade(offScoreRaw)
    : null;
  const total = off_page && on_page && technical ? grade(0.4 * off_page + 0.3 * on_page + 0.3 * technical) : null;
  return { on_page, off_page, technical, total };
}

/** توضیح همان امتیازی که manualSeoGrades نشان می‌دهد؛ از ورودی‌های همان فرمول. */
export function explainManualSeoGrade(
  part: "on_page" | "off_page" | "technical",
  report: SeoAnalysisReport | null | undefined,
  facts: SeoFacts | null | undefined,
): string {
  if (part === "on_page") return explainOnPageGrade(report);
  if (part === "technical") return explainTechnicalGrade(report);
  return explainOffPageGrade(report, facts);
}

export function explainManualSeoTotal(
  report: SeoAnalysisReport | null | undefined,
  facts: SeoFacts | null | undefined,
  sections: Partial<Record<string, { status: string } | undefined>> = {},
): string {
  const g = manualSeoGrades(report, facts, sections);
  if (g.total == null || g.on_page == null || g.off_page == null || g.technical == null) {
    return "امتیاز کلی سئو فقط وقتی هر سه بخش تمام شده باشد حساب می‌شود: خارجی ۴۰٪، داخلی ۳۰٪ و تکنیکال ۳۰٪.";
  }
  return `امتیاز کلی از سه بخش تمام‌شده است: خارجی ${faNum(g.off_page)} با وزن ۴۰٪، داخلی ${faNum(g.on_page)} با وزن ۳۰٪ و تکنیکال ${faNum(g.technical)} با وزن ۳۰٪. حاصل ${faNum(g.total)} از ۱۰۰ است.`;
}

function explainOnPageGrade(report: SeoAnalysisReport | null | undefined): string {
  const score = report ? scoreInternal(report) : null;
  if (score == null || !report?.internal) return "امتیاز سئوی داخلی وقتی عنوان، توضیح متا یا تیتر صفحه ثبت شده باشد حساب می‌شود.";
  const lines: string[] = [];
  const t = report.internal.title;
  const d = report.internal.metaDescription;
  const h = report.internal.headings?.value;
  if (fieldUsable(t)) {
    const len = t.value?.length ?? 0;
    lines.push(len >= 10
      ? `عنوان ${faNum(len)} نویسه است و سقف ۳۵ امتیاز این بخش را گرفته.`
      : t.value ? `عنوان فقط ${faNum(len)} نویسه است؛ به‌جای ۳۵، ۱۵ امتیاز گرفته.` : "عنوان خالی است و از ۳۵ امتیاز این بخش چیزی نگرفته.");
  }
  if (fieldUsable(d)) {
    const len = d.value?.length ?? 0;
    lines.push(!d.value
      ? "توضیح متا خالی است و ۲۵ امتیاز این بخش داده نشده."
      : len >= 40
        ? `توضیح متا ${faNum(len)} نویسه است و سقف ۲۵ امتیاز را گرفته.`
        : `توضیح متا ${faNum(len)} نویسه است و کوتاه حساب شده؛ ۱۲ امتیاز از ۲۵.`);
  }
  if (h) {
    if (h.missingH1) lines.push("تیتر H1 در صفحه نیست؛ ۲۵ امتیاز ساختار تیتر داده نشده.");
    else if (h.multipleH1) lines.push("چند H1 دیده شده؛ ۲۵ امتیاز ساختار تیتر داده نشده.");
    else lines.push("یک H1 مشخص است و ۲۵ امتیاز ساختار تیتر را گرفته.");
    lines.push((h.h1?.length ?? 0) > 0 ? "متن H1 ثبت شده و ۱۵ امتیاز گرفته." : "متن H1 خالی است و ۱۵ امتیاز متن تیتر داده نشده.");
  }
  const dup = report.multiPage?.value?.duplicateTitles?.length ?? 0;
  if (dup > 0) lines.push(`${faNum(dup)} عنوان تکراری بین صفحات، تا ۱۲ امتیاز از جمع کم کرده.`);
  const sampled = report.multiPage?.value?.pages?.filter((p) => !p.inaccessible).length ?? 0;
  if (sampled > 1) {
    lines.push(`میانگین امتیاز ${faNum(sampled)} صفحهٔ نمونه (عنوان، متا و H1 هر صفحه) در امتیاز On-page لحاظ شده است.`);
  }
  lines.push(`جمع این بخش ${faNum(score)} از ۱۰۰ است. عنوان تا ۳۵، توضیح متا تا ۲۵ و تیترها تا ۴۰ سهم دارند.`);
  return lines.join("\n");
}

function explainTechnicalGrade(report: SeoAnalysisReport | null | undefined): string {
  if (!report) return "امتیاز تکنیکال از کد صفحه، موبایل، کانونیکال، robots، نقشهٔ سایت و Schema ساخته می‌شود.";
  const bits = technicalChecks(report);
  const score = scoreTechnical(report);
  if (!bits.length || score == null) return "برای تکنیکال هنوز مورد قابل‌اندازه‌گیری ثبت نشده.";
  const failed = bits.filter((b) => !b.ok);
  const passed = bits.filter((b) => b.ok);
  const lines = [
    `${faNum(passed.length)} مورد از ${faNum(bits.length)} موردِ دارای داده سالم است.`,
    ...passed.map((b) => `${b.label}: ${b.why}.`),
    ...failed.map((b) => `${b.label} امتیاز نگرفت: ${b.why}.`),
  ];
  lines.push("فقط موردهایی که داده دارند در مخرج می‌آیند. کد HTTP و Schema هر کدام ۲۰ سهم، و چهار مورد دیگر هر کدام ۱۵ سهم دارند.");
  lines.push(`نتیجه ${faNum(score)} از ۱۰۰ است.`);
  return lines.join("\n");
}

function explainOffPageGrade(report: SeoAnalysisReport | null | undefined, facts: SeoFacts | null | undefined): string {
  const link = report ? scoreLinkEvidence(report, facts) : scoreExternalFromSeoFacts(facts);
  const score = report?.external ? scoreExternalComposite(report, facts) : scoreExternalCompositeFromSeoFacts(facts);
  if (score == null) return "امتیاز خارجی وقتی بک‌لینک، رپورتاژ یا اعتبار دامنه ثبت شده باشد حساب می‌شود.";
  const ref = report?.external && fieldUsable(report.external.referringHosts)
    ? report.external.referringHosts.value
    : facts?.referringHosts ?? null;
  const rep = report?.external && fieldUsable(report.external.reportageHosts)
    ? report.external.reportageHosts.value
    : facts?.reportageHosts ?? null;
  const lines: string[] = [];
  if (ref === 0) lines.push("در این جست‌وجو دامنهٔ لینک‌دهنده دیده نشد. صفر یعنی در نمونهٔ همین بررسی چیزی نبود، نه اینکه کل وب لینک نداده باشد. این حالت ۵۰ از ۱۰۰ برای بخش لینک است.");
  else if (ref != null) lines.push(`${faNum(ref)} دامنهٔ لینک‌دهنده در نمونه دیده شد.`);
  if (rep === 0) lines.push("رپورتاژ در این نمونه دیده نشد و بخش رپورتاژ ۴۵ از ۱۰۰ حساب شده.");
  else if (rep != null) lines.push(`${faNum(rep)} دامنهٔ رپورتاژ دیده شد.`);
  if (link != null) lines.push(`جمع لینک و رپورتاژ ${faNum(link)} از ۱۰۰ است و ۴۰٪ امتیاز خارجی را می‌سازد.`);
  if (facts?.opr != null) lines.push(`Open PageRank ${faNum(facts.opr)} از ۱۰ است و ۲۰٪ وزن دارد.`);
  if (facts?.ahrefsDr != null) lines.push(`Ahrefs DR برابر ${faNum(facts.ahrefsDr)} است و ۲۰٪ وزن دارد.`);
  if (facts?.opsProfileScore != null) lines.push(`امتیاز OPS برابر ${faNum(facts.opsProfileScore)} از ۱۰۰ است و ۲۰٪ وزن دارد.`);
  const missing = [
    link == null ? "نمونهٔ لینک" : null,
    facts?.opr == null ? "Open PageRank" : null,
    facts?.ahrefsDr == null ? "Ahrefs DR" : null,
    facts?.opsProfileScore == null ? "OPS" : null,
  ].filter(Boolean);
  if (missing.length) lines.push(`${missing.join("، ")} داده ندارد و از میانگین کنار رفته؛ وزن بقیه بین همان موارد موجود تقسیم شده.`);
  lines.push(`نتیجهٔ خارجی ${faNum(score)} از ۱۰۰ است.`);
  return lines.join("\n");
}
