import type { DiscoveryAnalysisExecution, ScoringConfig, SeoInsightTrackId, SeoInsightTrackProgress } from "@triboon/shared";
import { deriveSeoInsightsStatus, type SeoInsightsStatus } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";
import { attachSeoDiscoveryScores } from "../scoring/seo-discovery-scores";
import { attachScoreEngineV3ForRanked, isScoringEngineV3Enabled } from "../scoring/attach-score-engine-v3";
import { attachSeoInsights, type AnalyzeSeoInsightsOpts } from "../scoring/seo-insights";
import { buildFacts, type Ranked, type RawCandidate } from "../scoring/rank";
import type { BuildFactsOptions } from "../scoring/rank";
import type { NeedContext } from "../scoring/need";
import type { JobSearchDedupe } from "./job-search-dedupe";
import { faNum } from "@triboon/shared";
import {
  findInsightsGapsInFinalSlice,
  pickInsightsTargetsFromRanked,
  rerankAfterSupplementalScores,
} from "./professional-seo-run";

export { pickInsightsTargetsFromRanked };

export async function patchRankedFacts(
  deps: AppDeps,
  ranked: Ranked[],
  requestId: number,
  buildOpts: BuildFactsOptions,
): Promise<Ranked[]> {
  if (!ranked.length) return ranked;
  const freshFacts = await buildFacts(deps, requestId, ranked.map((r) => r.raw), buildOpts);
  return ranked.map((r, i) => ({
    ...r,
    facts: {
      ...freshFacts[i],
      crmCustomer: r.facts.crmCustomer,
      evidenceReview: r.facts.evidenceReview,
      dataSources: r.facts.dataSources,
      scoreConfidence: r.facts.scoreConfidence,
    },
  }));
}

function insightsOptsFromExecution(exec: DiscoveryAnalysisExecution | undefined, jobNeed: NeedContext): AnalyzeSeoInsightsOpts {
  if (!exec) return {};
  return {
    includeGoogle: exec.googleKeywordMax > 0,
    includeBrandMention: exec.brandMentionCheck,
    needPhrases: jobNeed.searchQueries?.slice(0, 4),
    productLabels: jobNeed.products?.map((p) => p.name).filter(Boolean).slice(0, 6),
    analysisExecution: exec,
  };
}

async function runInsightsPass(
  deps: AppDeps,
  targets: Ranked[],
  args: {
    jobId: number;
    requestId: number;
    signal?: AbortSignal;
    searchDedupe?: JobSearchDedupe;
    onInsightsProgress?: (done: number, total: number, detail?: string) => void;
    onSeoInsightTrack?: (id: SeoInsightTrackId, patch: Partial<SeoInsightTrackProgress>) => void;
    insightsOpts: AnalyzeSeoInsightsOpts;
    log?: (m: string) => void;
    label: string;
  },
): Promise<void> {
  const { jobId, requestId, signal, searchDedupe, onInsightsProgress, onSeoInsightTrack, insightsOpts, log, label } = args;
  const items = targets.map((t) => ({
    domain: t.raw.domain,
    name: t.raw.name,
    siteText: t.raw.siteText,
    seo: t.raw.seo,
    seoNote: t.raw.seoNote,
    set: (rep: NonNullable<RawCandidate["seoAnalysis"]>) => {
      t.raw.seoAnalysis = rep;
      t.raw.seoInsightsStatus = deriveSeoInsightsStatus(rep, t.raw.seoAnalysisNote);
    },
    fail: (why: string) => {
      t.raw.seoAnalysisNote = why;
      t.raw.seoInsightsStatus = deriveSeoInsightsStatus(t.raw.seoAnalysis, why);
    },
  }));
  targets.forEach((t) => { t.raw.seoInsightsStatus = "queued" satisfies SeoInsightsStatus; });
  const ir = await attachSeoInsights(deps, items, signal, onInsightsProgress, { jobId, requestId, searchDedupe }, { ...insightsOpts, onSeoInsightTrack });
  if (log) {
    if (ir.ok) log(`${label}: ${faNum(ir.ok)} از ${faNum(ir.total)}`);
    else if (ir.failed.length) log(`${label}: ${faNum(ir.failed.length)} ناموفق`);
  }
  targets.forEach((t) => {
    if (!t.raw.seoInsightsStatus || t.raw.seoInsightsStatus === "queued") {
      t.raw.seoInsightsStatus = deriveSeoInsightsStatus(t.raw.seoAnalysis, t.raw.seoAnalysisNote);
    }
  });
}

