import { offpageScanEffectiveStatus } from "./offpage-outcome";
import type { SeoFacts } from "./scoring";

/** وضعیت بررسی بک‌لینک/رپورتاژ در کشف (قرارداد facts؛ سازگار با رکوردهای قدیمی بدون فیلد). */
export type SeoActivityStatus =
  | "never_queued"
  | "queued"
  | "budget_skipped"
  | "cancelled"
  | "failed"
  | "completed_no_evidence"
  | "completed_with_evidence";

/** وضعیت تحلیل تکمیلی سئو (on-page، تکنیکال، گوگل، …). */
export type SeoInsightsStatus =
  | "never_queued"
  | "queued"
  | "budget_skipped"
  | "cancelled"
  | "partial"
  | "failed"
  | "completed_no_evidence"
  | "completed_with_evidence";

function completedFromSeo(seo: SeoFacts | null | undefined): SeoActivityStatus {
  const n = seo?.referringHosts ?? 0;
  const r = seo?.reportageHosts ?? 0;
  const samples = seo?.samples?.length ?? 0;
  return n || r || samples ? "completed_with_evidence" : "completed_no_evidence";
}

export function seoActivityStatusFromLegacy(f: {
  seoActivityStatus?: SeoActivityStatus | null;
  seo?: SeoFacts | null;
  seoNote?: string | null;
}): SeoActivityStatus {
  const seo = f.seo;
  const status = offpageScanEffectiveStatus(seo);
  if (status === "queued" || status === "running") return "queued";
  if (status === "partial" || status === "failed") return "failed";
  if (f.seoActivityStatus === "failed" && status === "done") {
    return completedFromSeo(seo);
  }
  if (f.seoActivityStatus) return f.seoActivityStatus;
  if (seo) return completedFromSeo(seo);
  if (!f.seoNote) return "never_queued";
  if (/بودجهٔ زمانی مرحله/.test(f.seoNote)) return "budget_skipped";
  if (/لغو/.test(f.seoNote)) return "cancelled";
  if (/موقتاً/.test(f.seoNote)) return "failed";
  return "failed";
}

export function deriveSeoInsightsStatus(report: import("./seo-analysis").SeoAnalysisReport | null | undefined, note?: string | null): SeoInsightsStatus {
  if (report?.status === "error") return "failed";
  if (note && /بودجهٔ زمانی/.test(note)) return "budget_skipped";
  if (note && /لغو/.test(note)) return "cancelled";
  if (!report && !note) return "never_queued";
  if (report?.status === "partial") return "partial";
  if (report?.status === "ok") {
    const kw = report.google?.keywords ?? [];
    const unchecked = kw.some((k) => k.outcome === "unchecked");
    const hasInternal = report.internal?.title?.value != null || (report.technologies?.value?.length ?? 0) > 0;
    const extDoc = (report.external?.documented?.length ?? 0) + (report.external?.inferred?.length ?? 0);
    if (unchecked) return "partial";
    if (extDoc > 0 || (report.external?.referringHosts?.value ?? 0) > 0) return "completed_with_evidence";
    if (hasInternal) return "completed_no_evidence";
    return "completed_no_evidence";
  }
  if (note) return "failed";
  return "never_queued";
}