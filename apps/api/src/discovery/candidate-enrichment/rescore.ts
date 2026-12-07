import {
  effectiveSeoDiscoveryWeights,
  parseSeoDiscoveryScoreWeights,
  sanitizeConfig,
  SEO_DISCOVERY_WEIGHT_SETTING_KEY,
  stampScoringV3DiscoveryRun,
  type ScoringConfig,
  type SeoDiscoveryScores,
} from "@triboon/shared";
import type { AppDeps } from "../../context";
import { readSetting } from "../../routes/settings";
import { loadProfile } from "../../scoring/profiles";
import { discoveryJobs } from "../../db/schema";
import { eq } from "drizzle-orm";
import { attachScoreEngineV3ForRanked } from "../../scoring/attach-score-engine-v3";
import { attachSeoDiscoveryScores } from "../../scoring/seo-discovery-scores";
import { buildFacts, rankAll, type RawCandidate } from "../../scoring/rank";
import { loadNeedForManualRescore } from "../../scoring/need-snapshot";
import { readEnrichmentState, writeEnrichmentState } from "./state";
import type { CandidateRow } from "./access";

/** امتیازدهی مجدد فقط از شواهد موجود — بدون attachSiteText/AI/SEO fetch */
export async function rescoreCandidateFromEvidence(deps: AppDeps, row: CandidateRow): Promise<Record<string, unknown>> {
  const facts = { ...(row.facts ?? {}) };
  const state = readEnrichmentState(facts);
  const initialScores = state.discoveryScoreSnapshot ?? (facts.discoveryScores as SeoDiscoveryScores | undefined);

  const [job] = await deps.db.select({ profileSnapshot: discoveryJobs.profileSnapshot, profileId: discoveryJobs.profileId })
    .from(discoveryJobs).where(eq(discoveryJobs.id, row.jobId)).limit(1);

  const profile = await loadProfile(deps.db, job?.profileId ?? null);
  let cfg: ScoringConfig = job?.profileSnapshot ? sanitizeConfig(job.profileSnapshot) : sanitizeConfig(profile.config);
  const v3On = (await readSetting(deps.db, "discovery.scoringEngineV3")) === true
    || cfg.discoveryRun?.scoringEngineVersion === "v3";

  if (v3On) {
    const weightsRaw = await readSetting(deps.db, SEO_DISCOVERY_WEIGHT_SETTING_KEY);
    const globalWeights = parseSeoDiscoveryScoreWeights(weightsRaw);
    const { weights: scoreWeights, disabled } = effectiveSeoDiscoveryWeights(cfg.discoveryRun, globalWeights);
    cfg = stampScoringV3DiscoveryRun(cfg, scoreWeights, [...disabled]);
  }

  const f = facts;
  const raw: RawCandidate = {
    name: row.name,
    domain: row.domain,
    city: null,
    foundBy: f.foundBy as RawCandidate["foundBy"],
    sources: (f.sources as string[]) ?? [],
    searchedSources: f.searchedSources as number | undefined,
    rank: (f.rank as number | null) ?? null,
    evidence: (f.evidence as string[]) ?? [],
    existingSupplierId: row.existingSupplierId,
    siteText: (f.siteText as string | null) ?? null,
    external: f.external as RawCandidate["external"],
    seo: f.seo as RawCandidate["seo"],
    seoAnalysis: f.seoAnalysis as RawCandidate["seoAnalysis"],
    seoAnalysisNote: (f.seoAnalysisNote as string | null) ?? null,
  };

  const liveNeed = await loadNeedForManualRescore(deps, row.requestId);
  const buildOpts = { need: liveNeed };
  const phase2 = (await readSetting(deps.db, "discovery.seoInsightsPhase2")) === true;

  if (phase2) {
    await attachSeoDiscoveryScores(deps, row.requestId, [raw], { scoringConfig: cfg, need: liveNeed, refreshV3: false }).catch(() => undefined);
  }

  const builtFacts = await buildFacts(deps, row.requestId, [raw], buildOpts);
  const ranked = rankAll(cfg, [raw], builtFacts, { keepExcluded: true });

  if (v3On) {
    ranked[0].facts = { ...ranked[0].facts, ...builtFacts[0] };
    await attachScoreEngineV3ForRanked(deps, row.requestId, ranked, cfg, { includeLegacyPhase2: phase2 });
  }

  const scored = ranked[0]?.facts.discoveryScores as SeoDiscoveryScores | undefined;
  if (scored) {
    state.enrichmentScores = scored;
    state.rescoredAt = new Date().toISOString();
  }

  if (initialScores) {
    facts.discoveryScores = initialScores;
  }

  return writeEnrichmentState(facts, state);
}