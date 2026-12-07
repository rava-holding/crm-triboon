import {
  applyV3ToDiscoveryScores,
  computeScoreFamiliesV3,
  computeSeoDiscoveryScores,
  defaultV3RunSnapshot,
  effectiveSeoDiscoveryWeights,
  evaluateBarterEligibility,
  parseBarterEligibilityRules,
  parseSeoDiscoveryScoreWeights,
  SEO_DISCOVERY_WEIGHT_SETTING_KEY,
  type ScoringConfig,
  type SeoDiscoveryScores,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";
import type { Ranked } from "./rank";
import { loadTribunePurchases, supplierDoNotContact } from "./seo-discovery-scores";

export async function isScoringEngineV3Enabled(deps: AppDeps, cfg?: ScoringConfig): Promise<boolean> {
  return (await readSetting(deps.db, "discovery.scoringEngineV3")) === true
    || cfg?.discoveryRun?.scoringEngineVersion === "v3";
}

/** Need Fit (و در صورت وجود داده، SEO/Sales v3) برای همهٔ کاندیداهای قابل ذخیره — مستقل از phase2 */
export async function attachScoreEngineV3ForRanked(
  deps: AppDeps,
  _requestId: number,
  ranked: Ranked[],
  cfg: ScoringConfig,
  opts?: { includeLegacyPhase2?: boolean },
): Promise<void> {
  const v3On = await isScoringEngineV3Enabled(deps, cfg);
  if (!v3On) return;
  const savable = ranked.filter((r) => !r.excluded);
  if (!savable.length) return;
  const weightsRaw = await readSetting(deps.db, SEO_DISCOVERY_WEIGHT_SETTING_KEY);
  const globalWeights = parseSeoDiscoveryScoreWeights(weightsRaw);
  const { weights: scoreWeights, disabled } = effectiveSeoDiscoveryWeights(cfg.discoveryRun, globalWeights);
  const rulesRaw = await readSetting(deps.db, "discovery.barterEligibilityRules");
  const barterRules = parseBarterEligibilityRules(rulesRaw);
  const legacyPhase2 = opts?.includeLegacyPhase2 === true;

  for (const row of savable) {
    const raw = row.raw;
    const facts = row.facts;
    const purchases = await loadTribunePurchases(deps, raw.domain, raw.name);
    const dnc = await supplierDoNotContact(deps, raw.domain);
    const emptyBreakdown: SeoDiscoveryScores["breakdown"] = {
      seoHealth: { internal: null, technical: null, external: null, google: null, weighted: null, weightsUsed: {} },
      salesOpportunity: {
        needFit: null,
        commercial: null,
        tribuneServiceGap: null,
        purchaseContext: null,
        weighted: null,
        weightsUsed: {},
      },
      coverageNotes: [],
    };
    let scores: SeoDiscoveryScores;
    if (legacyPhase2) {
      scores = computeSeoDiscoveryScores({
        report: raw.seoAnalysis,
        seoFacts: raw.seo,
        textMatch: facts.textMatch ?? null,
        purchases,
        barterRules,
        doNotContact: dnc,
        weights: scoreWeights,
        disabledSeoDiscovery: [...disabled],
      });
    } else {
      const barter = evaluateBarterEligibility({ rules: barterRules, purchases, doNotContact: dnc });
      scores = {
        seoHealthScore: null,
        seoHealthStatus: "unknown",
        salesOpportunityScore: null,
        salesOpportunityStatus: "unknown",
        analysisCoverage: 0,
        analysisConfidence: 0,
        barterEligibility: barter.status,
        barterReason: barter.reason,
        tribunePurchases: purchases,
        breakdown: emptyBreakdown,
      };
    }
    const snapshot = cfg.discoveryRun?.scoringV3 ?? defaultV3RunSnapshot(scoreWeights, [...disabled]);
    const families = computeScoreFamiliesV3({
      cfg,
      facts,
      report: raw.seoAnalysis,
      seoFacts: raw.seo,
      purchases,
      deals: facts.deals ?? null,
      partner: facts.partner ?? null,
      weights: scoreWeights,
      disabledSeoDiscovery: [...disabled],
      snapshot,
    });
    scores = applyV3ToDiscoveryScores(scores, families);
    raw.discoveryScores = scores;
    facts.discoveryScores = scores;
  }
}