/** کلیدهای تنظیمات بودجهٔ پولی — فقط مدیریت؛ کاربر عادی نمی‌تواند دور بزند. */
export const PAID_BUDGET_SETTING_KEYS = {
  paidOperationsEnabled: "discovery.paidOperationsEnabled",
  usdPerSearchCredit: "discovery.usdPerSearchCredit",
  dailySearchUsdCap: "discovery.dailySearchUsdCap",
  enrichmentMaxUsdPerCandidate: "discovery.enrichmentMaxUsdPerCandidate",
} as const;

export interface PaidBudgetPolicy {
  /** روشن‌کردن مسیر enrichment/کشف پولی پس از تعرفه — پیش‌فرض خاموش */
  paidOperationsEnabled: boolean;
  /** دلار به‌ازای هر اعتبار جست‌وجو (Serper/SerpAPI/CSE)؛ null = تعرفه نامشخص */
  usdPerSearchCredit: number | null;
  dailySearchUsdCap: number;
  enrichmentMaxUsdPerCandidate: number;
  searchCreditCap: number;
}

export function parseUsdPerSearchCredit(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 1e6) / 1e6;
}

export function parsePaidBudgetPolicy(input: {
  paidOperationsEnabled?: boolean;
  usdPerSearchCredit?: unknown;
  dailySearchUsdCap?: number;
  enrichmentMaxUsdPerCandidate?: number;
  searchCreditCap?: number;
}): PaidBudgetPolicy {
  return {
    paidOperationsEnabled: input.paidOperationsEnabled === true,
    usdPerSearchCredit: parseUsdPerSearchCredit(input.usdPerSearchCredit),
    dailySearchUsdCap: Math.max(0, Number(input.dailySearchUsdCap) || 0),
    enrichmentMaxUsdPerCandidate: Math.max(0, Number(input.enrichmentMaxUsdPerCandidate) || 0),
    searchCreditCap: Math.max(0, Math.floor(Number(input.searchCreditCap) || 0)),
  };
}

/** تعرفهٔ جست‌وجو برای سقف دلاری مشخص است؟ */
export function searchTariffReady(policy: PaidBudgetPolicy): boolean {
  return policy.usdPerSearchCredit != null && policy.usdPerSearchCredit > 0;
}

export function estimateSearchUsd(credits: number, policy: PaidBudgetPolicy): number | null {
  if (credits <= 0) return 0;
  if (!searchTariffReady(policy)) return null;
  return credits * policy.usdPerSearchCredit!;
}

/** مسیر پولی enrichment: پرچم انتشار + تعریف admin + تعرفه */
export function enrichmentPaidPathAllowed(
  policy: PaidBudgetPolicy,
  executionFlagEnabled: boolean,
): boolean {
  return executionFlagEnabled && policy.paidOperationsEnabled && searchTariffReady(policy);
}

/** وقتی تعرفهٔ جست‌وجو نامشخص است، مصرف اعتباری مجاز نیست (معادل رایگان نیست). */
export function paidSearchBlockedWithoutTariff(policy: PaidBudgetPolicy, credits: number): boolean {
  return credits > 0 && !searchTariffReady(policy) && policy.paidOperationsEnabled;
}

/** سقف مثبت per-candidate روی مبلغ درخواستی اعمال می‌شود؛ صفر یعنی فقط سقف همان مجوز. */
export function clampEnrichmentMaxUsd(requested: number | null, cap: number): number | null {
  if (!(cap > 0)) return requested;
  if (requested == null || !Number.isFinite(requested)) return cap;
  return Math.min(Math.max(0, requested), cap);
}