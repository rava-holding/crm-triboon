import type { DiscoveryAnalysisExecution } from "./discovery-analysis-mode";
import type { DiscoverySeoPassSnapshot } from "./discovery-seo-supplement-flags";
import type { SeoAnalysisReport } from "./seo-analysis";
import type { SeoDiscoveryScores } from "./seo-discovery-scores";
import type { SeoBrokenLinkCheckField } from "./seo-broken-links";
import type { SeoOpenPageScoreField } from "./seo-open-page-score";
import { offpageCoverageIsMateriallyIncomplete, offpageScanSettledSuccessfully } from "./offpage-outcome";
import type { SeoFacts } from "./scoring";
import type { CompanyProfileDto } from "./types";
import { brokenLinkCacheFresh } from "./seo-broken-links";
import { opsCacheFresh, type SeoOpenPageScorePayload } from "./seo-open-page-score";

/** بخش‌های قابل تکمیل مستقل از کشف */
export const ENRICHMENT_SECTION_IDS = [
  "company_info",
  "contact_info",
  "backlink_evidence",
  "on_page_seo",
  "technical_seo",
  "google_visibility",
  "open_page_score",
  "broken_links",
] as const;

export type EnrichmentSectionId = (typeof ENRICHMENT_SECTION_IDS)[number];

export type EnrichmentSectionCompleteness = "complete" | "incomplete" | "stale" | "not_checked" | "failed" | "unavailable";

export type EnrichmentCostClass = "from_facts" | "cache_free" | "free_allowed" | "paid_api" | "unavailable" | "unknown_cost";

/** یادداشت ثابت وقتی offpage کشف هنوز در صف/اجرا است — تحلیل دستی همان بخش باز نمی‌شود. */
export const ENRICHMENT_OFFPAGE_DISCOVERY_BUSY_NOTE =
  "بررسی بک‌لینک در کشف در حال انجام است؛ تحلیل دستی این بخش موقتاً در دسترس نیست.";

export interface EnrichmentSectionAssessment {
  id: EnrichmentSectionId;
  label: string;
  completeness: EnrichmentSectionCompleteness;
  /** منبع فعلی شواهد */
  source: "facts" | "cache" | "none";
  costClass: EnrichmentCostClass;
  /** قابل بازیابی از کش بدون شبکه؟ */
  recoverableFromCache: boolean;
  /** اگر اجرا شود و کش نباشد، نیازمند تأیید پولی است */
  requiresPaidApproval: boolean;
  estimatedRequests: number;
  /** دلار؛ null = هزینه نامشخص — هرگز رایگان حساب نمی‌شود */
  estimatedUsd: number | null;
  note?: string;
  checkedAt?: string | null;
}

export interface EnrichmentPlanTotals {
  sectionsComplete: number;
  sectionsActionable: number;
  freeOperations: number;
  paidOperations: number;
  unknownCostOperations: number;
  estimatedUsd: number | null;
  maxRequests: number;
}

export interface EnrichmentCompletionPlan {
  sections: EnrichmentSectionAssessment[];
  totals: EnrichmentPlanTotals;
  /** حالت کشفی که این کاندید با آن پیدا شده */
  discoveryMode?: import("./discovery-analysis-mode").DiscoveryAnalysisMode;
  discoveryModeLabel?: string;
}

export interface EnrichmentSectionRunState {
  status: "idle" | "queued" | "running" | "done" | "failed" | "skipped" | "cancelled";
  completeness?: EnrichmentSectionCompleteness;
  error?: string | null;
  finishedAt?: string | null;
  fromCache?: boolean;
}

const ENRICHMENT_DONE_ADVISORY_ERROR = /^(فقط|از کش|حداکثر یک بار|صفر لینک|Common Crawl|کش معتبر|نه لینک زنده|گزارش قبلی|مسیر صفحهٔ اصلی در robots)/;

