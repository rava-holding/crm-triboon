import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import {
  enrichmentSectionsForSeoParts,
  hasOffpageReviewCompleted,
  offpageExternalSeoSettled,
  offpageScanNeedsUserRetry,
  SEO_ANALYSIS_PARTS,
  type CompanyProfileDto,
  type CandidateEnrichmentState,
  type SeoAnalysisPart,
  type SeoFacts,
} from "@triboon/shared";
import { api } from "../lib/api";
import type { RunDto } from "./SeoAnalysisDialog";

type Toast = (message: string, tone: "danger" | "warning") => void;
export type Sections = CandidateEnrichmentState["sections"];

export function sectionIssue(r?: Sections[keyof Sections]) {
  if (!r) return false;
  return r.status === "failed" || (r.status === "skipped" && !r.fromCache) ||
    (r.status === "done" && (!!r.error && !r.fromCache || !!r.completeness && r.completeness !== "complete"));
}

export function retryParts(state: Sections = {}, seoFacts?: SeoFacts | null) {
  return SEO_ANALYSIS_PARTS.filter(part => {
    const rows = enrichmentSectionsForSeoParts([part]).map(id => state[id]);
    if (rows.some(r => r?.status === "running" || r?.status === "queued")) return false;
    if (part === "off_page" && offpageExternalSeoSettled(seoFacts)) {
      return rows.some(r => r?.status === "failed");
    }
    const complete = (r: typeof rows[number]) => r?.status === "done" || (r?.status === "skipped" && r.fromCache);
    return rows.some(sectionIssue) || (rows.some(complete) && rows.some(r => !complete(r)));
  });
}

const SEO_PART_LABEL: Record<SeoAnalysisPart, string> = {
  off_page: "خارجی",
  on_page: "داخلی",
  technical: "تکنیکال",
};

export type SeoBulkSlice = {
  seoSections?: Sections;
  seoFacts?: SeoFacts | null;
};

/** آیا این کاندید برای تحلیل گروهی سئو واجد شرایط است (انجام‌نشده یا ناقص، نه در حال اجرا). */
export function bulkSeoAttentionHint(web: SeoBulkSlice): string | null {
  const sections = web.seoSections ?? {};
  const scanSt = web.seoFacts?.scan?.status;
  if (scanSt === "queued" || scanSt === "running") return null;
  if (Object.values(sections).some((r) => r?.status === "running" || r?.status === "queued")) return null;

  const problems = retryParts(sections);
  if (problems.length) return problems.map((p) => SEO_PART_LABEL[p]).join(" و ") + " ناقص";
  if (offpageScanNeedsUserRetry(web.seoFacts?.scan, web.seoFacts?.coverage)) return "سئوی خارجی ناقص";

  const missing: string[] = [];
  for (const part of SEO_ANALYSIS_PARTS) {
    if (
      part === "off_page" &&
      hasOffpageReviewCompleted(web.seoFacts) &&
      !offpageScanNeedsUserRetry(web.seoFacts?.scan, web.seoFacts?.coverage)
    ) {
      continue;
    }
    const ids = enrichmentSectionsForSeoParts([part]);
    const anyDone = ids.some((id) => {
      const r = sections[id];
      return r?.status === "done" || (r?.status === "skipped" && r.fromCache);
    });
    if (!anyDone) missing.push(SEO_PART_LABEL[part]);
  }
  if (!missing.length) return null;
  return missing.length === SEO_ANALYSIS_PARTS.length
    ? "تحلیل سئو انجام نشده"
    : `بدون تحلیل ${missing.join(" و ")}`;
}

export function incompleteProfile(p?: CompanyProfileDto | null) {
  return p?.status === "done" && (!!p.error || p.siteReviewed === false || (!p.summary && !p.activity));
}

// Keep one observer per submitted operation even when its modal or row unmounts.
const watching = new Set<string>();
function watch<T>(qc: QueryClient, queryKey: (number|string)[], url: string, pending: (data:T) => boolean,
  finish: (data?:T) => void) {
  const key = JSON.stringify(queryKey);
  if (watching.has(key)) return;
  watching.add(key);
  const observer = new QueryObserver<T>(qc, {
    queryKey, queryFn: () => api<T>(url), refetchInterval: 2500, retry: 2, refetchOnMount: "always",
  });
  const stop = observer.subscribe(result => {
    if (result.isFetching || (!result.isError && (!result.isSuccess || pending(result.data)))) return;
    queueMicrotask(() => {
      stop();
      if (watching.delete(key)) finish(result.isError ? undefined : result.data);
    });
  });
}

export function watchResearch(qc: QueryClient, toast: Toast, domain: string) {
  watch<CompanyProfileDto | null>(qc, ["research-result", domain], "/discovery/profile/" + encodeURIComponent(domain),
    p => p?.status === "pending", p => {
      if (!p) toast(`دریافت وضعیت تحقیق ${domain} ناموفق بود. وضعیت را دوباره بررسی کنید.`, "danger");
      else if (p.status === "failed") toast(`تحقیق شرکت ${domain} ناموفق بود. دوباره تلاش کنید.`, "danger");
      else if (incompleteProfile(p)) toast(`تحقیق شرکت ${domain} ناقص است. گزارش را بررسی کنید.`, "warning");
      for (const key of ["suppliers", "discovery"]) void qc.invalidateQueries({ queryKey: [key] });
    });
}

export function watchSeo(qc: QueryClient, toast: Toast, domain: string, request: number, candidate: number, job: number) {
  watch<RunDto>(qc, ["seo-analysis-run", request, candidate, job],
    `/discovery/${request}/candidates/${candidate}/enrichment/runs/${job}`,
    r => r.status === "queued" || r.status === "running", r => {
      if (!r) toast(`دریافت وضعیت سئوی ${domain} ناموفق بود. وضعیت را دوباره بررسی کنید.`, "danger");
      else if (r.status === "failed") toast(`تحلیل سئوی ${domain} ناموفق بود. دوباره تلاش کنید.`, "danger");
      else if (r.status === "done" && Object.values(r.checkpoint?.sectionResults ?? {}).some(sectionIssue))
        toast(`گزارش سئوی ${domain} ناقص است. بخش‌های ناقص را دوباره بررسی کنید.`, "warning");
      void qc.invalidateQueries({ queryKey: ["discovery", request] });
    });
}
