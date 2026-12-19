import { faNum } from "./format";
import {
  emptyDiscoveryRejectStats,
  normalizeProgress,
  type DiscoveryRejectStats,
  type DiscoveryRunTelemetry,
  type JobOutcome,
  type JobProgress,
} from "./progress";

/** همان کدهای adaptive.ts + حالت قدیمی بدون telemetry */
export type DiscoveryStopCode =
  | "target_met"
  | "budget"
  | "deadline"
  | "time_reserve"
  | "round_cap"
  | "yield_collapsed"
  | "no_paths"
  | "user_cancel"
  | "search_credit"
  | "provider_error"
  | "save_error"
  | "failed"
  | "cancelled"
  | "legacy_unknown";

export type DiscoveryShortageKind =
  | "shortfall"
  | "empty"
  | "technical"
  | "cancelled"
  | "partial_deadline";

export interface DiscoveryQuotaSnapshot {
  requested: number;
  /** تعداد ذخیره‌شده در همین اجرا (یا برآورد از gap) */
  queuedTotal: number;
  gap: number;
  savedThisRun: number | null;
  /** برای اجراهای قدیمی: آیا اعداد تجمیعی قابل اعتمادند؟ */
  quotaTrusted: boolean;
}

export interface DiscoveryStopNarrative {
  kind: DiscoveryShortageKind;
  headline: string;
  detail: string;
  /** اقدام پیشنهادی کوتاه (دکمه یا راهنما) */
  hint: string | null;
  canFillGap: boolean;
  fillGapBlockReason: string | null;
  /** هشدار غیرمسدودکننده (بودجه/اعتبار/خطای موقت که ممکن است برطرف شده باشد) */
  fillGapCaution: string | null;
}

export type ShortageProgressView = {
  status: string;
  partialRun?: boolean;
  partialReason?: string | null;
  progress?: JobProgress | null;
};

export type ShortageJobView = ShortageProgressView & {
  id: number;
  kind?: string;
};

function readJobProgress(job: ShortageProgressView): JobProgress | null {
  if (!job.progress) return null;
  if (job.progress.stages) return normalizeProgress(job.progress);
  return job.progress;
}

const REJECT_LABELS: Record<keyof DiscoveryRejectStats, string> = {
  marketplace: "بازارگاه / واسط",
  foreign: "دامنهٔ خارجی",
  priorCandidate: "تکراری (قبلاً در صف)",
  dncOrPipeline: "تماس نگیرید یا پایپ‌لاین",
  profileExcluded: "حذف توسط پروفایل",
  lowScore: "امتیاز زیر حداقل",
  hardReject: "رد قطعی شواهد",
  saveConflict: "تداخل هنگام ذخیره",
};

/** تعداد معتبر ذخیره‌شده برای سهمیهٔ کل همین نیاز. */
export function discoveryQuotaFromOutcome(
  outcome: JobOutcome | null | undefined,
  liveQueuedTotal?: number | null,
): DiscoveryQuotaSnapshot | null {
  if (!outcome?.requested || outcome.requested <= 0) return null;
  const requested = outcome.requested;
  const tel = outcome.telemetry;
  if (tel && typeof tel.gap === "number") {
    const queuedTotal = Math.max(0, requested - tel.gap);
    return {
      requested,
      queuedTotal,
      gap: Math.max(0, tel.gap),
      savedThisRun: tel.savedThisRun ?? outcome.saved ?? null,
      quotaTrusted: true,
    };
  }
  if (tel?.savedThisRun != null) {
    const saved = tel.savedThisRun;
    return {
      requested,
      queuedTotal: saved,
      gap: Math.max(0, requested - saved),
      savedThisRun: saved,
      quotaTrusted: true,
    };
  }
  if (liveQueuedTotal != null && liveQueuedTotal >= 0 && outcome.saved != null) {
    return {
      requested,
      queuedTotal: outcome.saved,
      gap: Math.max(0, requested - outcome.saved),
      savedThisRun: outcome.saved,
      quotaTrusted: true,
    };
  }
  const queuedGuess = outcome.saved ?? 0;
  return {
    requested,
    queuedTotal: queuedGuess,
    gap: Math.max(0, requested - queuedGuess),
    savedThisRun: outcome.saved ?? null,
    quotaTrusted: false,
  };
}

