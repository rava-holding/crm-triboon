import { faNum } from "./format";

/**
 * پیشرفت ساختارمند یک کشف خودکار؛ runner آن را می‌نویسد و «صحنهٔ کشف زنده» در صفحه می‌خواند.
 * همهٔ عددها از کار واقعی می‌آیند (نه نمایشی).
 */
export const DISCOVERY_STAGES = ["history", "search", "merge", "sites", "seo", "enrich", "score", "insights", "save"] as const;
export type DiscoveryStage = (typeof DISCOVERY_STAGES)[number];

export const DISCOVERY_STAGE_LABELS: Record<DiscoveryStage, string> = {
  history: "بررسی تأمین‌کنندگان داخلی",
  search: "جست‌وجوی وب",
  merge: "ادغام و حذف نتایج تکراری",
  sites: "اعتبارسنجی تطابق با نیاز",
  enrich: "تحقیق شرکت و اطلاعات تماس",
  seo: "بک‌لینک و رپورتاژ",
  score: "امتیازدهی و تحلیل فرصت فروش",
  insights: "تحلیل جامع سئو",
  save: "ذخیره نتایج",
};

export const SEO_INSIGHT_TRACKS = [
  "onPage",
  "technical",
  "offPage",
  "backlinks",
  "brandMention",
  "googleVisibility",
  "openPageScore",
  "brokenLinks",
] as const;
export type SeoInsightTrackId = (typeof SEO_INSIGHT_TRACKS)[number];

export const SEO_INSIGHT_TRACK_LABELS: Record<SeoInsightTrackId, string> = {
  onPage: "On-page SEO",
  technical: "Technical SEO",
  offPage: "Off-page SEO",
  backlinks: "بک‌لینک و رپورتاژ",
  brandMention: "اشاره به برند",
  googleVisibility: "Google Visibility",
  openPageScore: "OpenPageScore",
  brokenLinks: "Broken Links",
};

export type SeoInsightTrackState = "pending" | "active" | "done" | "skipped" | "failed" | "disabled";

export interface SeoInsightTrackProgress {
  state: SeoInsightTrackState;
  detail?: string;
  domain?: string;
  done?: number;
  total?: number;
}

export type StageStateName = "pending" | "active" | "done" | "skipped" | "failed";

export interface StageProgress {
  state: StageStateName;
  /** میلی‌ثانیه (Date.now) */
  startedAt?: number; endedAt?: number;
  /** جملهٔ کوتاه نتیجه یا وضعیت جاری */
  detail?: string;
  /** پیشرفت شمارشی مرحله، مثلاً ۱۲ از ۴۰ سایت */
  done?: number; total?: number;
  /** پیام‌های همین مرحله برای مرور بعد از پایان */
  notes: string[];
  /** نتیجهٔ کیفی (مثلاً بک‌لینک ناقص با وجود state: done) */
  outcome?: "complete" | "partial";
}

/** state نمایشی track تحلیل سئو — done وقتی شمارنده پر است */
export function effectiveSeoInsightTrackState(tr: SeoInsightTrackProgress): SeoInsightTrackState {
  if (tr.state === "failed") return "failed";
  if (tr.total != null && tr.total > 0 && tr.done != null && tr.done >= tr.total) return "done";
  return tr.state;
}

export interface ProgressShop { name: string; domain: string; source: string }
export interface ProgressTop { name: string; domain: string; score: number }

export interface JobCostDetail {
  /** هزینهٔ ثبت‌شده در ai_usage با cost_usd > 0 (OpenRouter cost یا ارائه‌دهنده با قیمت) */
  aiKnownUsd: number;
  /** توکن مصرف‌شده بدون قیمت دلاری معتبر در ثبت */
  aiUnknownUsd: number;
  aiUnknownTokens: number;
  /** برآورد کاربر پیش از شروع (typical) */
  aiEstimatedUsd: number | null;
  searchCredits: number;
  /** اعتبار جست‌وجوی وب برای کشف تأمین‌کننده (purpose=discovery) */
  searchCreditsDiscovery?: number;
  /** بک‌لینک اولیهٔ کشف (purpose=discovery_backlink) */
  searchCreditsDiscoveryBacklink?: number;
  /** اعتبار جست‌وجوی وب برای بک‌لینک و رپورتاژ (purpose=seo) */
  searchCreditsSeo?: number;
  /** Serper تحلیل انتخابی Off-page (purpose=enrichment_offpage) */
  searchCreditsEnrichmentOffpage?: number;
  /** جست‌وجوی تحلیل تکمیلی (purpose=seo_insights) */
  searchCreditsSeoInsights?: number;
  /** ردیف‌های cache_hit در search_usage همین job */
  searchCacheHits?: number;
  /** جست‌وجوی discovery/seo همین نیاز در بازهٔ job بدون job_id (نامشخص؛ صفر قطعی نیست) */
  searchUnattributedCredits?: number;
  searchProvider: string | null;
  /** تفکیک cost_usd>0 به‌ازای purpose برای همان job */
  aiByPurpose?: Record<string, number>;
}

