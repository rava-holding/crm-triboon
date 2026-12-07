import type { CandidateEnrichmentState, EnrichmentSectionId, EnrichmentSectionRunState, SeoDiscoveryScores } from "@triboon/shared";

export function readEnrichmentState(facts: Record<string, unknown>): CandidateEnrichmentState {
  const raw = facts.enrichment as CandidateEnrichmentState | undefined;
  return {
    sections: raw?.sections ?? {},
    discoveryScoreSnapshot: raw?.discoveryScoreSnapshot,
    discoveryFactsCapturedAt: raw?.discoveryFactsCapturedAt,
    scoringEngineVersion: raw?.scoringEngineVersion ?? null,
    lastRunId: raw?.lastRunId ?? null,
    enrichmentScores: raw?.enrichmentScores,
    rescoredAt: raw?.rescoredAt ?? null,
  };
}

export function ensureDiscoverySnapshot(facts: Record<string, unknown>, jobFinishedAt?: string | null): CandidateEnrichmentState {
  const state = readEnrichmentState(facts);
  if (!state.discoveryScoreSnapshot && facts.discoveryScores) {
    state.discoveryScoreSnapshot = facts.discoveryScores as SeoDiscoveryScores;
    state.discoveryFactsCapturedAt = jobFinishedAt ?? new Date().toISOString();
    const ds = facts.discoveryScores as SeoDiscoveryScores;
    state.scoringEngineVersion = ds.scoreFamilies?.scoringEngineVersion ?? null;
  }
  return state;
}

export function writeEnrichmentState(facts: Record<string, unknown>, state: CandidateEnrichmentState): Record<string, unknown> {
  return { ...facts, enrichment: state };
}

export function patchSectionState(
  state: CandidateEnrichmentState,
  id: EnrichmentSectionId,
  patch: Partial<EnrichmentSectionRunState>,
): void {
  state.sections[id] = { ...(state.sections[id] ?? { status: "idle" }), ...patch };
}