export function discoveryQuotaFromJob(
  job: ShortageProgressView,
  liveQueuedTotal?: number | null,
): DiscoveryQuotaSnapshot | null {
  const progress = job.progress
    ? job.progress.stages
      ? normalizeProgress(job.progress)
      : job.progress
    : null;
  const fromOutcome = discoveryQuotaFromOutcome(progress?.outcome, liveQueuedTotal);
  if (fromOutcome) return fromOutcome;

  const requested = progress?.outcome?.requested ?? progress?.counts.requested;
  if (requested == null || requested <= 0) return null;
  if (progress?.outcome?.saved != null) {
    const saved = progress.outcome.saved;
    return {
      requested,
      queuedTotal: saved,
      gap: Math.max(0, requested - saved),
      savedThisRun: saved,
      quotaTrusted: true,
    };
  }
  const saved = progress?.outcome?.saved ?? progress?.counts.saved;
  if (saved == null) return null;
  return {
    requested,
    queuedTotal: saved,
    gap: Math.max(0, requested - saved),
    savedThisRun: saved,
    quotaTrusted: false,
  };
}

export function discoveryOutcomeFull(job: ShortageJobView, liveQueuedTotal?: number | null): boolean {
  const q = discoveryQuotaFromJob(job, liveQueuedTotal);
  if (!q) return job.status === "done" && !job.partialRun;
  return q.gap <= 0 && job.status === "done" && !job.partialRun;
}

/** آیا این اجرا گزارش کمبود/توقف دارد (نه لزوماً باز کردن خودکار مودال). */
export function discoveryHasShortageReport(job: ShortageJobView, liveQueuedTotal?: number | null): boolean {
  if (job.status === "cancelled" || job.status === "failed") return true;
  if (job.partialRun) return true;
  if (job.status !== "done") return false;
  const q = discoveryQuotaFromJob(job, liveQueuedTotal);
  if (!q) return false;
  if (q.gap > 0) return true;
  const prog = readJobProgress(job);
  const outcome = prog?.outcome ?? job.progress?.outcome;
  if (outcome?.quotaMet === true && outcome.supplementalAnalysisIncomplete) return false;
  const stop = outcome?.stopCode ?? null;
  if (stop && stop !== "target_met") return true;
  return !!(outcome?.shortageReason);
}

export function shouldAutoOpenShortageModal(
  job: ShortageJobView,
  dismissedJobIds: ReadonlySet<number>,
  liveQueuedTotal?: number | null,
): boolean {
  if (dismissedJobIds.has(job.id)) return false;
  if (job.status === "running" || job.status === "queued" || job.status === "waiting_agent") return false;
  if (discoveryOutcomeFull(job, liveQueuedTotal)) return false;
  return discoveryHasShortageReport(job, liveQueuedTotal);
}

function resolveStopCode(job: ShortageJobView, outcome: JobOutcome | undefined): DiscoveryStopCode {
  if (job.status === "cancelled") return "cancelled";
  if (job.status === "failed") return "failed";
  if (job.partialRun) return "deadline";
  const c = outcome?.stopCode ?? null;
  if (c && c !== "target_met") return c as DiscoveryStopCode;
  if (outcome?.shortageReason) return "legacy_unknown";
  return "legacy_unknown";
}

