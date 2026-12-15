import type { AppDeps } from "../context";
import type { DiscoveryJob } from "./queue";
import type { JobSearchDedupe } from "./job-search-dedupe";
import { readSetting } from "../routes/settings";
import { enrichManyNow, loadProfileNames } from "./enrich";
import { attachSeoFacts } from "../scoring/seo";
import { discoveryAllowsAutomaticSeo, discoveryEnrichPoolCap, needsSiteText, prioritizeForSupplementalAnalysis, sanitizeConfig } from "@triboon/shared";
import type { NeedContext } from "../scoring/need";
import { attachAiAnswers, attachSiteText, buildFacts, rankAll, type RawCandidate } from "../scoring/rank";
import { applyPhase3Facts, sortByWeakEvidence } from "./supplier-evidence";
import { runPostRankSeoSupplement } from "./seo-post-rank";
import { passesQualifyMinScoreAdmission } from "./v2-qualify-admission";

export type QualifyWebBatchArgs = {
  raws: RawCandidate[];
  cfg: ReturnType<typeof sanitizeConfig>;
  requestId: number;
  jobId: number;
  job: DiscoveryJob;
  signal: AbortSignal;
  log: (m: string) => void;
  buildOpts: { includeRelevantSiteInTextMatch: boolean };
  rankOpts: { tieBreakers: boolean };
  phase3Labels: boolean;
  phase3Check: boolean;
  phase3WeakFirst: boolean;
  overBudget: () => Promise<boolean>;
  maxPre: number;
  jobNeed: NeedContext;
  searchDedupe: JobSearchDedupe;
  /** موتور v2: امتیاز هوشمند فقط پس از ذخیرهٔ کاندیدهای واجد شرایط */
  deferDiscoveryScore?: boolean;
};

/** مراحل کیفیت برای یک دستهٔ وب (سایت، seo، enrich، امتیازدهی). */
export async function qualifyWebBatch(deps: AppDeps, args: QualifyWebBatchArgs): Promise<ReturnType<typeof rankAll>> {
  const {
    raws, cfg, requestId, jobId, job, signal, log, buildOpts, rankOpts,
    phase3Labels, phase3Check, phase3WeakFirst, overBudget, maxPre, jobNeed, searchDedupe, deferDiscoveryScore,
  } = args;
  if (!raws.length) return [];
  if (raws.length > 1) {
    const preSort = rankAll(cfg, raws, await buildFacts(deps, requestId, raws, buildOpts), { keepExcluded: true });
    const order = new Map(preSort.map((t, i) => [t.raw, t.excluded ? i + 1e6 : i]));
    raws.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
  }
  const smart = (cfg.discoveryRun?.analysisMode ?? cfg.discoveryRun?.analysisExecution?.mode) === "smart";
  if (!smart && needsSiteText(cfg)) await attachSiteText(cfg, raws, log, Math.min(40, raws.length), () => undefined);
  const pre = prioritizeForSupplementalAnalysis(cfg, rankAll(cfg, raws, await buildFacts(deps, requestId, raws, buildOpts), { keepExcluded: true }).filter((t) => !t.excluded)).slice(0, maxPre);
  const seoCheckCap = cfg.discoveryRun?.analysisExecution?.seoCheckTop ?? Number(await readSetting(deps.db, "seo.checkTop"));
  if (discoveryAllowsAutomaticSeo() && cfg.criteria.some((c) => c.enabled && c.kind === "seo_activity") && !signal.aborted && seoCheckCap > 0) {
    await attachSeoFacts(deps, (cfg.discoveryRun?.analysisExecution ? pre.slice(0, Math.max(0, cfg.discoveryRun.analysisExecution.seoCheckTop)) : pre).map((t) => ({
      domain: t.raw.domain, name: t.raw.name,
      set: (s) => { t.raw.seo = s; },
      fail: (why) => { t.raw.seoNote = why; },
      setStatus: (st) => { t.raw.seoActivityStatus = st; },
    })), signal, undefined, { jobId, requestId, searchDedupe });
  }
  const enrichTop = Number(await readSetting(deps.db, "discovery.enrichTop"));
  if (!smart && !signal.aborted && enrichTop > 0) {
    const enrichCap = discoveryEnrichPoolCap(pre.length, cfg.maxResults, cfg.discoveryRun?.analysisExecution, enrichTop);
    const enrichOrder = (phase3WeakFirst ? sortByWeakEvidence(pre, (t) => t.raw) : pre).slice(0, enrichCap);
    if (enrichOrder.length) {
      const exec = cfg.discoveryRun?.analysisExecution;
      const enrichBudgetMs = Math.min(600_000, Math.max(exec?.mode === "professional" ? 280_000 : 150_000, enrichCap * 35_000));
      await enrichManyNow(deps, enrichOrder.map((t) => ({ domain: t.raw.domain, name: t.raw.name })), {
        requestId, jobId, model: job.runModels?.profile, signal, budgetMs: enrichBudgetMs, onProgress: () => undefined,
      });
    }
  }
  const profileNames = await loadProfileNames(deps, raws.map((r) => r.domain));
  for (const r of raws) r.name = profileNames.get(r.domain) ?? r.name;
  if (!deferDiscoveryScore && !(await overBudget())) {
    const preRaw = new Set(pre.map((t) => t.raw));
    const aiOrder = pre.length ? [...pre.map((t) => t.raw), ...raws.filter((r) => !preRaw.has(r))] : raws;
    await attachAiAnswers(deps, cfg, jobNeed, aiOrder, log, requestId, { jobId, signal, model: job.runModels?.scoring, maxStores: maxPre, onProgress: () => undefined });
  }
  const facts = await buildFacts(deps, requestId, raws, buildOpts);
  if (phase3Labels || phase3Check) {
    raws.forEach((raw, i) => applyPhase3Facts(raw, facts[i], jobNeed, { labels: phase3Labels, check: phase3Check }));
  }
  let ranked = rankAll(cfg, raws, facts, rankOpts);
  if (phase3Check) ranked = ranked.filter((t) => !facts[raws.indexOf(t.raw)]?.evidenceReview?.hardReject);
  ranked = ranked.filter((t) => passesQualifyMinScoreAdmission(cfg, t, !!deferDiscoveryScore));
  if (discoveryAllowsAutomaticSeo() && ranked.length && !signal.aborted) {
    ranked = await runPostRankSeoSupplement(deps, {
      ranked, cfg, requestId, jobId, signal, jobNeed, buildOpts, log, searchDedupe,
    });
  }
  return ranked;
}

export function shouldDeferDiscoveryScoreForPipelineV2(pipelineV2: boolean): boolean {
  return pipelineV2;
}