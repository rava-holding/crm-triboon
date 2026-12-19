import type { BreakdownItem } from "./scoring";
import type { CandidateOrigin } from "./progress";

export type DiscoveryRelevanceInput = {
  score: number;
  breakdown?: BreakdownItem[] | null;
  profile?: { status: string } | null;
  evidenceReview?: { status: "strong" | "partial" | "needs_review" } | null;
};

/** آیا کاندید کشف شواهد ساختاریافتهٔ ارتباط با نیاز دارد (بدون تکیه بر متن aiReason). */
export function hasDiscoveryNeedEvidence(c: DiscoveryRelevanceInput): boolean {
  if (c.profile?.status === "pending") return true;
  if (c.score > 0) return true;
  const bd = c.breakdown;
  if (bd?.length) {
    for (const b of bd) {
      if (b.skipped) continue;
      if (b.points > 0) return true;
      if (b.kind === "product_match" && b.value != null && b.value > 0) return true;
    }
  }
  const ev = c.evidenceReview?.status;
  if (ev === "strong" || ev === "partial") return true;
  return false;
}

export function discoveryOriginSortTier(origin: CandidateOrigin | undefined): number {
  if (origin === "this_run_web") return 0;
  if (origin === "prior_run") return 1;
  if (origin === "internal") return 2;
  return 1;
}

export const DISCOVERY_ORIGIN_FILTER_LABEL: Record<CandidateOrigin, string> = {
  this_run_web: "تازه",
  prior_run: "کشف قبلی",
  internal: "داخلی CRM",
};

export const DISCOVERY_ORIGIN_FILTER_HINT: Record<CandidateOrigin, string> = {
  this_run_web: "نتایج همین اجرای کشف از وب",
  prior_run: "نتایج کشف‌های قبلی همین نیاز",
  internal: "تأمین‌کنندگان داخلی CRM سهمیهٔ نتایج وب این کشف را پر نمی‌کنند؛ برای پیشنهاد از پایگاه خودتان است.",
};

export const DISCOVERY_ORIGIN_CARD_LABEL: Record<CandidateOrigin, string> = {
  this_run_web: "تازه کشف‌شده",
  prior_run: "کشف قبلی",
  internal: "داخلی CRM",
};

/** کارت‌های مرتبط با CRM در لیست کشف: داخلی، منبع history، یا تأمین‌کنندهٔ موجود در کاتالوگ. */
export function isDiscoveryCrmCard(input: {
  kind: DiscoverySortable["kind"] | "hidden";
  origin?: CandidateOrigin;
  existingSupplier?: boolean;
}): boolean {
  return input.kind === "internal" || input.origin === "internal" || !!input.existingSupplier;
}

export type DiscoverySortable = {
  kind: "internal" | "web" | "added" | "rejected";
  score: number;
  origin?: CandidateOrigin;
};

/** ردشده آخر؛ سپس افزوده‌شده به پایپ‌لاین؛ در بین بقیه: تازه → کشف قبلی → داخلی؛ داخل هر گروه score نزولی. */
export function compareDiscoveryListItems(a: DiscoverySortable, b: DiscoverySortable): number {
  const rejA = a.kind === "rejected";
  const rejB = b.kind === "rejected";
  if (rejA !== rejB) return rejA ? 1 : -1;
  const addA = a.kind === "added";
  const addB = b.kind === "added";
  if (addA !== addB) return addA ? 1 : -1;
  const tierA = discoveryOriginSortTier(a.origin);
  const tierB = discoveryOriginSortTier(b.origin);
  if (tierA !== tierB) return tierA - tierB;
  return b.score - a.score;
}