export function discoveryStopNarrative(
  job: ShortageJobView,
  opts: { agentMode?: boolean; running?: boolean; liveQueuedTotal?: number | null } = {},
): DiscoveryStopNarrative {
  const prog = readJobProgress(job);
  const outcome = prog?.outcome ?? job.progress?.outcome;
  const quota = discoveryQuotaFromJob(job, opts.liveQueuedTotal);
  const stop = resolveStopCode(job, outcome);
  const saved = quota?.queuedTotal ?? 0;
  const requested = quota?.requested ?? outcome?.requested ?? 0;

  let base: {
    kind: DiscoveryShortageKind;
    headline: string;
    detail: string;
    hint: string | null;
  };

  switch (stop) {
    case "budget":
      base = {
        kind: "shortfall",
        headline: "محدودیت بودجهٔ تأییدشده",
        detail:
          `این اجرا با ${faNum(saved)} از ${faNum(requested)} تأمین‌کنندهٔ معتبر در صف متوقف شد، چون سقف بودجهٔ هوش مصنوعی که پیش از شروع پذیرفتید پر شد. این به معنای پایان جست‌وجو در وب نیست؛ فقط ادامهٔ خودکار ممکن نبود.`,
        hint: "می‌توانید پس از افزایش یا تأیید بودجهٔ جدید، تکمیل کسری را دوباره امتحان کنید.",
      };
      break;
    case "deadline":
    case "time_reserve":
      base = {
        kind: job.partialRun ? "partial_deadline" : "shortfall",
        headline: "محدودیت زمانی",
        detail: job.partialReason
          ? job.partialReason
          : `به‌خاطر مهلت کلی کشف، عملیات قبل از رسیدن به ${faNum(requested)} مورد تمام شد. ${faNum(saved)} مورد معتبر در صف مانده است.`,
        hint: saved > 0 ? "نتایج ذخیره‌شده حفظ شده‌اند؛ می‌توانید برای باقی‌مانده دوباره جست‌وجو کنید." : null,
      };
      break;
    case "search_credit":
      base = {
        kind: "shortfall",
        headline: "پایان اعتبار جست‌وجوی وب",
        detail: `سقف اعتبار جست‌وجوی وب در این بازه پر شد. ${faNum(saved)} از ${faNum(requested)} در صف است؛ ممکن است هنوز تأمین‌کنندهٔ دیگری در وب باشد که این اجرا به آن نرسید.`,
        hint: "پس از تأمین اعتبار، تکمیل کسری می‌تواند جست‌وجوی تازه مصرف کند.",
      };
      break;
    case "round_cap":
      base = {
        kind: "shortfall",
        headline: "پایان دورهای جست‌وجوی نسخهٔ قبلی",
        detail: `این اجرا پس از تعداد مشخصی تلاش متوقف شد. ${faNum(saved)} از ${faNum(requested)} سایت در صف است. ممکن است با ادامهٔ جست‌وجو سایت‌های بیشتری پیدا شود.`,
        hint: "با همان تنظیمات قبلی می‌توانید یک اجرای تکمیلی دیگر بزنید تا کسری باقی‌مانده پر شود.",
      };
      break;
    case "yield_collapsed":
    case "no_paths":
      base = {
        kind: saved === 0 ? "empty" : "shortfall",
        headline: stop === "yield_collapsed" ? "بازده پایین مسیرهای جست‌وجو" : "پایان مسیرهای امتحان‌نشده",
        detail:
          stop === "yield_collapsed"
            ? `چند دور پیاپی نتیجهٔ تازهٔ قابل‌ذخیره نداد. ${faNum(saved)} از ${faNum(requested)} در صف است.`
            : `عبارت یا صفحهٔ جدیدی برای ادامه نماند. ${faNum(saved)} از ${faNum(requested)} در صف است.`,
        hint: quota && quota.gap > 0 ? "ویرایش عبارت‌ها یا اجرای تکمیلی با همان snapshot قبلی ممکن است مسیر تازه بدهد." : null,
      };
      break;
    case "provider_error":
      base = {
        kind: "technical",
        headline: "خطای سرویس جست‌وجو",
        detail: `یکی از سرویس‌های جست‌وجو یا امتیازدهی مانع ادامه شد. ${faNum(saved)} از ${faNum(requested)} در صف است. این خطا با «کم بودن تأمین‌کننده در بازار» فرق دارد.`,
        hint: "پس از رفع خطا یا تعویض مدل، تکمیل کسری را امتحان کنید.",
      };
      break;
    case "save_error":
      base = {
        kind: "technical",
        headline: "خطای ذخیره‌سازی",
        detail: `بخشی از کاندیداهای واجد شرایط در پایگاه داده ذخیره نشد. ${faNum(saved)} از ${faNum(requested)} در صف است.`,
        hint: "اجرای تکمیلی ممکن است ذخیرهٔ باقی‌مانده را تکرار کند؛ قبل از شروع وضعیت صف را بررسی کنید.",
      };
      break;
    case "user_cancel":
    case "cancelled":
      base = {
        kind: "cancelled",
        headline: "لغو عملیات",
        detail:
          saved > 0
            ? `کشف توسط کاربر متوقف شد. ${faNum(saved)} مورد تا قبل از لغو در صف مانده است.`
            : "کشف قبل از ذخیرهٔ نتیجه لغو شد.",
        hint: null,
      };
      break;
    case "failed":
      base = {
        kind: "technical",
        headline: "خطای کامل اجرا",
        detail: "این اجرا با وضعیت ناموفق تمام شد. کمبود نسبت به هدف ممکن است به‌خاطر خطا باشد، نه فقط کمبود تأمین‌کننده.",
        hint: "لاگ عملیات را در جزئیات پنل ببینید و پس از رفع علت دوباره کشف بزنید.",
      };
      break;
    case "legacy_unknown":
    default: {
      const legacy = outcome?.shortageReason ?? prog?.adaptive?.stopMessage ?? null;
      base = {
        kind: saved === 0 ? "empty" : "shortfall",
        headline: "پایان اجرا با کسری یا دادهٔ ناقص",
        detail:
          legacy ??
          (quota && !quota.quotaTrusted
            ? `این اجرای قدیمی‌تر telemetry کامل ندارد؛ حداقل ${faNum(saved)} مورد در گزارش همین job ثبت شده از ${faNum(requested)} درخواستی. برای عدد تجمیعی دقیق صف را در فهرست نتایج ببینید.`
            : `به تعداد درخواستی نرسیدیم (${faNum(saved)} از ${faNum(requested)} در صف). علت دقیق توقف در telemetry این اجرا ثبت نشده است.`),
        hint: quota && quota.gap > 0 ? "می‌توانید با همان تنظیمات ذخیره‌شده در snapshot آن اجرا تکمیل کنید." : null,
      };
      break;
    }
  }

  if (saved === 0 && requested > 0 && stop !== "cancelled" && stop !== "failed") {
    base.kind = "empty";
    if (!outcome?.shortageReason && stop === "legacy_unknown") {
      base.detail = legacyEmptyDetail(outcome?.shortageReason, prog?.adaptive?.stopMessage);
    }
  }

  let canFillGap = false;
  let fillGapBlockReason: string | null = null;
  let fillGapCaution: string | null = null;
  if (opts.agentMode) fillGapBlockReason = "در حالت ایجنت کاربر، تکمیل خودکار از همین دکمه پشتیبانی نمی‌شود.";
  else if (opts.running) fillGapBlockReason = "یک کشف دیگر در حال اجراست.";
  else if (job.status === "cancelled" || job.status === "failed") fillGapBlockReason = "این اجرا ناموفق یا لغوشده است؛ ابتدا کشف تازه با تنظیمات روشن بزنید.";
  else if (!quota || quota.gap <= 0) fillGapBlockReason = "سهمیهٔ این نیاز از قبل پر شده است.";
  else {
    canFillGap = true;
    if (stop === "budget" || stop === "search_credit") {
      fillGapCaution = "این اجرا به‌خاطر بودجه یا اعتبار متوقف شد؛ پس از تأمین منابع دوباره تکمیل کسری را بزنید.";
    } else if (stop === "provider_error" || stop === "save_error") {
      fillGapCaution = "اگر خطا برطرف نشده باشد، اجرای بعدی ممکن است دوباره متوقف شود.";
    }
  }

  if (canFillGap) {
    base.hint = (base.hint ? `${base.hint} ` : "") + "ادامه ممکن است هزینه و اعتبار جست‌وجوی تازه مصرف کند.";
  }

  return { ...base, canFillGap, fillGapBlockReason, fillGapCaution };
}