export interface DiscoveryRejectStats {
  marketplace: number;
  foreign: number;
  /** قبلاً برای همین نیاز در صف/لیست کشف بوده */
  priorCandidate: number;
  dncOrPipeline: number;
  profileExcluded: number;
  lowScore: number;
  hardReject: number;
  /** درج ناموفق به‌خاطر تداخل (onConflictDoNothing) */
  saveConflict: number;
}

/** آمار اجرا برای مودال کمبود نتایج (فاز ۶) — بدون ادعای پوشش کامل بازار */
export interface DiscoveryRunTelemetry {
  uniqueDomains: number;
  /** ردیف‌های خام جست‌وجو قبل از یکتاسازی دامنه */
  rawHits: number;
  qualified: number;
  reject: DiscoveryRejectStats;
  /** عبارت‌های جست‌وجوی اصلی (بدون صفحات اضافه) */
  searchPhrasesMain: number;
  searchPhrasesSupplement: number;
  /** درخواست‌های جست‌وجوی گوگل با page>1 */
  searchPagesExtra: number;
  gap: number;
  /** کاندیداهای صف از اجراهای قبلی (در محاسبهٔ کسری کل) */
  priorQueued?: number;
  /** تعداد ذخیره‌شده در این اجرا */
  savedThisRun?: number;
}

export const emptyDiscoveryRejectStats = (): DiscoveryRejectStats => ({
  marketplace: 0, foreign: 0, priorCandidate: 0, dncOrPipeline: 0,
  profileExcluded: 0, lowScore: 0, hardReject: 0, saveConflict: 0,
});

export interface JobAdaptiveMeta {
  ephemeralQueries: string[];
  complementCount: number;
  supplementRound?: number;
  supplementMax?: number;
  stopCode?: string | null;
  stopMessage?: string | null;
  searchPagesExtra?: number;
}

export interface JobOutcome {
  requested: number;
  saved: number;
  shortageReason: string | null;
  stopCode?: string | null;
  telemetry?: DiscoveryRunTelemetry;
  /** سهمیهٔ وب (صف کل) پر شده؛ مستقل از تحلیل تکمیلی */
  quotaMet?: boolean;
  /** تحلیل تکمیلی (مثلاً insights) کامل نشده */
  supplementalAnalysisIncomplete?: boolean;
}

export interface JobProgressCounts {
  /** دامنهٔ یکتای جست‌وجوی وب (بدون داخلی) */
  found: number;
  /** کاندید وب تازه برای پردازش این اجرا */
  fresh: number;
  ranked: number;
  /** واجد حداقل امتیاز و شرط‌های پروفایل (قبل از سقف ذخیره) */
  qualified?: number;
  /** تعداد واقعاً درج‌شده در صف در این اجرا */
  saved?: number;
  requested?: number;
  internal?: number;
  /** مجموع ردیف‌های نتایج جست‌وجو، جدا از دامنهٔ یکتا */
  rawHits?: number;
}

/** زمینهٔ حالت کشف برای نمایش زنده (از snapshot اجرا) */
export interface JobProgressRunContext {
  /** عبارت‌های شروع‌شده در جست‌وجوی اصلی مدل، مستقل از پیشنهادهای اولیه و تکمیل کسری. */
  aiSearch?: { phrases: string[]; skippedForQuota?: boolean };
  analysisMode?: import("./discovery-analysis-mode").DiscoveryAnalysisMode;
  analysisModeLabel?: string;
  insightsTarget?: number;
  multiPageOnPage?: boolean;
  multiPageMax?: number;
  enrichDepth?: "minimal" | "normal" | "full";
  professionalSalesBrief?: boolean;
  technicalEnhance?: boolean;
  fetchSites?: boolean;
  seoCheckTop?: number;
  openPageScore?: boolean;
  brokenLinks?: boolean;
  /** همان چیزی که کاربر در مودال دیده — برای هدر پیشرفت زنده */
  pledgeFa?: string[];
}

