import { faNum } from "./format";

/**
 * پیشرفت ساختارمند یک کشف خودکار؛ runner آن را می‌نویسد و «صحنهٔ کشف زنده» در صفحه می‌خواند.
 * همهٔ عددها از کار واقعی می‌آیند (نه نمایشی).
 */
export const DISCOVERY_STAGES = ["history", "search", "merge", "sites", "seo", "enrich", "score", "save"] as const;
export type DiscoveryStage = (typeof DISCOVERY_STAGES)[number];

export const DISCOVERY_STAGE_LABELS: Record<DiscoveryStage, string> = {
  history: "تأمین‌کننده‌های داخلی", search: "جست‌وجو", merge: "ادغام و پاکسازی", sites: "خواندن سایت‌ها", score: "امتیازدهی", seo: "بک‌لینک و رپورتاژ", save: "ذخیره در صف", enrich: "تحقیق شرکت‌ها",
};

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
  /** اعتبار جست‌وجوی وب برای بک‌لینک و رپورتاژ (purpose=seo) */
  searchCreditsSeo?: number;
  /** جست‌وجوی discovery/seo همین نیاز در بازهٔ job بدون job_id (نامشخص؛ صفر قطعی نیست) */
  searchUnattributedCredits?: number;
  searchProvider: string | null;
  /** تفکیک cost_usd>0 به‌ازای purpose برای همان job */
  aiByPurpose?: Record<string, number>;
}

export interface JobAdaptiveMeta {
  ephemeralQueries: string[];
  complementCount: number;
  supplementRound?: number;
  supplementMax?: number;
  stopCode?: string | null;
  stopMessage?: string | null;
}

export interface JobOutcome {
  requested: number;
  saved: number;
  shortageReason: string | null;
  stopCode?: string | null;
}

export interface JobProgressCounts {
  /** دامنهٔ یکتای جست‌وجوی وب (بدون داخلی) */
  found: number;
  /** کاندید وب تازه برای پردازش این اجرا */
  fresh: number;
  ranked: number;
  /** تعداد واقعاً درج‌شده در صف در این اجرا */
  saved?: number;
  requested?: number;
  internal?: number;
}

export interface JobProgress {
  stages: Record<DiscoveryStage, StageProgress>;
  counts: JobProgressCounts;
  /** آخرین فروشگاه‌های یافت‌شده، برای تیکر زنده */
  recent: ProgressShop[];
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
export function formatJobSearchCredits(d: Pick<JobCostDetail, "searchCredits" | "searchCreditsDiscovery" | "searchCreditsSeo">): string | null {
  if (!d.searchCredits) return null;
  const disc = d.searchCreditsDiscovery ?? 0;
  const seo = d.searchCreditsSeo ?? 0;
  if (disc || seo) {
    const bits: string[] = [];
    if (disc) bits.push(`کشف ${faNum(disc)}`);
    if (seo) bits.push(`سئو ${faNum(seo)}`);
    return `${faNum(d.searchCredits)} اعتبار (${bits.join("، ")})`;
  }
  return `${faNum(d.searchCredits)} اعتبار`;
}
