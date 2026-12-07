import type { ScoringConfig } from "@triboon/shared";
import { deriveSeoInsightsStatus, type SeoInsightsStatus } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";
import { attachSeoDiscoveryScores } from "../scoring/seo-discovery-scores";
import { attachScoreEngineV3ForRanked, isScoringEngineV3Enabled } from "../scoring/attach-score-engine-v3";
import { attachSeoInsights } from "../scoring/seo-insights";
import { buildFacts, type Ranked, type RawCandidate } from "../scoring/rank";
import type { BuildFactsOptions } from "../scoring/rank";
import type { NeedContext } from "../scoring/need";
import type { JobSearchDedupe } from "./job-search-dedupe";
import { faNum } from "@triboon/shared";

/** برترین کاندیداهای قابل ذخیره برای تحلیل تکمیلی (بدون excluded). */
export function pickInsightsTargetsFromRanked(ranked: Ranked[], insightsTop: number): Ranked[] {
  if (insightsTop <= 0) return [];
  return [...ranked]
    .filter((t) => !t.excluded)
    .sort((a, b) => b.score - a.score || a.raw.domain.localeCompare(b.raw.domain))
    .slice(0, insightsTop);
}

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
    onInsightsProgress?: (done: number, total: number) => void;
  },
): Promise<Ranked[]> {
  const { ranked, cfg, requestId, jobId, signal, jobNeed, buildOpts, log, searchDedupe, onInsightsProgress } = args;
  const phase1 = (await readSetting(deps.db, "discovery.seoInsightsPhase1")) === true;
  const phase2 = (await readSetting(deps.db, "discovery.seoInsightsPhase2")) === true;
  const insightsTop = Number(await readSetting(deps.db, "seo.insightsTop")) || 0;
  if (!phase1 && !phase2) return ranked;
  if (signal?.aborted) return ranked;

  const targets = pickInsightsTargetsFromRanked(ranked, insightsTop);
  if (!targets.length) return ranked;

  if (phase1 && insightsTop > 0) {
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
    const ir = await attachSeoInsights(deps, items, signal, onInsightsProgress, { jobId, requestId, searchDedupe });
    if (log) {
      if (ir.ok) log(`تحلیل تکمیلی سئو برای ${faNum(ir.ok)} از ${faNum(ir.total)} کاندید برتر نهایی`);
      else if (ir.failed.length) log(`تحلیل سئو: ${faNum(ir.failed.length)} ناموفق (کشف ادامه می‌یابد)`);
    }
    targets.forEach((t) => {
      if (!t.raw.seoInsightsStatus || t.raw.seoInsightsStatus === "queued") {
        t.raw.seoInsightsStatus = deriveSeoInsightsStatus(t.raw.seoAnalysis, t.raw.seoAnalysisNote);
      }
    });
  }

  if (phase2 && !signal?.aborted) {
    await attachSeoDiscoveryScores(deps, requestId, targets.map((t) => t.raw), {
      scoringConfig: cfg,
      need: jobNeed,
      facts: targets.map((t) => t.facts),
      refreshV3: true,
    }).catch(() => undefined);
  } else if (!signal?.aborted && (await isScoringEngineV3Enabled(deps, cfg))) {
    await attachScoreEngineV3ForRanked(deps, requestId, targets, cfg, { includeLegacyPhase2: false }).catch(() => undefined);
  }

  return patchRankedFacts(deps, ranked, requestId, buildOpts);
}