function legacyEmptyDetail(shortage: string | null | undefined, stopMessage: string | null | undefined): string {
  return (
    shortage ??
    stopMessage ??
    "جست‌وجو به تأمین‌کنندهٔ معتبر واجد شرایط نرسید؛ عبارت‌ها یا معیارهای امتیازدهی را بازبینی کنید."
  );
}

export function discoveryCompletionPercent(quota: DiscoveryQuotaSnapshot): number {
  if (quota.requested <= 0) return 0;
  return Math.min(100, Math.round((quota.queuedTotal / quota.requested) * 100));
}

export interface DiscoveryOpsSummary {
  uniqueDomains?: number;
  searchPhrasesMain?: number;
  searchPhrasesSupplement?: number;
  searchPagesExtra?: number;
  duplicates?: number;
  rejects: { key: keyof DiscoveryRejectStats; label: string; count: number }[];
  qualified?: number;
  rawHits?: number;
}

/** فقط مقادیر telemetry واقعی — بدون صفر حدسی. */
export function discoveryOpsSummaryFromTelemetry(tel: DiscoveryRunTelemetry | null | undefined): DiscoveryOpsSummary {
  const rejects: DiscoveryOpsSummary["rejects"] = [];
  const r = tel?.reject ?? emptyDiscoveryRejectStats();
  for (const key of Object.keys(REJECT_LABELS) as (keyof DiscoveryRejectStats)[]) {
    const count = r[key];
    if (count > 0) rejects.push({ key, label: REJECT_LABELS[key], count });
  }
  const duplicates = (tel?.reject?.priorCandidate ?? 0) + (tel?.reject?.saveConflict ?? 0);
  const out: DiscoveryOpsSummary = { rejects };
  if (tel?.uniqueDomains != null) out.uniqueDomains = tel.uniqueDomains;
  if (tel?.searchPhrasesMain != null) out.searchPhrasesMain = tel.searchPhrasesMain;
  if (tel?.searchPhrasesSupplement != null && tel.searchPhrasesSupplement > 0) out.searchPhrasesSupplement = tel.searchPhrasesSupplement;
  if (tel?.searchPagesExtra != null && tel.searchPagesExtra > 0) out.searchPagesExtra = tel.searchPagesExtra;
  if (tel?.qualified != null) out.qualified = tel.qualified;
  if (tel?.rawHits != null) out.rawHits = tel.rawHits;
  if (duplicates > 0) out.duplicates = duplicates;
  return out;
}

