import { faNum } from "./format";
import type { EnrichmentSectionId, EnrichmentSectionRunState } from "./candidate-enrichment";
import { limitedByMissingScores, offpageScanEffectiveStatus } from "./offpage-outcome";
import { OFFPAGE_PROVIDER_IDS, type OffpageProviderId } from "./offpage-providers";
import type { JobProgress } from "./progress";
import type { SeoFacts } from "./scoring";

const PROVIDER_PROGRESS_LABEL: Record<OffpageProviderId, string> = {
  serper_search: "Serper",
  open_pagerank: "OPR",
  ahrefs_dr: "Ahrefs",
  openpagescore: "OPS",
};

/** شمارش وضعیت هر Provider روی کارت‌های اسکن یک job (برای UI زنده). */
export function offpageProviderProgress(rows: ScanRow[], jobId?: number) {
  const done = Object.fromEntries(OFFPAGE_PROVIDER_IDS.map((id) => [id, 0])) as Record<OffpageProviderId, number>;
  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.id) || (jobId != null && jobId !== row.jobId)) continue;
    const scan = row.seoFacts?.scan;
    if (!scan) continue;
    seen.add(row.id);
    for (const id of OFFPAGE_PROVIDER_IDS) {
      const st = row.seoFacts?.offpageProviders?.[id]?.state;
      if (st === "completed") done[id]++;
    }
  }
  const siteTotal = seen.size;
  return { siteTotal, done, label: PROVIDER_PROGRESS_LABEL };
}

/** حداقل سهم تکمیل‌شدهٔ بک‌لینک/رپورتاژ پیش از پایان فاز inline کشف (بقیه در پس‌زمینه). */
export const DISCOVERY_OFFPAGE_INLINE_TARGET_RATIO = 0.5;

export function discoveryOffpageInlineTargetRatio(setting?: number | string | null): number {
  const raw = setting != null && setting !== "" ? Number(setting) : DISCOVERY_OFFPAGE_INLINE_TARGET_RATIO;
  const r = Number.isFinite(raw) ? raw : DISCOVERY_OFFPAGE_INLINE_TARGET_RATIO;
  return Math.min(0.95, Math.max(0.35, r));
}

/** Only wait briefly for ready results. The durable worker keeps its own timeouts. */
export function discoveryOffpageInlineWaitMs(siteCount: number): number {
  const n = Math.max(1, siteCount);
  return Math.min(3_000, n * 300);
}

export type ScanRow = {
  id: number;
  jobId?: number;
  seoFacts?: SeoFacts | null;
  seoSections?: Partial<Record<EnrichmentSectionId, EnrichmentSectionRunState>>;
};
export function offpageSummary(rows: ScanRow[], jobId?: number) {
  const pending: number[] = [], issues: number[] = [];
  let limited = 0, running = 0, retrying = 0, completed = 0;
  const seen = new Set<number>();
  for (const row of rows) {
    const scan = row.seoFacts?.scan;
    if (!scan || seen.has(row.id) || (jobId != null && jobId !== row.jobId)) continue;
    seen.add(row.id);
    const status = offpageScanEffectiveStatus(row.seoFacts, row.seoSections) ?? scan.status;
    if (status === "done") completed++;
    else if (status === "partial" && limitedByMissingScores(row.seoFacts)) limited++;
    else if (status === "failed" || status === "partial") issues.push(row.id);
    else {
      pending.push(row.id);
      if (status === "running") running++;
      else if (scan.retryAt) retrying++;
    }
  }
  return { total: seen.size, processed: seen.size - pending.length, limited, completed, running, retrying, queued: pending.length - running - retrying, pending, issues };
}

export function liveOffpageProgress(progress: JobProgress | null | undefined, rows: ScanRow[], jobId: number) {
  if (!progress?.stages?.seo) return progress;
  const { total, pending, processed, limited, issues } = offpageSummary(rows, jobId);
  if (!total) return progress;
  const detail = pending.length ? `تحلیل بک‌لینک و رپورتاژ برای ${faNum(pending.length)} سایت ادامه دارد`
    : issues.length ? `${faNum(issues.length)} سایت نیازمند تلاش مجدد` : limited ? `${faNum(limited)} سایت با دادهٔ محدود` : `بررسی هر ${faNum(total)} سایت تکمیل شد`;
  return { ...progress, stages: { ...progress.stages, seo: {
    ...progress.stages.seo, total, done: processed, detail,
    state: pending.length ? "active" as const : "done" as const,
    outcome: pending.length ? undefined : issues.length || limited ? "partial" as const : "complete" as const,
  } } };
}