/** خطای واقعی بخش enrichment — یادداشت روی وضعیت done (مثلاً سقف لینک خراب) شمار نمی‌شود. */
export function enrichmentSectionRecordHasIssue(r?: EnrichmentSectionRunState): boolean {
  if (!r) return false;
  if (r.status === "failed") return true;
  if (r.status === "skipped" && !r.fromCache) return true;
  if (r.status !== "done") return false;
  if (r.completeness && r.completeness !== "complete") return true;
  if (!r.error || r.fromCache) return false;
  if (ENRICHMENT_DONE_ADVISORY_ERROR.test(r.error.trim())) return false;
  return true;
}

export interface CandidateEnrichmentState {
  discoveryScoreSnapshot?: SeoDiscoveryScores;
  discoveryFactsCapturedAt?: string;
  scoringEngineVersion?: string | null;
  sections: Partial<Record<EnrichmentSectionId, EnrichmentSectionRunState>>;
  lastRunId?: number | null;
  enrichmentScores?: SeoDiscoveryScores;
  rescoredAt?: string | null;
}

const LABELS: Record<EnrichmentSectionId, string> = {
  company_info: "اطلاعات شرکت",
  contact_info: "اطلاعات تماس",
  on_page_seo: "On-page SEO",
  technical_seo: "Technical SEO",
  backlink_evidence: "Backlink / رپورتاژ",
  google_visibility: "دید گوگل",
  open_page_score: "OpenPageScore",
  broken_links: "لینک‌های خراب",
};

const PROFILE_FRESH_MS = 30 * 86_400_000;
const SEO_ANALYSIS_STALE_MS = 30 * 86_400_000;
const SEO_FACTS_TTL_MS = 30 * 86_400_000;

export interface EnrichmentContextInput {
  domain: string;
  facts: Record<string, unknown>;
  profile?: CompanyProfileDto | null;
  seoFacts?: SeoFacts | null;
  seoAnalysis?: SeoAnalysisReport | null;
  seoAnalysisNote?: string | null;
  seoNote?: string | null;
  seoActivityStatus?: string | null;
  siteText?: string | null;
  openPageScore?: SeoOpenPageScoreField | null;
  brokenLinkCheck?: SeoBrokenLinkCheckField | null;
  seoCheckCachedAt?: string | null;
  now?: number;
  flags?: {
    manualSeo?: boolean;
    disabledSections?: EnrichmentSectionId[];
    domainMetrics?: boolean;
    crmUnavailable?: boolean;
    openPageScoreEnabled?: boolean;
    brokenLinkCheckEnabled?: boolean;
    reachEnabled?: boolean;
    webSearchConfigured?: boolean;
    aiProfileEnabled?: boolean;
    /** از تنظیمات مدیریتی؛ null = تعرفه نامشخص */
    usdPerSearchCredit?: number | null;
    discoveryExecution?: DiscoveryAnalysisExecution | null;
    /** تکمیل دستی با همان منطق هزینهٔ کشف — بدون گیت پولی جدا */
    discoveryAlignedBilling?: boolean;
  };
}

/** تکمیل دستی پس از کشف — هزینه در منطق مدل/جست‌وجوی کشف */
export const ENRICHMENT_DISCOVERY_ALIGNED_BILLING = true;

export function enrichmentSectionsForDiscoveryExecution(
  exec: DiscoveryAnalysisExecution | null | undefined,
): EnrichmentSectionId[] {
  if (!exec) return [...ENRICHMENT_SECTION_IDS];
  const out: EnrichmentSectionId[] = ["company_info", "contact_info"];
  if (exec.seoCheckTop > 0) out.push("backlink_evidence");
  if (exec.insightsTarget > 0) {
    out.push("on_page_seo");
    if (exec.technicalEnhance) out.push("technical_seo");
  }
  if (exec.googleKeywordMax > 0) out.push("google_visibility");
  if (exec.openPageScore) out.push("open_page_score");
  if (exec.brokenLinks) out.push("broken_links");
  return out;
}

export function enrichmentSectionTypicalUsd(id: EnrichmentSectionId): number {
  switch (id) {
    case "company_info":
    case "contact_info":
      return 0.012;
    case "on_page_seo":
      return 0.006;
    case "technical_seo":
      return 0.004;
    case "google_visibility":
      return 0.009;
    case "backlink_evidence":
      return 0.011;
    case "open_page_score":
    case "broken_links":
      return 0.001;
    default:
      return 0.003;
  }
}

