import {
  aiCriteria,
  scoreCandidate,
  type BreakdownItem,
  type CandidateFacts,
  type ScoringConfig,
} from "@triboon/shared";
import type { Ranked } from "../scoring/rank";

const AI_PENDING_NOTE = "پاسخ هوشمند نیامده";

/** امتیاز بدون معیارهای AI — فقط برای تشخیص؛ در DB ذخیره نمی‌شود. */
export function scoreExcludingAiCriteria(cfg: ScoringConfig, facts: CandidateFacts) {
  const muted: ScoringConfig = {
    ...cfg,
    criteria: cfg.criteria.map((c) => (c.enabled && c.kind === "ai" ? { ...c, enabled: false } : c)),
  };
  return scoreCandidate(muted, facts);
}

export function aiCriteriaPendingInBreakdown(cfg: ScoringConfig, breakdown: BreakdownItem[]): boolean {
  const ids = aiCriteria(cfg);
  if (!ids.length) return false;
  return ids.every((c) => {
    const b = breakdown.find((x) => x.id === c.id);
    return b?.skipped === true && (b.note?.includes(AI_PENDING_NOTE) ?? false);
  });
}

/** شواهد غیر-AI که کاندید را «بالقوه مرتبط» می‌کند؛ بدون ساخت امتیاز مصنوعی. */
export function hasNonAiRelevanceSignal(facts: CandidateFacts, breakdown: BreakdownItem[]): boolean {
  if (facts.exactProduct || facts.productNameMatch || facts.sameCategory) return true;
  if ((facts.evidenceTextMatch ?? 0) >= 0.35 || (facts.textMatch ?? 0) >= 0.35) return true;
  return breakdown.some(
    (b) => b.kind !== "ai" && b.mode === "bonus" && !b.skipped && b.value != null && b.value >= 0.5,
  );
}

/**
 * پذیرش برای qualify / ذخیرهٔ zودهنگام v2:
 * - عادی: امتیاز ≥ minScore
 * - با defer AI: زیر minScore فقط اگر AI هنوز نیامده، حذف نشده، و شواهد غیر-AI مرتبط دارد
 */
export function passesQualifyMinScoreAdmission(
  cfg: ScoringConfig,
  row: Pick<Ranked, "excluded" | "score" | "breakdown" | "facts">,
  deferDiscoveryScore: boolean,
): boolean {
  if (row.excluded) return false;
  if (row.score >= cfg.minScore) return true;
  if (!deferDiscoveryScore) return false;
  if (!aiCriteria(cfg).length) return false;
  if (!aiCriteriaPendingInBreakdown(cfg, row.breakdown)) return false;
  if (!hasNonAiRelevanceSignal(row.facts, row.breakdown)) return false;
  const sansAi = scoreExcludingAiCriteria(cfg, row.facts);
  return !sansAi.excluded;
}

export function filterRankedForV2Admission(cfg: ScoringConfig, ranked: Ranked[]): Ranked[] {
  return ranked.filter((t) => passesQualifyMinScoreAdmission(cfg, t, true));
}

/** کشف هوشمند: بدون defer AI؛ فقط امتیاز و گیت محصول. */
export function filterRankedForSmartAdmission(cfg: ScoringConfig, ranked: Ranked[]): Ranked[] {
  return ranked.filter((t) => !t.excluded && t.score >= cfg.minScore);
}

function withoutHardReject(ranked: Ranked[]): Ranked[] {
  return ranked.filter((t) => !t.facts?.evidenceReview?.hardReject);
}

/** فیلتر پذیرش برای ذخیرهٔ جزئی هنگام deadline — Legacy: امتیاز ≥ minScore؛ V2: همان گیت defer-AI. */
export function filterRankedForPartialSaveAdmission(
  cfg: ScoringConfig,
  ranked: Ranked[],
  pipelineV2: boolean,
): Ranked[] {
  const base = withoutHardReject(ranked);
  if (pipelineV2) return filterRankedForV2Admission(cfg, base);
  return base.filter((t) => !t.excluded && t.score >= cfg.minScore);
}