import type { DiscoveryAnalysisExecution, ScoringConfig } from "@triboon/shared";
import type { PlannedSearchCredits } from "./search-cost-plan";

export type DiscoveryCostManifest = {
  mode: string;
  modeLabel: string;
  maxResults: number;
  googlePhrases: number;
  sources: { google: boolean; aiSearch: boolean; torob: boolean; emalls: boolean; webReach: boolean };
  executionAi: DiscoveryAnalysisExecution | null;
  executionSearch: DiscoveryAnalysisExecution | null;
  searchCredits: PlannedSearchCredits;
  serperTariffUsdPerCredit: number | null;
  formulaUsdTypical: number;
  formulaUsdByMode: Record<string, number>;
  lineItemsFa: string[];
};

export function buildDiscoveryCostManifest(opts: {
  cfg: ScoringConfig;
  modeLabel: string;
  execAi: DiscoveryAnalysisExecution | null;
  execSearch: DiscoveryAnalysisExecution | null;
  credits: PlannedSearchCredits;
  usdPerCredit: number | null;
  formulaUsdTypical: number;
  formulaUsdByMode: Record<string, number>;
  googlePhrases: number;
  reachOn: boolean;
  itemsFa: string[];
}): DiscoveryCostManifest {
  const s = opts.cfg.sources;
  return {
    mode: opts.execAi?.mode ?? opts.cfg.discoveryRun?.analysisMode ?? "fast",
    modeLabel: opts.modeLabel,
    maxResults: opts.cfg.maxResults,
    googlePhrases: opts.googlePhrases,
    sources: {
      google: !!s.google,
      aiSearch: !!(s.ai && s.aiModels?.length),
      torob: !!s.torob,
      emalls: !!s.emalls,
      webReach: !!(s.web && opts.reachOn),
    },
    executionAi: opts.execAi,
    executionSearch: opts.execSearch,
    searchCredits: opts.credits,
    serperTariffUsdPerCredit: opts.usdPerCredit,
    formulaUsdTypical: opts.formulaUsdTypical,
    formulaUsdByMode: opts.formulaUsdByMode,
    lineItemsFa: opts.itemsFa,
  };
}