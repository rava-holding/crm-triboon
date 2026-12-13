import {
  effectiveSeoDiscoveryWeights,
  isAnalysisExecutionFrozen,
  parseSeoDiscoveryScoreWeights,
  SCORING_ENGINE_VERSION,
  SEO_DISCOVERY_WEIGHT_SETTING_KEY,
  stampAnalysisExecutionOnRun,
  stampScoringV3DiscoveryRun,
  type DiscoveryAnalysisAdminLimits,
  type ScoringConfig,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";
import { loadSeoToolRegistry } from "../seo-tools/load-registry";

export async function loadAnalysisAdminLimits(deps: AppDeps): Promise<DiscoveryAnalysisAdminLimits> {
  const n = async (key: string) => Math.max(0, Number(await readSetting(deps.db, key)) || 0);
  return {
    multiPageMax: (await n("discovery.professionalMultiPageMax")) || undefined,
    offpageInitial: (await n("discovery.professionalOffpageInitial")) || undefined,
    offpageAdaptiveExtra: (await n("discovery.professionalOffpageAdaptiveExtra")) || undefined,
    googleKeywords: (await n("discovery.professionalGoogleKeywords")) || undefined,
    insightsCap: (await n("discovery.professionalInsightsCap")) || undefined,
    seoCheckTop: (await n("discovery.professionalSeoCheckTop")) || undefined,
    insightsBudgetSec: (await n("discovery.professionalInsightsBudgetSec")) || undefined,
  };
}

export async function freezeAnalysisExecutionOnConfig(deps: AppDeps, cfg: ScoringConfig): Promise<ScoringConfig> {
  const run = cfg.discoveryRun;
  if (run?.analysisExecution && run.analysisMode && run.analysisExecution.mode !== run.analysisMode) {
    cfg = { ...cfg, discoveryRun: { ...run, analysisExecution: undefined } };
  }
  if (isAnalysisExecutionFrozen(cfg.discoveryRun)) {
    if (cfg.fetchSites == null && cfg.discoveryRun!.analysisExecution?.fetchSites) {
      return { ...cfg, fetchSites: true };
    }
    return cfg;
  }
  const limits = await loadAnalysisAdminLimits(deps);
  const seoToolRegistry = await loadSeoToolRegistry(deps);
  const discoveryRun = {
    ...stampAnalysisExecutionOnRun(cfg.discoveryRun, cfg.maxResults, limits),
    seoToolRegistry,
  };
  if (cfg.fetchSites == null && discoveryRun.analysisExecution?.fetchSites) {
    return { ...cfg, fetchSites: true, discoveryRun };
  }
  return { ...cfg, discoveryRun };
}

/** snapshot کامل همین اجرا: فریز حالت کشف + وزن‌های v3 در زمان تأیید/enqueue */
export async function prepareDiscoveryJobSnapshot(deps: AppDeps, cfg: ScoringConfig): Promise<ScoringConfig> {
  let next = await freezeAnalysisExecutionOnConfig(deps, cfg);
  const v3On = (await readSetting(deps.db, "discovery.scoringEngineV3")) === true;
  if (v3On && next.discoveryRun?.scoringEngineVersion !== SCORING_ENGINE_VERSION) {
    const weightsRaw = await readSetting(deps.db, SEO_DISCOVERY_WEIGHT_SETTING_KEY);
    const globalWeights = parseSeoDiscoveryScoreWeights(weightsRaw);
    const { weights: scoreWeights, disabled } = effectiveSeoDiscoveryWeights(next.discoveryRun, globalWeights);
    next = stampScoringV3DiscoveryRun(next, scoreWeights, [...disabled]);
  }
  return next;
}

export { isAnalysisExecutionFrozen };