export async function runPostRankSeoSupplement(
  deps: AppDeps,
  args: {
    ranked: Ranked[];
    cfg: ScoringConfig;
    requestId: number;
    jobId: number;
    signal?: AbortSignal;
    jobNeed: NeedContext;
    buildOpts: BuildFactsOptions;
    log?: (m: string) => void;
    searchDedupe?: JobSearchDedupe;
    onInsightsProgress?: (done: number, total: number, detail?: string) => void;
    onSeoInsightTrack?: (id: SeoInsightTrackId, patch: Partial<SeoInsightTrackProgress>) => void;
  },
): Promise<Ranked[]> {
  let { ranked } = args;
  const { cfg, requestId, jobId, signal, jobNeed, buildOpts, log, searchDedupe, onInsightsProgress, onSeoInsightTrack } = args;
  const exec = cfg.discoveryRun?.analysisExecution;
  const phase1 = (await readSetting(deps.db, "discovery.seoInsightsPhase1")) === true;
  const phase2 = (await readSetting(deps.db, "discovery.seoInsightsPhase2")) === true;
  const phase3 = (await readSetting(deps.db, "discovery.seoInsightsPhase3")) === true;
  const insightsTop = exec?.insightsTarget ?? (Number(await readSetting(deps.db, "seo.insightsTop")) || 0);
  if (!phase1 && !phase2) return ranked;
  if (signal?.aborted) return ranked;
  if (insightsTop <= 0) return ranked;

  const insightsOpts = insightsOptsFromExecution(exec, jobNeed);
  const targets = pickInsightsTargetsFromRanked(ranked, insightsTop);
  if (!targets.length) return ranked;

  if (phase1) {
    await runInsightsPass(deps, targets, {
      jobId, requestId, signal, searchDedupe, onInsightsProgress, onSeoInsightTrack, insightsOpts, log,
      label: `تحلیل تکمیلی سئو (${exec?.modeLabel ?? "پیش‌فرض"})`,
    });
  }

  const gaps = findInsightsGapsInFinalSlice(ranked, cfg.maxResults, exec);
  if (phase1 && gaps.length && !signal?.aborted) {
    await runInsightsPass(deps, gaps, {
      jobId, requestId, signal, searchDedupe,
      onInsightsProgress: (d, t, detail) => onInsightsProgress?.(targets.length + d, targets.length + t, detail),
      onSeoInsightTrack,
      insightsOpts,
      log,
      label: "تکمیل تحلیل برای نتایج نهایی بدون گزارش",
    });
  }

  if ((phase2 || phase3) && !signal?.aborted) {
    const scoreTargets = pickInsightsTargetsFromRanked(ranked, insightsTop);
    await attachSeoDiscoveryScores(deps, requestId, scoreTargets.map((t) => t.raw), {
      scoringConfig: cfg,
      need: jobNeed,
      facts: scoreTargets.map((t) => t.facts),
      refreshV3: true,
    }).catch(() => undefined);
    ranked = rerankAfterSupplementalScores(cfg, ranked);
  } else if (!signal?.aborted && (await isScoringEngineV3Enabled(deps, cfg))) {
    await attachScoreEngineV3ForRanked(deps, requestId, targets, cfg, { includeLegacyPhase2: false }).catch(() => undefined);
    ranked = rerankAfterSupplementalScores(cfg, ranked);
  }

  return patchRankedFacts(deps, ranked, requestId, buildOpts);
}