export function applyDiscoveryBillingToSection(
  s: EnrichmentSectionAssessment,
  opts: { aiEnabled?: boolean; alignedBilling?: boolean },
): EnrichmentSectionAssessment {
  if (!opts.alignedBilling || s.completeness === "complete" || s.completeness === "unavailable") return s;
  let next = { ...s };
  if (opts.aiEnabled && (s.costClass === "free_allowed" || s.id === "on_page_seo" || s.id === "technical_seo")) {
    const est = s.estimatedUsd && s.estimatedUsd > 0 ? s.estimatedUsd : enrichmentSectionTypicalUsd(s.id);
    next = { ...next, costClass: "paid_api", estimatedUsd: est };
  }
  if (next.requiresPaidApproval && opts.alignedBilling) {
    next = { ...next, requiresPaidApproval: false };
  }
  return next;
}

export function enrichmentSectionCostBadge(s: EnrichmentSectionAssessment): string {
  if (s.completeness === "complete") return "از کشف/کش";
  if (s.costClass === "unavailable") return "خارج از حالت";
  if (s.recoverableFromCache && s.completeness === "stale") return "بازیابی کش";
  if (s.estimatedUsd != null && s.estimatedUsd > 0) return `~$${s.estimatedUsd.toFixed(3)}`;
  if (s.costClass === "paid_api") return "مدل / جست‌وجو";
  return "مدل AI";
}

function reportFresh(report: SeoAnalysisReport | null | undefined, now: number): boolean {
  if (!report?.analyzedAt) return false;
  const t = Date.parse(report.analyzedAt);
  return Number.isFinite(t) && now - t < SEO_ANALYSIS_STALE_MS;
}

function profileComplete(p: CompanyProfileDto | null | undefined, now: number): boolean {
  if (!p || p.status !== "done") return false;
  const t = Date.parse(p.updatedAt);
  return !!p.summary?.trim() && Number.isFinite(t) && now - t < PROFILE_FRESH_MS;
}

function contactComplete(ctx: EnrichmentContextInput): boolean {
  const p = ctx.profile;
  if (p?.phones?.length || p?.emails?.length || p?.socials?.length) return true;
  const f = ctx.facts as { hasPhone?: boolean };
  return f.hasPhone === true;
}

function seoCacheFresh(checkedAt: string | null | undefined, now: number): boolean {
  if (!checkedAt) return false;
  const t = Date.parse(checkedAt);
  return Number.isFinite(t) && now - t < SEO_FACTS_TTL_MS;
}

