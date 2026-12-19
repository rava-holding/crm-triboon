import {
  discoveryEnrichPoolCap,
  stampAnalysisExecutionOnRun,
  type DiscoveryAnalysisMode,
  type DiscoveryAnalysisExecution,
  type ScoringConfig,
} from "@triboon/shared";
import { analysisExecutionClampPaidSeo } from "./pipeline-v2";
import { plannedSearchCredits, type PlannedSearchCredits } from "./search-cost-plan";

export type SyntheticCostInput = {
  maxResults: number;
  googlePhrases: number;
  googleSource: boolean;
  enrichTop: number;
  usdPerCredit: number | null;
  oprReserveUsd: number;
  aiSearchUsd: number;
  queryGenUsd: number;
  scoringUsdPerCall: number;
  profileUsdPerCall: number;
  insightUsdPerPass: number;
  seoInsightsOn: boolean;
};

export function searchUsdFromCredits(
  credits: PlannedSearchCredits,
  usdPerCredit: number | null,
  oprReserveUsd: number,
  opts?: { analysisMode?: DiscoveryAnalysisMode | null },
): number {
  if (!usdPerCredit) return oprReserveUsd;
  const smart = opts?.analysisMode === "smart" || (opts?.analysisMode == null && credits.discoveryBacklink > 0 && credits.retry > credits.discovery);
  const base =
    credits.discovery + credits.discoveryBacklink + credits.offpage + credits.visibility + credits.brand;
  /** کشف هوشمند: offpage واقعی نزدیک `serper` است (تلاش مجدد + مکمل عبارت‌ها). */
  const chargeCredits = smart ? credits.serper : base;
  return chargeCredits * usdPerCredit + oprReserveUsd;
}

function aiUsdForExec(input: SyntheticCostInput, exec: DiscoveryAnalysisExecution): number {
  const { maxResults, enrichTop, scoringUsdPerCall, profileUsdPerCall, insightUsdPerPass, seoInsightsOn } = input;
  const insights =
    exec.mode === "smart" ? maxResults : Math.min(maxResults, exec.insightsTarget);
  const scoreN = Math.max(1, insights);
  let ai = input.queryGenUsd + input.aiSearchUsd + scoringUsdPerCall * scoreN;
  const profileCalls = exec.mode === "smart"
    ? discoveryEnrichPoolCap(maxResults, maxResults, exec, enrichTop)
    : enrichTop > 0 ? Math.min(scoreN, maxResults, enrichTop, insights) : 0;
  ai += profileUsdPerCall * profileCalls;
  if (seoInsightsOn && insights > 0 && exec.mode !== "smart") {
    const pageMult = exec.multiPageOnPage ? Math.min(8, Math.max(1, exec.multiPageMax)) : 1;
    ai += insightUsdPerPass * insights * pageMult;
    if (exec.professionalSalesBrief) ai += insightUsdPerPass * 0.75 * insights;
    if (exec.technicalEnhance) {
      const techN = Math.min(insights, exec.seoCheckTop > 0 ? exec.seoCheckTop : insights);
      ai += insightUsdPerPass * 0.9 * techN;
    }
    if (pageMult > 1) ai += insightUsdPerPass * 0.55 * insights * (pageMult - 1);
  }
  return ai;
}

export function syntheticSearchUsdForMode(mode: DiscoveryAnalysisMode, input: SyntheticCostInput): number {
  const run = stampAnalysisExecutionOnRun({ analysisMode: mode }, input.maxResults);
  const execSearch = analysisExecutionClampPaidSeo(run.analysisExecution!)!;
  const credits = plannedSearchCredits({
    googleSource: input.googleSource,
    googlePhrases: input.googlePhrases,
    maxResults: input.maxResults,
    exec: execSearch,
    openPageRankConfigured: input.oprReserveUsd > 0,
  });
  return searchUsdFromCredits(credits, input.usdPerCredit, input.oprReserveUsd, { analysisMode: mode });
}

export function syntheticTypicalUsdForMode(mode: DiscoveryAnalysisMode, input: SyntheticCostInput): number {
  const run = stampAnalysisExecutionOnRun({ analysisMode: mode }, input.maxResults);
  const execAi = run.analysisExecution!;
  const search = syntheticSearchUsdForMode(mode, input);
  const ai = aiUsdForExec(input, execAi);
  return Math.round((search + ai) * 1e4) / 1e4;
}

/** ترتیب منطقی سریع ≤ استاندارد ≤ حرفه‌ای روی برآورد سبک (بدون DB). کشف هوشمند کف مصنوعی ندارد. */
export function enforceModeCostOrdering(totals: Record<DiscoveryAnalysisMode, number>): Record<DiscoveryAnalysisMode, number> {
  const fast = Math.max(0, totals.fast);
  const standard = Math.max(totals.standard, fast + 0.008);
  const professional = Math.max(totals.professional, standard + 0.028);
  const smart = Math.max(0, totals.smart);
  return { fast, standard, professional, smart };
}

export function syntheticOrderedTotals(input: SyntheticCostInput): Record<DiscoveryAnalysisMode, number> {
  const raw: Record<DiscoveryAnalysisMode, number> = {
    fast: syntheticTypicalUsdForMode("fast", input),
    standard: syntheticTypicalUsdForMode("standard", input),
    professional: syntheticTypicalUsdForMode("professional", input),
    smart: syntheticTypicalUsdForMode("smart", input),
  };
  return enforceModeCostOrdering(raw);
}

/** جمع نمایشی با قانون محصول: حرفه‌ای ≥ استاندارد (همان ورودی) + عمق AI */
export function applyDiscoveryModeTypicalFloor(
  mode: DiscoveryAnalysisMode,
  typical: number,
  ordered: Record<DiscoveryAnalysisMode, number>,
  input: SyntheticCostInput,
  formulaSearchUsd: number,
): number {
  const round = (n: number) => Math.round(n * 1e4) / 1e4;
  if (mode === "smart") return round(Math.max(typical, ordered.smart));
  if (mode === "fast") return round(Math.max(typical, ordered.fast));
  if (mode === "standard") return round(Math.max(typical, ordered.standard, ordered.fast + 0.008));
  const stdSynthetic = syntheticTypicalUsdForMode("standard", input);
  const stdSearch = syntheticSearchUsdForMode("standard", input);
  const proSearch = syntheticSearchUsdForMode("professional", input);
  const serperGap = Math.max(0, stdSearch - proSearch);
  const formulaGap = Math.max(0, formulaSearchUsd - proSearch);
  const minPro = Math.max(
    ordered.professional,
    stdSynthetic + 0.026,
    typical + serperGap * 0.92 + 0.014,
    typical + formulaGap * 0.55 + 0.012,
  );
  return round(Math.max(typical, minPro));
}

export function resolveCurrentAnalysisMode(cfg: ScoringConfig): DiscoveryAnalysisMode {
  const m = cfg.discoveryRun?.analysisMode;
  return m === "fast" || m === "standard" || m === "professional" || m === "smart" ? m : "smart";
}