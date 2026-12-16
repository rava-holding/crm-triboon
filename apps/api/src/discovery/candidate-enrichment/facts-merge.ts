import type { EnrichmentSectionId, SeoFacts, SeoAnalysisReport } from "@triboon/shared";
import { readEnrichmentState, writeEnrichmentState } from "./state";

function reportSectionOk(report: SeoAnalysisReport | undefined, section: "internal" | "technical" | "google"): boolean {
  if (!report || report.status === "error") return false;
  if (section === "internal") return !!report.internal;
  if (section === "technical") return !!report.technical;
  return !!(report.google?.keywords?.length);
}

/** فقط بخش‌های درخواستی به‌روز می‌شوند؛ نسخهٔ قدیمی‌تر جایگزین نمی‌شود */
export function mergeSeoAnalysisForSections(
  prev: SeoAnalysisReport | undefined,
  next: SeoAnalysisReport,
  sections: EnrichmentSectionId[],
): SeoAnalysisReport {
  if (next.status === "error") return prev ?? next;
  const wantOnPage = sections.includes("on_page_seo");
  const wantTech = sections.includes("technical_seo");
  const wantGoogle = sections.includes("google_visibility");
  const base: SeoAnalysisReport = prev && prev.status !== "error" ? { ...prev } : { ...next };
  if (wantOnPage && reportSectionOk(next, "internal")) {
    base.internal = next.internal;
    base.technologies = next.technologies;
    base.multiPage = next.multiPage;
  }
  if (wantTech && reportSectionOk(next, "technical")) base.technical = next.technical;
  if (wantGoogle && reportSectionOk(next, "google")) base.google = next.google;
  if (wantGoogle && next.external) base.external = next.external;
  base.analyzedAt = next.analyzedAt;
  const full =
    reportSectionOk(base, "internal")
    && reportSectionOk(base, "technical")
    && reportSectionOk(base, "google")
    && !!base.external;
  base.status = full && next.status === "ok" ? "ok" : "partial";
  return base;
}

export function mergeCandidateFactsAfterEnrichment(
  existing: Record<string, unknown> | null,
  patch: Record<string, unknown>,
  scoreUnchanged: boolean,
): Record<string, unknown> {
  const prev = existing ?? {};
  const prevEnrichment = readEnrichmentState(prev);
  const nextEnrichment = readEnrichmentState(patch);
  const mergedEnrichment = {
    ...prevEnrichment,
    ...nextEnrichment,
    discoveryScoreSnapshot: prevEnrichment.discoveryScoreSnapshot ?? nextEnrichment.discoveryScoreSnapshot,
    discoveryFactsCapturedAt: prevEnrichment.discoveryFactsCapturedAt ?? nextEnrichment.discoveryFactsCapturedAt,
    scoringEngineVersion: prevEnrichment.scoringEngineVersion ?? nextEnrichment.scoringEngineVersion,
    sections: { ...prevEnrichment.sections, ...nextEnrichment.sections },
  };
  const out: Record<string, unknown> = {
    ...prev,
    ...patch,
    enrichment: mergedEnrichment,
  };
  if (prev.seo && patch.seo == null) out.seo = prev.seo;
  // The domain worker owns publication evidence. Manual SEO can finish later
  // with an old copy of the card, but can still add domain authority metrics.
  const current = prev.seo as SeoFacts | undefined;
  const incoming = patch.seo as SeoFacts | undefined;
  if (current?.scan) {
    out.seo = { ...current, opr: incoming?.opr ?? current.opr,
      ahrefsDr: incoming?.ahrefsDr ?? current.ahrefsDr,
      opsProfileScore: incoming?.opsProfileScore ?? current.opsProfileScore };
    out.seoActivityStatus = prev.seoActivityStatus;
    out.seoNote = prev.seoNote;
  }
  if (prev.seoAnalysis && patch.seoAnalysis == null) out.seoAnalysis = prev.seoAnalysis;
  if (scoreUnchanged && prev.discoveryScores) out.discoveryScores = prev.discoveryScores;
  if (prevEnrichment.discoveryScoreSnapshot) {
    out.discoveryScores = prev.discoveryScores ?? prevEnrichment.discoveryScoreSnapshot;
  }
  return writeEnrichmentState(out, mergedEnrichment);
}