function assessSection(id: EnrichmentSectionId, ctx: EnrichmentContextInput): EnrichmentSectionAssessment {
  const now = ctx.now ?? Date.now();
  const flags = ctx.flags ?? {};
  const base = {
    id,
    label: LABELS[id],
    source: "none" as const,
    recoverableFromCache: false,
    requiresPaidApproval: false,
    estimatedRequests: 0,
    estimatedUsd: 0 as number | null,
  };

  const result = (ctx.facts.enrichment as CandidateEnrichmentState | undefined)?.sections?.[id];
  if (flags.manualSeo) {
    if (flags.disabledSections?.includes(id)) {
      return { ...base, completeness: "unavailable", costClass: "unavailable", note: "ابزار این بخش در تنظیمات خاموش است" };
    }
    if (id === "backlink_evidence" && (ctx.seoFacts?.referringHosts != null || ctx.seoFacts?.samples?.length || flags.domainMetrics)) {
      return { ...base, completeness: result?.status === "done" ? "complete" : "not_checked",
        source: ctx.seoFacts ? "facts" : "none", costClass: "free_allowed",
        estimatedRequests: flags.domainMetrics ? 2 : 0, note: "تحلیل شواهد موجود و اعتبار دامنه بدون جست‌وجوی اعتباری" };
    }
    if (id === "on_page_seo" || id === "technical_seo") {
      if (result?.status === "done" && ctx.seoAnalysis && ctx.seoAnalysis.status !== "error") {
        return { ...base, completeness: "complete", source: "facts", costClass: "from_facts", checkedAt: result.finishedAt };
      }
      return { ...base, completeness: result?.status === "failed" ? "failed" : "not_checked", costClass: "free_allowed", estimatedRequests: 1 };
    }
  }

  switch (id) {
    case "company_info": {
      const done = profileComplete(ctx.profile, now);
      const pending = ctx.profile?.status === "pending";
      const failed = ctx.profile?.status === "failed";
      const failNote = ctx.profile?.error?.trim();
      return {
        ...base,
        completeness: done ? "complete" : failed ? "failed" : pending ? "incomplete" : ctx.profile ? "stale" : "not_checked",
        source: done ? "facts" : ctx.profile ? "cache" : "none",
        costClass: flags.aiProfileEnabled ? "paid_api" : "free_allowed",
        recoverableFromCache: done,
        requiresPaidApproval: !done && !!flags.aiProfileEnabled,
        estimatedRequests: done ? 0 : 1,
        estimatedUsd: !done && flags.aiProfileEnabled ? null : 0,
        note: failed && failNote
          ? failNote
          : flags.crmUnavailable && done
            ? "شواهد تازه؛ اتصال CRM در این فاز غیرفعال است"
            : failed
              ? "تحقیق شرکت با خطا متوقف شد — دوباره «تحلیل جامع» را بزنید"
              : !done && !ctx.profile
                ? "هنوز خلاصهٔ شرکت از سایت/مدل ساخته نشده"
                : undefined,
        checkedAt: ctx.profile?.updatedAt ?? null,
      };
    }
    case "contact_info": {
      const done = contactComplete(ctx);
      return {
        ...base,
        completeness: done ? "complete" : ctx.siteText ? "incomplete" : "not_checked",
        source: done ? "facts" : ctx.profile ? "cache" : "none",
        costClass: "free_allowed",
        recoverableFromCache: done,
        estimatedRequests: done ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: ctx.profile?.updatedAt ?? null,
      };
    }
    case "on_page_seo": {
      const rep = ctx.seoAnalysis;
      const extra = ctx.seoAnalysisNote?.trim();
      if (!rep) {
        return {
          ...base,
          completeness: "not_checked",
          source: "none",
          costClass: "free_allowed",
          recoverableFromCache: false,
          estimatedRequests: 1,
          estimatedUsd: 0,
          note: extra || "هنوز عنوان، متا و تیترهای صفحهٔ اصلی استخراج نشده",
        };
      }
      if (rep.status === "error") {
        return {
          ...base,
          completeness: "failed",
          source: "none",
          costClass: "free_allowed",
          recoverableFromCache: false,
          estimatedRequests: 1,
          estimatedUsd: 0,
          checkedAt: rep.analyzedAt ?? null,
          note: rep.reason?.trim() || extra || "خواندن HTML صفحهٔ اصلی ناموفق بود (دسترسی، robots یا خطای شبکه)",
        };
      }
      if (rep.status === "partial") {
        return {
          ...base,
          completeness: "incomplete",
          source: "facts",
          costClass: "free_allowed",
          recoverableFromCache: false,
          estimatedRequests: 1,
          estimatedUsd: 0,
          checkedAt: rep.analyzedAt ?? null,
          note: rep.reason?.trim() || extra || "بخشی از On-page استخراج شد؛ برای تکمیل دوباره اجرا کنید",
        };
      }
      const ok = rep.status === "ok" && rep.internal && reportFresh(rep, now);
      const stale = rep.status === "ok" && rep.internal && !reportFresh(rep, now);
      return {
        ...base,
        completeness: ok ? "complete" : stale ? "stale" : "incomplete",
        source: ok || stale || rep.internal ? "facts" : "none",
        costClass: "free_allowed",
        recoverableFromCache: ok,
        estimatedRequests: ok ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: rep.analyzedAt ?? null,
        note: stale
          ? `گزارش On-page قدیمی‌تر از ۳۰ روز است (${rep.analyzedAt?.slice(0, 10) ?? "—"})`
          : !rep.internal
            ? "گزارش بدون بخش داخلی — اجرای مجدد توصیه می‌شود"
            : extra || undefined,
      };
    }
    case "technical_seo": {
      const rep = ctx.seoAnalysis;
      const extra = ctx.seoAnalysisNote?.trim();
      if (!rep) {
        return {
          ...base,
          completeness: "not_checked",
          costClass: "free_allowed",
          estimatedRequests: 1,
          estimatedUsd: 0,
          note: "وضعیت HTTP، robots و sitemap هنوز بررسی نشده",
        };
      }
      if (rep.status === "error") {
        return {
          ...base,
          completeness: "failed",
          costClass: "free_allowed",
          estimatedRequests: 1,
          estimatedUsd: 0,
          checkedAt: rep.analyzedAt ?? null,
          note: rep.reason?.trim() || extra || "تحلیل تکنیکال ناموفق بود",
        };
      }
      const ok = rep.status === "ok" && rep.technical && reportFresh(rep, now);
      const stale = rep.status === "ok" && rep.technical && !reportFresh(rep, now);
      return {
        ...base,
        completeness: ok ? "complete" : stale ? "stale" : "incomplete",
        source: ok || stale ? "facts" : rep.technical ? "facts" : "none",
        costClass: "free_allowed",
        recoverableFromCache: ok,
        estimatedRequests: ok ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: rep.analyzedAt ?? null,
        note: rep.status === "partial"
          ? (rep.reason?.trim() || "بخشی از شاخص‌های تکنیکال موجود است")
          : stale
            ? `گزارش تکنیکال قدیمی است (${rep.analyzedAt?.slice(0, 10) ?? "—"})`
            : extra || undefined,
      };
    }
    case "google_visibility": {
      const rep = ctx.seoAnalysis;
      const hasGoogle = !!(rep && rep.status !== "error" && rep.google?.keywords?.length);
      const ok = hasGoogle && rep && reportFresh(rep, now);
      const stale = hasGoogle && rep && !reportFresh(rep, now);
      const err = rep?.status === "error";
      return {
        ...base,
        completeness: ok ? "complete" : err ? "failed" : stale ? "stale" : hasGoogle ? "incomplete" : "not_checked",
        source: ok || stale ? "facts" : "none",
        costClass: flags.webSearchConfigured ? "paid_api" : "unavailable",
        recoverableFromCache: ok,
        requiresPaidApproval: !ok && !!flags.webSearchConfigured,
        estimatedRequests: ok ? 0 : flags.webSearchConfigured ? 2 : 0,
        estimatedUsd:
          !ok && flags.webSearchConfigured
            ? flags.usdPerSearchCredit != null
              ? Math.round(flags.usdPerSearchCredit * 2 * 1e6) / 1e6
              : null
            : 0,
        checkedAt: rep?.analyzedAt ?? null,
        note: err
          ? (rep?.reason?.trim() || "جست‌وجوی گوگل در تحلیل سئو خطا داد")
          : !flags.webSearchConfigured
            ? "جست‌وجوی وب پیکربندی نشده"
            : !hasGoogle && rep?.status === "partial"
              ? (rep.reason?.trim() || "کلمهٔ تجاری برای گوگل استخراج یا رتبه‌بندی نشد")
              : !hasGoogle
                ? "هنوز رتبهٔ کلمات در گوگل ثبت نشده"
                : undefined,
      };
    }
    case "backlink_evidence": {
      const pass = ctx.facts.discoverySeoPass as DiscoverySeoPassSnapshot | undefined;
      const seo = ctx.seoFacts ?? (ctx.facts.seo as SeoFacts | undefined);
      const scanSt = seo?.scan?.status;
      if (scanSt === "queued" || scanSt === "running") {
        return {
          ...base,
          completeness: "incomplete",
          source: "facts",
          costClass: "from_facts",
          recoverableFromCache: false,
          requiresPaidApproval: false,
          estimatedRequests: 0,
          estimatedUsd: 0,
          checkedAt: ctx.seoCheckCachedAt ?? null,
          note: ENRICHMENT_OFFPAGE_DISCOVERY_BUSY_NOTE,
        };
      }
      const seoNote = ctx.seoNote ?? (typeof ctx.facts.seoNote === "string" ? ctx.facts.seoNote : null);
      const act = ctx.seoActivityStatus ?? (typeof ctx.facts.seoActivityStatus === "string" ? ctx.facts.seoActivityStatus : null);
      const budgetSkipped = act === "budget_skipped" || (seoNote?.includes("بودجه") ?? false);
      const cached = seoCacheFresh(ctx.seoCheckCachedAt, now);
      const has = !!(seo && (seo.referringHosts != null || seo.reportageHosts != null || seo.samples?.length));
      const scanSettled = offpageScanSettledSuccessfully(seo?.scan, seo?.coverage);
      const materialGap = scanSt === "failed"
        || (scanSt === "partial" && offpageCoverageIsMateriallyIncomplete(seo?.coverage));
      const complete = (has && cached) || (has && scanSettled);
      const stale = has && !cached && !scanSettled;
      const canSearch = flags.webSearchConfigured || flags.reachEnabled;
      const jobRan = !!(pass && pass.total > 0);
      const ranButThin = budgetSkipped || (!has && materialGap && !!(seoNote || act || jobRan));
      return {
        ...base,
        completeness: complete ? "complete" : stale ? "stale" : ranButThin || (jobRan && pass!.ok > 0 && !has) ? "incomplete" : seo && !scanSettled ? "incomplete" : seo && scanSettled ? "complete" : jobRan ? "incomplete" : "not_checked",
        source: has ? "facts" : ranButThin ? "facts" : cached ? "cache" : "none",
        costClass: canSearch ? "paid_api" : "unavailable",
        recoverableFromCache: complete,
        requiresPaidApproval: !complete && !!canSearch,
        estimatedRequests: complete ? 0 : canSearch ? 3 : 0,
        estimatedUsd:
          !complete && canSearch
            ? flags.usdPerSearchCredit != null
              ? Math.round(flags.usdPerSearchCredit * 3 * 1e6) / 1e6
              : null
            : 0,
        checkedAt: ctx.seoCheckCachedAt ?? null,
        note: budgetSkipped
          ? (seoNote ?? "بررسی بک‌لینک به‌خاطر بودجهٔ مرحله ناقص ماند")
          : ranButThin && seoNote && materialGap
            ? seoNote
            : !canSearch
              ? "بدون جست‌وجوی وب/backlink اجرا نمی‌شود"
              : undefined,
      };
    }
    case "open_page_score": {
      if (!flags.openPageScoreEnabled) {
        return { ...base, completeness: "unavailable", costClass: "unavailable", note: "قابلیت در تنظیمات خاموش است" };
      }
      const payload = ctx.openPageScore?.value as SeoOpenPageScorePayload | null | undefined;
      const fresh = payload && opsCacheFresh(payload.fetchedAt, payload.status);
      return {
        ...base,
        completeness: (!flags.manualSeo || result?.status === "done") && fresh && payload?.status === "ok" ? "complete" : payload ? "stale" : "not_checked",
        source: payload ? "cache" : "none",
        costClass: "free_allowed",
        recoverableFromCache: !!fresh,
        estimatedRequests: fresh ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: payload?.fetchedAt ?? null,
      };
    }
    case "broken_links": {
      if (!flags.brokenLinkCheckEnabled) {
        return { ...base, completeness: "unavailable", costClass: "unavailable", note: "قابلیت در تنظیمات خاموش است" };
      }
      const payload = ctx.brokenLinkCheck?.value;
      const fresh = payload && brokenLinkCacheFresh(payload.sampledAt, now);
      return {
        ...base,
        completeness: (!flags.manualSeo || result?.status === "done") && fresh ? "complete" : payload ? "stale" : "not_checked",
        source: payload ? "cache" : "none",
        costClass: "free_allowed",
        recoverableFromCache: !!fresh,
        estimatedRequests: fresh ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: payload?.sampledAt ?? null,
      };
    }
    default:
      return { ...base, completeness: "unavailable", costClass: "unavailable" };
  }
}

