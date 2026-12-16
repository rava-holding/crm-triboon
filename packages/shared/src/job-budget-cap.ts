/** سقف دلاری job برای دروازهٔ بودجه — مجوز صریح کاربر بر ضریب برآورد اولویت دارد. */

export interface DiscoveryJobEstimateShape {
  usdMax?: number;
  usdTypical?: number;
  /** مقدار دلاری که کاربر در مودال تأیید کرده است */
  acceptedUsd?: number;
  /** سقف عملیاتی job (مثلاً رزرو جست‌وجو در کشف هوشمند) — اگر نباشد از acceptedUsd استفاده می‌شود */
  budgetCapUsd?: number;
  analysisMode?: string;
}

/** ضریب قدیمی runner وقتی فقط usdMax در estimate باشد */
export const LEGACY_JOB_BUDGET_SLACK = 1.5;

export function resolveJobBudgetCapUsd(estimate: DiscoveryJobEstimateShape | null | undefined): number {
  const explicit = Number(estimate?.budgetCapUsd);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const accepted = Number(estimate?.acceptedUsd);
  const usdMax = Number(estimate?.usdMax);
  const smart = estimate?.analysisMode === "smart";
  if (smart && Number.isFinite(accepted) && accepted > 0 && Number.isFinite(usdMax) && usdMax > accepted) {
    return usdMax;
  }
  if (Number.isFinite(accepted) && accepted > 0) return accepted;
  if (Number.isFinite(usdMax) && usdMax > 0) return usdMax * LEGACY_JOB_BUDGET_SLACK;
  return 0;
}

/** سقف بودجهٔ job برای کشف هوشمند باید رزرو جست‌وجو را پوشش دهد. */
export function discoveryJobBudgetCapUsd(
  estimate: DiscoveryJobEstimateShape | null | undefined,
  acceptedUsd?: number | null,
): number {
  const typical = Number(estimate?.usdTypical);
  const max = Number(estimate?.usdMax);
  const accepted = acceptedUsd ?? Number(estimate?.acceptedUsd);
  const floor = Number.isFinite(typical) && typical > 0 ? typical : 0;
  const user = Number.isFinite(accepted) && accepted > 0 ? accepted : floor;
  let cap = Math.max(user, floor);
  if (estimate?.analysisMode === "smart" && Number.isFinite(max) && max > cap) cap = max;
  return Math.round(cap * 1e4) / 1e4;
}

/** هنگام ذخیرهٔ estimate پس از تأیید کاربر */
export function mergeAcceptedUsdIntoEstimate<T extends DiscoveryJobEstimateShape>(
  estimate: T,
  acceptedUsd: number | null | undefined,
): T & { acceptedUsd?: number } {
  if (acceptedUsd == null || !Number.isFinite(acceptedUsd) || acceptedUsd <= 0) return estimate;
  return { ...estimate, acceptedUsd };
}