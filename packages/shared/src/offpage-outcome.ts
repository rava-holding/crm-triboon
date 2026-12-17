import type { EnrichmentSectionId, EnrichmentSectionRunState } from "./candidate-enrichment";
import { offpageNoData, deriveOffpageScanStatusFromProviders, OFFPAGE_PROVIDER_IDS } from "./offpage-providers";
import type { SeoFacts } from "./scoring";

type CoverageSlice = Pick<
  NonNullable<SeoFacts["coverage"]>,
  "queries" | "successful" | "pages" | "failed"
>;

/** جست‌وجو از نظر محصول «شکست خورده» است (نه یک پرسش کم). */
export function offpageCoverageIsMateriallyIncomplete(c?: CoverageSlice | null): boolean {
  const q = c?.queries ?? 0;
  if (q <= 0) return false;
  const ok = c?.successful ?? 0;
  if (ok <= 0) return true;
  if (ok / q < 0.5) return true;
  const pages = c?.pages ?? 0;
  if ((c?.failed ?? 0) > pages) return true;
  if (pages > 0) return false;
  return ok / q < 0.85;
}

export function offpageScanNeedsUserRetry(scan?: SeoFacts["scan"], coverage?: CoverageSlice | null): boolean {
  if (!scan) return false;
  if (scan.status === "failed") return true;
  if (scan.status === "partial" && offpageCoverageIsMateriallyIncomplete(coverage)) return true;
  return false;
}

export function offpageScanSettledSuccessfully(
  scan?: SeoFacts["scan"],
  coverage?: CoverageSlice | null,
): boolean {
  if (!scan) return false;
  if (scan.status === "done") return true;
  if (scan.status === "partial" && !offpageCoverageIsMateriallyIncomplete(coverage)) return true;
  return false;
}

type OffpageScanStatus = NonNullable<SeoFacts["scan"]>["status"];

/** scan در DB هنوز running/queued است ولی کار off-page عملاً تمام شده (worker قطع شده یا enrich تمام). */
export function offpageScanStaleInFlight(
  seo?: SeoFacts | null,
  seoSections?: Partial<Record<EnrichmentSectionId, EnrichmentSectionRunState>>,
): boolean {
  const scan = seo?.scan;
  if (!scan) return false;
  const st = scan.status;
  if (st !== "running" && st !== "queued") return false;
  if (scan.reviewId && !scan.finishedAt) return false;
  if (scan.finishedAt) return true;
  if (seoSections?.backlink_evidence?.status === "done") return true;
  const c = seo?.coverage;
  if ((c?.queries ?? 0) > 0 && (c?.successful ?? 0) > 0) return true;
  if (seo?.referringHosts != null && seo?.reportageHosts != null) return true;
  const prov = seo?.offpageProviders;
  if (prov) {
    const touched = OFFPAGE_PROVIDER_IDS.some((id) => {
      const s = prov[id]?.state;
      return s === "completed" || s === "partial" || s === "failed";
    });
    const allTerminal = OFFPAGE_PROVIDER_IDS.every((id) => {
      const s = prov[id]?.state;
      return s === "completed" || s === "partial" || s === "failed";
    });
    if (touched && allTerminal) return true;
  }
  return false;
}

export function offpageScanEffectiveStatus(
  seo?: SeoFacts | null,
  seoSections?: Partial<Record<EnrichmentSectionId, EnrichmentSectionRunState>>,
): OffpageScanStatus | undefined {
  const scan = seo?.scan;
  if (!scan) return undefined;
  if (seo?.authorityPending) return "running";
  if (scan.status === "failed") return "failed";
  if ((scan.status === "queued" || scan.status === "running") && !offpageScanStaleInFlight(seo, seoSections)) return scan.status;
  const limited = offpageCoverageIsMateriallyIncomplete(seo?.coverage);
  return deriveOffpageScanStatusFromProviders(seo?.offpageProviders, limited) ?? (limited ? "partial" : "done");
}

export function limitedByMissingScores(seo?: SeoFacts | null): boolean {
  if (seo?.offpageProviders?.serper_search?.state !== "completed" ||
      offpageCoverageIsMateriallyIncomplete(seo.coverage)) return false;
  const runs = OFFPAGE_PROVIDER_IDS.map(id => seo.offpageProviders?.[id]);
  return runs.some(offpageNoData) && runs.every(r => !r || r.state === "completed" || r.state === "skipped" || offpageNoData(r));
}

export function needsOffpageRepair(seo?: SeoFacts | null): boolean {
  const status = offpageScanEffectiveStatus(seo);
  return status === "failed" || (status === "partial" && !limitedByMissingScores(seo));
}
