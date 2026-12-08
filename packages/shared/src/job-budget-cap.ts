/** سقف دلاری job برای دروازهٔ بودجه — مجوز صریح کاربر بر ضریب برآورد اولویت دارد. */

export interface DiscoveryJobEstimateShape {
  usdMax?: number;
  usdTypical?: number;
  /** مقدار دلاری که کاربر در مودال تأیید کرده است */
  acceptedUsd?: number;
}

/** ضریب قدیمی runner وقتی فقط usdMax در estimate باشد */
export const LEGACY_JOB_BUDGET_SLACK = 1.5;

export function resolveJobBudgetCapUsd(estimate: DiscoveryJobEstimateShape | null | undefined): number {
  const accepted = Number(estimate?.acceptedUsd);
  if (Number.isFinite(accepted) && accepted > 0) return accepted;
  const usdMax = Number(estimate?.usdMax);
  if (Number.isFinite(usdMax) && usdMax > 0) return usdMax * LEGACY_JOB_BUDGET_SLACK;
  return 0;
}

/** هنگام ذخیرهٔ estimate پس از تأیید کاربر */
export function mergeAcceptedUsdIntoEstimate<T extends DiscoveryJobEstimateShape>(
  estimate: T,
  acceptedUsd: number | null | undefined,
): T & { acceptedUsd?: number } {
  if (acceptedUsd == null || !Number.isFinite(acceptedUsd) || acceptedUsd <= 0) return estimate;
  return { ...estimate, acceptedUsd };
}