import {
  applyV3ToDiscoveryScores, computeScoreFamiliesV3, computeSeoDiscoveryScores, DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
  effectiveSeoDiscoveryWeights, sanitizeConfig, type CandidateFacts, type ScoringConfig,
} from "@triboon/shared";
import { rankAll } from "../scoring/rank";

// Both writers call this under the candidate lock. Never score a queued scan as zero.
export function scoreOffpage(facts: CandidateFacts, snapshot: ScoringConfig | null) {
  if (!snapshot || !facts.domain || facts.seo?.authorityPending || facts.seo?.scan?.status !== "done") return;
  const cfg = sanitizeConfig(snapshot);
  const old = facts.discoveryScores;
  if (old?.tribunePurchases) {
    const { weights, disabled } = effectiveSeoDiscoveryWeights(cfg.discoveryRun, old.weightsSnapshot ?? DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS);
    // Reuse the purchase and policy decisions captured at discovery time.
    const base = old.weightsSnapshot ? {
      ...computeSeoDiscoveryScores({
        report: facts.seoAnalysis, seoFacts: facts.seo, textMatch: facts.textMatch ?? null,
        purchases: old.tribunePurchases, weights, disabledSeoDiscovery: [...disabled], barterRules: [],
      }),
      barterEligibility: old.barterEligibility, barterReason: old.barterReason,
    } : old;
    facts.discoveryScores = old.scoreFamilies ? applyV3ToDiscoveryScores(base, computeScoreFamiliesV3({
      cfg, facts, seoFacts: facts.seo, report: facts.seoAnalysis, purchases: old.tribunePurchases,
      deals: facts.deals, partner: facts.partner, weights, disabledSeoDiscovery: [...disabled],
      snapshot: cfg.discoveryRun?.scoringV3,
    })) : base;
  }
  if (!cfg.criteria.some(c => c.kind === "seo_activity" && c.enabled && c.weight > 0)) return;
  const [rank] = rankAll(cfg, [{ domain: facts.domain, name: facts.name, sources: [], rank: null, evidence: [] }],
    [facts], { keepExcluded: true });
  facts.scoreConfidence = rank.confidence;
  return { score: rank.score, breakdown: rank.breakdown, aiReason: rank.reason };
}
