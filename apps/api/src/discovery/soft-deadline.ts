import type { JobProgress } from "@triboon/shared";

/** مهلت نرم اولیه (همان ۸ دقیقهٔ قبلی). */
export const JOB_DEADLINE_SOFT_MS = 8 * 60_000;
/** سقف ایمنی کل از شروع job؛ تمدیدها از این عبور نمی‌کنند. */
export const JOB_DEADLINE_HARD_CAP_MS = 12 * 60_000;
/** مهلت نرم/سخت بلندتر برای حالت تحلیل حرفه‌ای */
export const PROFESSIONAL_JOB_DEADLINE_SOFT_MS = 10 * 60_000;
export const PROFESSIONAL_JOB_DEADLINE_HARD_CAP_MS = 16 * 60_000;
/** هر تمدید کنترل‌شده. */
export const JOB_DEADLINE_EXTENSION_MS = 90_000;
export const JOB_DEADLINE_MAX_EXTENSIONS = 3;
/** بدون پیشرفت در progress این مدت، تمدید داده نمی‌شود. */
export const JOB_DEADLINE_STALE_PROGRESS_MS = 50_000;

export const jobDeadlineSoftMs = () => Number(process.env.JOB_DEADLINE_MS ?? JOB_DEADLINE_SOFT_MS);
export const jobDeadlineHardCapMs = () => Number(process.env.JOB_DEADLINE_HARD_CAP_MS ?? JOB_DEADLINE_HARD_CAP_MS);
export const jobDeadlineExtensionMs = () => Number(process.env.JOB_DEADLINE_EXTENSION_MS ?? JOB_DEADLINE_EXTENSION_MS);
export const jobDeadlineMaxExtensions = () => Number(process.env.JOB_DEADLINE_MAX_EXTENSIONS ?? JOB_DEADLINE_MAX_EXTENSIONS);

export type SoftDeadlineDecision =
  | { action: "extend"; extensionMs: number; reason: string }
  | { action: "stop"; reason: string };

export function progressSnapshotForDeadline(p: JobProgress | null | undefined) {
  if (!p) return { saved: 0, requested: 0, lastProgressAt: 0 };
  const saved = p.outcome?.saved ?? p.counts.saved ?? 0;
  const requested = p.outcome?.requested ?? p.counts.requested ?? 0;
  return { saved, requested, lastProgressAt: p.updatedAt ?? p.startedAt ?? 0 };
}

/** آیا با توجه به پیشرفت و بودجه، یک تمدید محدود مجاز است؟ */
export function evaluateSoftDeadline(opts: {
  startedAt: number;
  currentEndsAt: number;
  extensionsUsed: number;
  lastProgressAt: number;
  saved: number;
  requested: number;
  budgetOk: boolean;
  now?: number;
}): SoftDeadlineDecision {
  const now = opts.now ?? Date.now();
  const hardCapAt = opts.startedAt + jobDeadlineHardCapMs();
  const maxExt = jobDeadlineMaxExtensions();
  const extMs = jobDeadlineExtensionMs();
  const staleMs = JOB_DEADLINE_STALE_PROGRESS_MS;

  const progressStale = opts.lastProgressAt > 0 && now - opts.lastProgressAt > staleMs;
  const quotaOpen = opts.requested > 0 && opts.saved < opts.requested;
  const hasProgress = opts.lastProgressAt > opts.startedAt + 5_000;

  if (opts.extensionsUsed >= maxExt) {
    return { action: "stop", reason: "سقف تمدید کنترل‌شدهٔ مهلت کشف" };
  }
  if (now >= hardCapAt) {
    return { action: "stop", reason: "مهلت ایمنی کل کشف" };
  }
  if (!opts.budgetOk) {
    return { action: "stop", reason: "بودجهٔ تأییدشدهٔ این کشف" };
  }
  if (progressStale && !quotaOpen) {
    return { action: "stop", reason: "توقف پیشرفت کشف" };
  }
  if (!hasProgress && quotaOpen) {
    return { action: "stop", reason: "زمان کشف تمام شد (بیش از ۸ دقیقه)" };
  }
  const reason = quotaOpen
    ? `سهمیه هنوز کامل نشده (${opts.saved} از ${opts.requested}) و پیشرفت اخیر وجود دارد`
    : "تحلیل یا ذخیرهٔ جزئی در حال انجام است";
  const extensionMs = Math.min(extMs, hardCapAt - opts.currentEndsAt);
  if (extensionMs <= 0) {
    return { action: "stop", reason: "مهلت ایمنی کل کشف" };
  }
  return { action: "extend", extensionMs, reason };
}

type SoftHandler = () => void | Promise<void>;

/** زمان‌بندی مهلت نرم با امکان تمدید کنترل‌شده. */
export class JobSoftDeadline {
  private endsAt: number;
  private extensionsUsed = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly hardCapAt: number;

  constructor(
    readonly startedAt: number,
    private readonly onSoft: SoftHandler,
    softBudgetMs = jobDeadlineSoftMs(),
    hardCapMs = jobDeadlineHardCapMs(),
  ) {
    this.endsAt = startedAt + softBudgetMs;
    this.hardCapAt = startedAt + hardCapMs;
  }

  /** مدت مجاز از شروع تا پایان فعلی (برای hasTimeForSupplementRound). */
  budgetMsFromStart(): number {
    return this.endsAt - this.startedAt;
  }

  remainingMs(): number {
    return Math.max(0, this.endsAt - Date.now());
  }

  extensions(): number {
    return this.extensionsUsed;
  }

  endsAtMs(): number {
    return this.endsAt;
  }

  arm() {
    this.clearTimer();
    const wait = this.endsAt - Date.now();
    if (wait <= 0) {
      void Promise.resolve(this.onSoft()).catch(() => undefined);
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void Promise.resolve(this.onSoft()).catch(() => undefined);
    }, wait);
    this.timer.unref?.();
  }

  extend(extensionMs: number) {
    this.extensionsUsed += 1;
    this.endsAt = Math.min(this.endsAt + extensionMs, this.hardCapAt);
    this.arm();
  }

  dispose() {
    this.clearTimer();
  }

  private clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}