export function buildEnrichmentCompletionPlan(ctx: EnrichmentContextInput, onlySections?: EnrichmentSectionId[]): EnrichmentCompletionPlan {
  const exec = ctx.flags?.discoveryExecution;
  let ids = onlySections?.length ? onlySections : [...ENRICHMENT_SECTION_IDS];
  if (exec) {
    const allowed = new Set(enrichmentSectionsForDiscoveryExecution(exec));
    ids = ids.filter((id) => allowed.has(id));
  }
  const billingOpts = {
    aiEnabled: !!ctx.flags?.aiProfileEnabled,
    alignedBilling: !!(ctx.flags?.discoveryAlignedBilling && ENRICHMENT_DISCOVERY_ALIGNED_BILLING),
  };
  const sections = ids
    .map((id) => assessSection(id, ctx))
    .map((s) => applyDiscoveryBillingToSection(s, billingOpts));
  let freeOperations = 0;
  let paidOperations = 0;
  let unknownCostOperations = 0;
  let maxRequests = 0;
  let estimatedUsdSum = 0;
  let hasUnknownUsd = false;
  for (const s of sections) {
    if (s.completeness === "complete") continue;
    if (s.completeness === "unavailable") continue;
    maxRequests += s.estimatedRequests;
    if (s.requiresPaidApproval) paidOperations += 1;
    else if (s.costClass === "free_allowed" || s.costClass === "cache_free" || s.costClass === "from_facts") freeOperations += 1;
    if (s.estimatedUsd === null && s.estimatedRequests > 0) {
      unknownCostOperations += 1;
      hasUnknownUsd = true;
    } else if (s.estimatedUsd != null) estimatedUsdSum += s.estimatedUsd;
  }
  return {
    sections,
    totals: {
      sectionsComplete: sections.filter((s) => s.completeness === "complete").length,
      sectionsActionable: sections.filter((s) => s.completeness !== "complete" && s.completeness !== "unavailable").length,
      freeOperations,
      paidOperations,
      unknownCostOperations,
      estimatedUsd: hasUnknownUsd ? null : estimatedUsdSum,
      maxRequests,
    },
    discoveryMode: exec?.mode,
    discoveryModeLabel: exec?.modeLabel,
  };
}

