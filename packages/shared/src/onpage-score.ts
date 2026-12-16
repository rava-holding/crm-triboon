import type { SeoAnalysisReport } from "./seo-analysis";
import { scoreInternal } from "./seo-discovery-scores";
import type { OnPageProviderRuns, OnPageScoreDetail } from "./onpage-providers";
import { ONPAGE_TOOL_IDS } from "./onpage-providers";

const clamp01 = (n: number) => Math.max(0, Math.min(1, Math.round(n * 100) / 100));

/** امتیاز On-page مستقل با پوشش ابزارها — بدون صفر برای دادهٔ ناموجود */
export function computeOnPageScoreDetail(
  report: Pick<SeoAnalysisReport, "internal" | "multiPage">,
  providers?: OnPageProviderRuns,
): OnPageScoreDetail {
  const score = scoreInternal(report as SeoAnalysisReport);
  const active = ONPAGE_TOOL_IDS.filter((id) => {
    const r = providers?.[id];
    return r && r.state !== "skipped" && r.state !== "pending";
  });
  const ok = active.filter((id) => providers?.[id]?.state === "completed").length;
  const partial = active.filter((id) => providers?.[id]?.state === "partial").length;
  const coverage = active.length ? clamp01((ok + partial * 0.5) / active.length) : 0;

  const documented = [
    report.internal?.title?.kind === "documented",
    report.internal?.metaDescription?.kind === "documented",
    report.internal?.headings?.kind === "documented",
  ].filter(Boolean).length;
  const confidence = documented >= 2 ? clamp01(0.5 + coverage * 0.5) : clamp01(documented / 3 * 0.4 + coverage * 0.3);

  let note: string | undefined;
  if (score == null) note = "دادهٔ کافی برای امتیاز On-page نیست";
  else if (coverage < 0.5) note = "پوشش ابزارهای On-page ناقص است؛ امتیاز با احتیاط";
  else if (partial > 0) note = "برخی ابزارها با وضعیت جزئی";

  return { score, coverage, confidence, note };
}