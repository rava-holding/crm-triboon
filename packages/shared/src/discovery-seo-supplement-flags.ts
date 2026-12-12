import type { DiscoveryAnalysisExecution } from "./discovery-analysis-mode";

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