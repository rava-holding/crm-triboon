import type { DiscoveryAnalysisExecution } from "./discovery-analysis-mode";
import { faNum } from "./format";

export interface DiscoverySeoStageCounts {
  total: number;
  ok: number;
  budgetSkipped: number;
  failedCount: number;
}

export type DiscoverySeoStageOutcome = "complete" | "partial";

export function discoverySeoStageOutcome(c: DiscoverySeoStageCounts): DiscoverySeoStageOutcome {
  if (c.total <= 0) return "complete";
  if (c.ok >= c.total && c.budgetSkipped === 0 && c.failedCount === 0) return "complete";
  return "partial";
}

export function formatDiscoverySeoStageDetail(
  c: DiscoverySeoStageCounts & { withSignal?: number; cacheHits?: number; failedReasons?: string[] },
): string {
  const chunks: string[] = [`${faNum(c.ok)} از ${faNum(c.total)} بررسی شد`];
  if (c.cacheHits) chunks.push(`${faNum(c.cacheHits)} از کش`);
  if (c.withSignal != null && c.withSignal > 0) chunks.push(`${faNum(c.withSignal)} با نشانهٔ لینک یا رپورتاژ`);
  if (c.failedCount > 0) chunks.push(`${faNum(c.failedCount)} خطای سرویس`);
  if (c.budgetSkipped > 0) chunks.push(`${faNum(c.budgetSkipped)} بدون شروع (بودجه)`);
  const why = c.failedReasons?.length ? `؛ ${[...new Set(c.failedReasons)].join("؛ ")}` : "";
  const body = `${chunks.join(" · ")}${why}`;
  return discoverySeoStageOutcome(c) === "partial" ? `ناقص: ${body}` : body;
}

/** خلاصهٔ اجرای بک‌لینک همان job روی facts کاندید */
export interface DiscoverySeoPassSnapshot {
  at: string;
  ok: number;
  total: number;
  budgetSkipped: number;
  failedCount: number;
}

export interface DiscoverySeoSupplementSettings {
  phase1Setting: boolean;
  phase2Setting: boolean;
  phase3Setting: boolean;
  scoringEngineV3: boolean;
  insightsTarget: number;
  analysisExecution?: DiscoveryAnalysisExecution | null;
}

/** آیا این اجرا باید تحلیل HTML/on-page و امتیازدهی سئو برای فینالیست‌ها انجام دهد؟ */
export function resolveDiscoverySeoSupplementFlags(input: DiscoverySeoSupplementSettings): {
  wantsScoredFamilies: boolean;
  phase1Effective: boolean;
  runPostRankSupplement: boolean;
} {
  const wantsScoredFamilies = input.phase2Setting || input.scoringEngineV3;
  const exec = input.analysisExecution;
  const execDepth =
    !!exec &&
    (exec.fetchSites ||
      exec.seoCheckTop > 0 ||
      exec.multiPageOnPage ||
      exec.offpageInitialQueries > 0 ||
      exec.googleKeywordMax > 0);
  const phase1Effective = input.phase1Setting || wantsScoredFamilies || execDepth;
  const runPostRankSupplement =
    input.insightsTarget > 0 &&
    (phase1Effective || input.phase2Setting || input.phase3Setting || input.scoringEngineV3);
  return { wantsScoredFamilies, phase1Effective, runPostRankSupplement };
}

/** حداقل سئو برای امتیازدهی حتی در حالت سریع وقتی v3/فاز۲ فعال است */
export function discoverySeoCheckTopForScoring(
  exec: DiscoveryAnalysisExecution | undefined | null,
  poolSize: number,
  insightsTarget: number,
  scoringDepthRequired: boolean,
  settingSeoCheckTop: number,
): number {
  const fromExec = exec?.seoCheckTop ?? 0;
  const fromSetting = settingSeoCheckTop > 0 ? settingSeoCheckTop : 0;
  let top = Math.max(fromExec, fromSetting);
  if (scoringDepthRequired && top <= 0 && poolSize > 0) {
    top = Math.min(poolSize, Math.max(1, insightsTarget || poolSize));
  }
  return Math.max(0, Math.min(poolSize, top));
}

/** بودجهٔ مرحلهٔ بک‌لینک/رپورتاژ برای تعداد کاندید (حرفه‌ای مقیاس‌پذیر) */
export function discoverySeoStageBudgetMs(
  exec: DiscoveryAnalysisExecution | undefined | null,
  itemCount: number,
): number {
  const n = Math.max(0, itemCount);
  if (exec?.mode === "smart") return Math.min(600_000, Math.max(90_000, Math.ceil(n / 3) * 75_000));
  if (exec?.mode === "professional") {
    return Math.min(240_000, Math.max(90_000, n * 12_000));
  }
  return 90_000;
}