export function enrichmentDedupeKey(candidateId: number, sections: EnrichmentSectionId[]): string {
  return `${candidateId}:${[...sections].sort().join(",")}`;
}

export function parseEnrichmentSectionIds(raw: unknown): EnrichmentSectionId[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const set = new Set(ENRICHMENT_SECTION_IDS);
  const out: EnrichmentSectionId[] = [];
  for (const x of raw) {
    if (typeof x !== "string" || !set.has(x as EnrichmentSectionId)) return null;
    out.push(x as EnrichmentSectionId);
  }
  return [...new Set(out)];
}
export const SEO_ANALYSIS_PARTS = ["off_page", "on_page", "technical"] as const;
export type SeoAnalysisPart = (typeof SEO_ANALYSIS_PARTS)[number];

/** بخش‌های enrichment برای تحلیل درخواستی. ابزارهای گوگل داخل این نقشه نیستند. */
export function enrichmentSectionsForSeoParts(parts: readonly SeoAnalysisPart[]): EnrichmentSectionId[] {
  const out: EnrichmentSectionId[] = [];
  const add = (id: EnrichmentSectionId) => {
    if (!out.includes(id)) out.push(id);
  };
  for (const part of parts) {
    if (part === "on_page") add("on_page_seo");
    if (part === "off_page") {
      add("backlink_evidence");
      add("open_page_score");
    }
    if (part === "technical") {
      add("technical_seo");
      add("broken_links");
    }
  }
  return out;
}

/** ابزار اعتباری بدون مجوز اجرا نمی‌شود و بخش رایگان همان درخواست حذف نمی‌شود. */
export function partitionSeoRunSections(
  requested: readonly EnrichmentSectionId[],
  assessments: readonly { id: EnrichmentSectionId; requiresPaidApproval: boolean }[],
  allowPaid: boolean,
): { run: EnrichmentSectionId[]; skippedPaid: EnrichmentSectionId[] } {
  const paid = new Set(assessments.filter((a) => a.requiresPaidApproval).map((a) => a.id));
  const run: EnrichmentSectionId[] = [];
  const skippedPaid: EnrichmentSectionId[] = [];
  for (const id of requested) {
    if (paid.has(id) && !allowPaid) skippedPaid.push(id);
    else run.push(id);
  }
  return { run, skippedPaid };
}
