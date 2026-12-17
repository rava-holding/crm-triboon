import { limitedByMissingScores, offpageCoverageIsMateriallyIncomplete, offpageScanEffectiveStatus } from "./offpage-outcome";
import type { CandidateEnrichmentState } from "./candidate-enrichment";
import type { SeoFacts } from "./scoring";

export type OffpageSeoUiTone =
  | "grey"
  | "blue"
  | "yellow"
  | "green-light"
  | "green-deep"
  | "orange"
  | "red";

export type OffpageSeoUiState = {
  tone: OffpageSeoUiTone;
  headline: string;
  operation: string;
  quality: string;
};

/** وضعیت عملیات (رنگ) جدا از کیفیت گزارش — برای کارت سئوی خارجی. */
export function offpageSeoUiState(
  facts?: SeoFacts | null,
  seoNote?: string | null,
  seoSections?: CandidateEnrichmentState["sections"],
): OffpageSeoUiState {
  const scanRaw = facts?.scan;
  const scan = scanRaw
    ? { ...scanRaw, status: offpageScanEffectiveStatus(facts, seoSections) ?? scanRaw.status }
    : scanRaw;
  const c = facts?.coverage;
  const hasEvidence = !!(facts?.samples?.length || (facts?.referringHosts ?? 0) > 0 || (facts?.reportageHosts ?? 0) > 0);
  const materiallyIncomplete = offpageCoverageIsMateriallyIncomplete(c);
  const searchFailed = !!(c && c.queries > 0 && materiallyIncomplete && !hasEvidence);
  const zeroVerified = (scan?.status === "done" || scan?.status === "partial") && !hasEvidence
    && c && c.queries > 0 && !materiallyIncomplete;

  if (!scan && !facts && !seoNote) {
    return { tone: "grey", headline: "در انتظار بررسی", operation: "queued", quality: "none" };
  }
  if (scan?.status === "running") {
    return { tone: "blue", headline: "در حال بررسی", operation: "running", quality: hasEvidence ? "partial" : "pending" };
  }
  if (scan?.status === "queued" || scan?.retryAt) {
    return { tone: "grey", headline: scan.retryAt ? "در انتظار تلاش مجدد" : "در صف بررسی", operation: "queued", quality: hasEvidence ? "stale" : "none" };
  }
  if (scan?.status === "failed") {
    return { tone: "red", headline: "بررسی ناموفق", operation: "failed", quality: "search_failed" };
  }
  if (scan?.status === "partial" && facts?.offpageProviders?.serper_search?.state === "failed") {
    return { tone: "orange", headline: "اعتبار دامنه موجود است · بررسی لینک ناقص", operation: "partial", quality: "usable_limited" };
  }
  if (searchFailed) {
    return { tone: "red", headline: "جست‌وجو ناموفق", operation: "failed", quality: "search_failed" };
  }
  if (scan?.status === "partial") {
    if (limitedByMissingScores(facts)) return { tone: "yellow", headline: "بررسی شد · برخی امتیازها موجود نیست", operation: "partial", quality: "usable_limited" };
    return hasEvidence
      ? { tone: "yellow", headline: "شواهد موجود است · بررسی ناقص", operation: "partial", quality: "usable_limited" }
      : { tone: "orange", headline: "اطلاعات ناکافی", operation: "partial", quality: "insufficient" };
  }
  if (zeroVerified) {
    return {
      tone: "yellow",
      headline: "بررسی انجام شد · لینکی تأیید نشد",
      operation: scan?.status ?? "done",
      quality: "zero_verified",
    };
  }
  const deepDone = hasEvidence && scan?.deep && scan.status === "done" && c && !c.partial && (c.pages ?? 0) >= 8;
  if (deepDone) {
    return { tone: "green-deep", headline: "تحلیل عمیق تکمیل شد", operation: "done", quality: "deep_ok" };
  }
  if ((c?.partial && materiallyIncomplete) || (seoNote && materiallyIncomplete)) {
    if (hasEvidence) {
      return { tone: "yellow", headline: "بررسی انجام شد · پوشش محدود", operation: "partial", quality: "usable_limited" };
    }
    return { tone: "orange", headline: "اطلاعات ناکافی", operation: "partial", quality: "insufficient" };
  }
  if (scan?.status === "done" || hasEvidence) {
    return {
      tone: hasEvidence ? (scan?.deep ? "green-deep" : "green-light") : "yellow",
      headline: hasEvidence
        ? (scan?.deep ? "تحلیل عمیق تکمیل شد" : "بررسی انجام شد")
        : "بررسی انجام شد · لینکی تأیید نشد",
      operation: "done",
      quality: hasEvidence ? "ok" : "zero_verified",
    };
  }
  return { tone: "orange", headline: "نیازمند تلاش مجدد", operation: "unknown", quality: "insufficient" };
}