export function discoveryPrimaryStopText(job: ShortageProgressView): string | null {
  const prog = readJobProgress(job);
  const adaptive = prog?.adaptive?.stopMessage;
  const shortage = prog?.outcome?.shortageReason;
  if (shortage) return shortage;
  if (adaptive) return adaptive;
  if (job.partialReason) return job.partialReason;
  return null;
}

/** علت کوتاه برای خط «… متوقف شد چون …» در کارت کشف */
function inlineStopReason(job: ShortageJobView, outcome: JobOutcome | undefined, stop: DiscoveryStopCode): string | null {
  switch (stop) {
    case "search_credit":
      return "سقف اعتبار جست‌وجوی وب پر شد";
    case "budget":
      return "سقف بودجهٔ هوش مصنوعی که پیش از شروع پذیرفتید پر شد";
    case "deadline":
    case "time_reserve":
      return "مهلت کلی کشف تمام شد";
    case "round_cap":
      return "به سقف دورهای جست‌وجوی تکمیلی رسیدیم";
    case "yield_collapsed":
      return "چند دور پیاپی نتیجهٔ تازهٔ قابل‌ذخیره نیاورد";
    case "no_paths":
      return "عبارت یا صفحهٔ جدیدی برای ادامه نماند";
    case "provider_error":
      return "یکی از سرویس‌های جست‌وجو خطا داد";
    case "save_error":
      return "ذخیرهٔ بخشی از کاندیداها ناموفق بود";
    case "cancelled":
    case "user_cancel":
      return "کشف توسط کاربر متوقف شد";
    case "failed":
      return "اجرای کشف با خطا تمام شد";
    case "target_met":
      return null;
    case "legacy_unknown":
    default: {
      const legacy = outcome?.shortageReason ?? readJobProgress(job)?.adaptive?.stopMessage ?? discoveryPrimaryStopText(job);
      if (!legacy) return null;
      return legacy.split("؛")[0]!.replace(/\.$/, "").trim();
    }
  }
}

/** یک خط برای `<summary>` کارت هشدار کشف — علت توقف حتی وقتی جزئیات بسته است دیده می‌شود. */
export function discoveryInlineStopSummary(job: ShortageJobView, liveQueuedTotal?: number | null): string | null {
  const quota = discoveryQuotaFromJob(job, liveQueuedTotal);
  if (!quota || quota.gap <= 0) return null;
  const prog = readJobProgress(job);
  const outcome = prog?.outcome ?? job.progress?.outcome;
  const reason = inlineStopReason(job, outcome, resolveStopCode(job, outcome));
  const { queuedTotal: saved, requested, gap } = quota;
  const base = `${faNum(saved)} سایت از ${faNum(requested)} ذخیره شد. جست‌وجو برای ${faNum(gap)} سایت دیگر متوقف شد`;
  return reason ? `${base} چون ${reason}.` : `${base}.`;
}