export interface JobProgress {
  stages: Record<DiscoveryStage, StageProgress>;
  /** حالت کشف همین اجرا — برای صحنهٔ پیشرفت و تولتیپ مراحل AI */
  runContext?: JobProgressRunContext;
  /** زیرمراحل تحلیل جامع سئو — فقط وقتی مرحلهٔ insights فعال است */
  seoInsightTracks?: Partial<Record<SeoInsightTrackId, SeoInsightTrackProgress>>;
  counts: JobProgressCounts;
  /** آخرین فروشگاه‌های یافت‌شده، برای تیکر زنده */
  recent: ProgressShop[];
  /** فقط دامنه‌های واقعاً ذخیره‌شده برای همین job، به ترتیب ثبت. */
  finalized?: { domain: string; name: string }[];
  /** سه کاندید برتر بعد از امتیازدهی */
  top: ProgressTop[];
  /** جمع aiKnownUsd + aiUnknownUsd برای نمایش زنده (بودجه بر aiKnownUsd است) */
  costUsd: number;
  costDetail?: JobCostDetail;
  outcome?: JobOutcome;
  adaptive?: JobAdaptiveMeta;
  startedAt: number; updatedAt: number;
}

export type CandidateOrigin = "this_run_web" | "prior_run" | "internal";

export function isInternalDiscoverySource(source: string): boolean {
  return /(^|[+])(history|internal)([+]|$)/.test(source);
}

export function classifyCandidateOrigin(
  jobId: number | null | undefined,
  latestJobId: number | null,
  source: string,
  _existingSupplierId: string | null | undefined,
): CandidateOrigin {
  if (isInternalDiscoverySource(source)) return "internal";
  if (jobId != null && latestJobId != null && jobId === latestJobId) return "this_run_web";
  return "prior_run";
}

/** کشف‌های قدیمی مرحلهٔ «قبلی‌ها» را ندارند؛ برای نمایش، مرحله‌های جاافتاده «رد شده» پر می‌شوند. */
export const normalizeProgress = (p: JobProgress): JobProgress => ({
  ...p, stages: Object.fromEntries(DISCOVERY_STAGES.map((k) => [k, p.stages[k] ?? { state: "skipped", notes: [] } satisfies StageProgress])) as unknown as Record<DiscoveryStage, StageProgress>,
});

export const emptyJobProgress = (now = Date.now()): JobProgress => ({
  stages: Object.fromEntries(DISCOVERY_STAGES.map((k) => [k, { state: "pending", notes: [] } satisfies StageProgress])) as unknown as Record<DiscoveryStage, StageProgress>,
  counts: { found: 0, fresh: 0, ranked: 0 }, recent: [], top: [], costUsd: 0, startedAt: now, updatedAt: now,
});

/** یک خط کوتاه برای نمایش اعتبار جست‌وجو با تفکیک کشف و سئو (بدون تغییر جمع) */
export function formatJobSearchCredits(d: Pick<JobCostDetail, "searchCredits" | "searchCreditsDiscovery" | "searchCreditsSeo" | "searchCreditsSeoInsights">): string | null {
  if (!d.searchCredits) return null;
  const disc = d.searchCreditsDiscovery ?? 0;
  const seo = d.searchCreditsSeo ?? 0;
  const insights = d.searchCreditsSeoInsights ?? 0;
  if (disc || seo || insights) {
    const bits: string[] = [];
    if (disc) bits.push(`کشف ${faNum(disc)}`);
    if (seo) bits.push(`بک‌لینک ${faNum(seo)}`);
    if (insights) bits.push(`تحلیل سئو ${faNum(insights)}`);
    return `${faNum(d.searchCredits)} اعتبار (${bits.join("، ")})`;
  }
  return `${faNum(d.searchCredits)} اعتبار`;
}
