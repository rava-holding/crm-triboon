import {
  compareDiscoveryByRunRank,
  rankByFromMeta,
  type DiscoveryAnalysisExecution,
  type ScoringConfig,
} from "@triboon/shared";
import type { Ranked } from "../scoring/rank";

/** کاندیدهای نهایی که باید تحلیل تکمیلی ببینند (همهٔ نتایج درخواستی در حالت حرفه‌ای). */
export function pickInsightsTargetsFromRanked(
  ranked: Ranked[],
  insightsTop: number,
): Ranked[] {
  if (insightsTop <= 0) return [];
  return [...ranked]
    .filter((t) => !t.excluded)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.raw.domain.localeCompare(b.raw.domain);
    })
    .slice(0, insightsTop);
}

export function rerankAfterSupplementalScores(cfg: ScoringConfig, ranked: Ranked[]): Ranked[] {
  const rankBy = rankByFromMeta(cfg.discoveryRun);
  const sorted = [...ranked].sort((a, b) => {
    const sortKey = (t: Ranked): import("@triboon/shared").DiscoveryRunSortable => ({
      kind: t.raw.existingSupplierId ? "internal" : "web",
      score: t.score,
      discoveryScores: t.raw.discoveryScores ?? null,
    });
    const c = compareDiscoveryByRunRank(sortKey(a), sortKey(b), rankBy);
    if (c !== 0) return c;
    if (b.score !== a.score) return b.score - a.score;
    return a.raw.domain.localeCompare(b.raw.domain);
  });
  return sorted;
}

export function findInsightsGapsInFinalSlice(ranked: Ranked[], maxResults: number, exec: DiscoveryAnalysisExecution | undefined): Ranked[] {
  if (!exec || exec.mode !== "professional") return [];
  const top = ranked.filter((t) => !t.excluded).slice(0, maxResults);
  return top.filter((t) => !t.raw.seoAnalysis && !t.raw.seoAnalysisNote);
}