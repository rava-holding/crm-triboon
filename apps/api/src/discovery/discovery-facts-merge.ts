import { mergeCandidateFactsAfterEnrichment } from "./candidate-enrichment/facts-merge";

/** به‌روزرسانی facts ذخیره‌شده پس از insights بدون حذف seoAnalysis یا اسنپ‌شات کشف */
export function mergeDiscoveryRankedFactsForDbRefresh(
  existing: Record<string, unknown> | null | undefined,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const prev = existing ?? {};
  const merged = mergeCandidateFactsAfterEnrichment(prev, incoming, true);
  if (prev.seoAnalysis && incoming.seoAnalysis == null) {
    merged.seoAnalysis = prev.seoAnalysis;
  }
  if (prev.seo && incoming.seo == null) merged.seo = prev.seo;
  if (prev.discoveryScores && incoming.discoveryScores == null) {
    merged.discoveryScores = prev.discoveryScores;
  }
  if (prev.scoreEngineV3 && incoming.scoreEngineV3 == null) {
    merged.scoreEngineV3 = prev.scoreEngineV3;
  }
  if (prev.evaluationInitial) merged.evaluationInitial = prev.evaluationInitial;
  if (prev.evaluationSupplemental && incoming.evaluationSupplemental == null) {
    merged.evaluationSupplemental = prev.evaluationSupplemental;
  }
  return merged;
}