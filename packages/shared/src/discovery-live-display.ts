import { type JobProgress, normalizeProgress } from "./progress";

/** شمارندهٔ واحد رادار و تیکر: یکتای یافت‌شده در کل اجرای جاری (بدون صفر شدن با fresh=0). */
export function discoverySupplyMetrics(p: JobProgress): {
  uniqueFound: number;
  saved: number | undefined;
  requested: number | undefined;
} {
  const norm = normalizeProgress(p);
  const c = norm.counts;
  const saved = c.saved ?? p.outcome?.saved;
  const requested = c.requested ?? p.outcome?.requested;
  const found = c.found ?? 0;
  const fresh = c.fresh ?? 0;
  const ranked = c.ranked ?? 0;
  const savedN = saved ?? 0;
  const uniqueFound = Math.max(found, fresh, ranked, savedN);
  return {
    uniqueFound,
    saved: saved ?? undefined,
    requested: requested ?? undefined,
  };
}

export function discoveryRadarLabel(_p: JobProgress): string {
  return "یافت‌شده";
}

/** پیشرفت نسبت به سقف درخواستی؛ بیش از ۱۰۰٪ برای حلقه clamp می‌شود. */
export function discoveryTargetFraction(p: JobProgress): number | null {
  const { uniqueFound, requested } = discoverySupplyMetrics(p);
  if (requested == null || requested <= 0) return null;
  return Math.min(1, uniqueFound / requested);
}