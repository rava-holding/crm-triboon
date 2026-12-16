import { faNum } from "./format";
import type { JobProgress } from "./progress";
import type { SeoFacts } from "./scoring";

export type ScanRow = { id: number; jobId?: number; seoFacts?: SeoFacts | null };
export function offpageSummary(rows: ScanRow[], jobId?: number) {
  const pending: number[] = [], issues: number[] = [];
  let running = 0, retrying = 0, completed = 0;
  const seen = new Set<number>();
  for (const row of rows) {
    const scan = row.seoFacts?.scan;
    if (!scan || seen.has(row.id) || (jobId != null && jobId !== row.jobId)) continue;
    seen.add(row.id);
    if (scan.status === "done") completed++;
    else if (scan.status === "failed" || scan.status === "partial") issues.push(row.id);
    else {
      pending.push(row.id);
      if (scan.status === "running") running++;
      else if (scan.retryAt) retrying++;
    }
  }
  return { total: seen.size, completed, running, retrying, queued: pending.length - running - retrying, pending, issues };
}

export function liveOffpageProgress(progress: JobProgress | null | undefined, rows: ScanRow[], jobId: number) {
  if (!progress?.stages?.seo) return progress;
  const { total, pending, completed, issues } = offpageSummary(rows, jobId);
  if (!total) return progress;
  const detail = pending.length ? `تحلیل بک‌لینک و رپورتاژ برای ${faNum(pending.length)} سایت ادامه دارد`
    : issues.length ? `${faNum(issues.length)} سایت نیازمند تلاش مجدد` : `بررسی هر ${faNum(total)} سایت تکمیل شد`;
  return { ...progress, stages: { ...progress.stages, seo: {
    ...progress.stages.seo, total, done: completed, detail,
    state: pending.length ? "active" as const : "done" as const,
    outcome: pending.length ? undefined : issues.length ? "partial" as const : "complete" as const,
  } } };
}
