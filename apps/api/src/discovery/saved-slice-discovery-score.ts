import type { AppDeps } from "../context";
import type { DiscoveryJob } from "./queue";
import { discoveryScoreWallMs } from "./pipeline-v2";
import { sanitizeConfig, scoreCandidate } from "@triboon/shared";
import type { NeedContext } from "../scoring/need";
import { attachAiAnswers, buildFacts, type Ranked } from "../scoring/rank";
import { applyPhase3Facts } from "./supplier-evidence";

export type SavedSliceDiscoveryScoreArgs = {
  pipelineV2: boolean;
  added: number;
  savedSlice: Ranked[];
  overBudget: () => Promise<boolean>;
  deps: AppDeps;
  cfg: ReturnType<typeof sanitizeConfig>;
  jobNeed: NeedContext;
  requestId: number;
  jobId: number;
  job: DiscoveryJob;
  signal: AbortSignal;
  log: (m: string) => void;
  buildOpts: { includeRelevantSiteInTextMatch: boolean };
  phase3Labels: boolean;
  phase3Check: boolean;
  restampLocal: (list: Ranked[]) => void;
  refreshSavedRows: (list: Ranked[], cap: number) => Promise<void>;
  fullRankedList: Ranked[];
};

/**
 * پس از insertRanked در supplement: discovery_score فقط روی کاندیداهای ذخیره‌شده.
 * اگر added صفر باشد یا legacy/v2 خاموش، تماسی زده نمی‌شود.
 */
export async function discoveryScoreOnSavedSliceAfterInsert(args: SavedSliceDiscoveryScoreArgs): Promise<boolean> {
  const {
    pipelineV2, added, savedSlice, overBudget, deps, cfg, jobNeed, requestId, jobId, job, signal, log,
    buildOpts, phase3Labels, phase3Check, restampLocal, refreshSavedRows, fullRankedList,
  } = args;
  if (!pipelineV2 || added <= 0 || !savedSlice.length) return false;
  if (await overBudget()) return false;
  const scored = await attachAiAnswers(deps, cfg, jobNeed, savedSlice.map((t) => t.raw), log, requestId, {
    jobId,
    signal,
    model: job.runModels?.scoring,
    maxStores: savedSlice.length,
    wallMs: discoveryScoreWallMs(savedSlice.length),
    onProgress: () => undefined,
  });
  if (!scored) return false;
  const savedRaws = savedSlice.map((t) => t.raw);
  const savedFacts = await buildFacts(deps, requestId, savedRaws, buildOpts);
  savedSlice.forEach((t, i) => {
    if (phase3Labels || phase3Check) applyPhase3Facts(t.raw, savedFacts[i], jobNeed, { labels: phase3Labels, check: phase3Check });
    t.facts = savedFacts[i];
  });
  restampLocal(savedSlice);
  try { await refreshSavedRows(fullRankedList, added); } catch { /* اختیاری */ }
  return true;
}

export function restampRankedFromFacts(cfg: ReturnType<typeof sanitizeConfig>, list: Ranked[]): void {
  for (const t of list) {
    t.facts = {
      ...t.facts,
      external: t.raw.external,
      seo: t.raw.seo ?? t.facts.seo,
      seoAnalysis: t.raw.seoAnalysis ?? t.facts.seoAnalysis,
      discoveryScores: t.raw.discoveryScores ?? t.facts.discoveryScores,
      seoPanelAiReview: t.raw.seoPanelAiReview ?? t.facts.seoPanelAiReview,
    };
    const r = scoreCandidate(cfg, t.facts);
    if (r.excluded) continue;
    t.score = r.score;
    t.breakdown = r.breakdown;
    if (r.confidence != null) t.confidence = r.confidence;
  }
}