import {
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

function searchUsdFromCredits(credits: PlannedSearchCredits, usdPerCredit: number | null, oprReserveUsd: number): number {
  if (!usdPerCredit) return oprReserveUsd;
  return (
    (credits.discovery + credits.offpage + credits.visibility + credits.brand + credits.retry) * usdPerCredit + oprReserveUsd
  );
}

function aiUsdForExec(input: SyntheticCostInput, exec: DiscoveryAnalysisExecution): number {
  const { maxResults, enrichTop, scoringUsdPerCall, profileUsdPerCall, insightUsdPerPass, seoInsightsOn } = input;
  const insights = Math.min(maxResults, exec.insightsTarget);
  const scoreN = Math.max(1, insights);
  let ai = input.queryGenUsd + input.aiSearchUsd + scoringUsdPerCall * scoreN;
  const profileCalls =
    enrichTop > 0 ? Math.min(scoreN, maxResults, enrichTop, insights) : 0;
  ai += profileUsdPerCall * profileCalls;
  if (seoInsightsOn && insights > 0) {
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

export function syntheticTypicalUsdForMode(mode: DiscoveryAnalysisMode, input: SyntheticCostInput): number {
  const run = stampAnalysisExecutionOnRun({ analysisMode: mode }, input.maxResults);
  const execAi = run.analysisExecution!;
  /** جست‌وجوی وب مثل runner (حرفه‌ای: Serper محدود)؛ کار مدل مثل snapshot کامل */
  const execSearch = analysisExecutionClampPaidSeo(execAi)!;
  const credits = plannedSearchCredits({
    googleSource: input.googleSource,
    googlePhrases: input.googlePhrases,
    maxResults: input.maxResults,
    exec: execSearch,
    openPageRankConfigured: input.oprReserveUsd > 0,
  });
  const search = searchUsdFromCredits(credits, input.usdPerCredit, input.oprReserveUsd);
  const ai = aiUsdForExec(input, execAi);
  return Math.round((search + ai) * 1e4) / 1e4;
}

/** ترتیب منطقی سریع ≤ استاندارد ≤ حرفه‌ای روی برآورد سبک (بدون DB) */
export function enforceModeCostOrdering(totals: Record<DiscoveryAnalysisMode, number>): Record<DiscoveryAnalysisMode, number> {
  const fast = Math.max(0, totals.fast);
  const standard = Math.max(totals.standard, fast + 0.008);
  const professional = Math.max(totals.professional, standard + 0.028);
  return { fast, standard, professional };
}

export function syntheticOrderedTotals(input: SyntheticCostInput): Record<DiscoveryAnalysisMode, number> {
  const raw: Record<DiscoveryAnalysisMode, number> = {
    fast: syntheticTypicalUsdForMode("fast", input),
    standard: syntheticTypicalUsdForMode("standard", input),
    professional: syntheticTypicalUsdForMode("professional", input),
  };
  return enforceModeCostOrdering(raw);
}

export function resolveCurrentAnalysisMode(cfg: ScoringConfig): DiscoveryAnalysisMode {
  const m = cfg.discoveryRun?.analysisMode;
  return m === "fast" || m === "standard" || m === "professional" ? m : "fast";
}