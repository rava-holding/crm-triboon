import type { BreakdownItem } from "./scoring";
import { classifyCriterionOutcome } from "./score-display";
import type { SeoDiscoveryScores, DiscoveryScoreAvailability } from "./seo-discovery-scores";
import type { ScoreFamilyResult } from "./scoring-engine-v3";
import type {
  CandidateEnrichmentState,
  EnrichmentCompletionPlan,
  EnrichmentCostClass,
  EnrichmentSectionAssessment,
  EnrichmentSectionCompleteness,
  EnrichmentSectionId,
} from "./candidate-enrichment";
import { ENRICHMENT_DISCOVERY_ALIGNED_BILLING } from "./candidate-enrichment";
import {
  formatDiscoverySubscoreDisplay,
  resolveDiscoveryFamilyDisplay,
  type DiscoveryFamilyDisplay,
} from "./discovery-score-display";
import { faNum } from "./format";

/** مسیر پولی در UI؛ تا تعرفه و تأیید مدیریتی، غیرفعال می‌ماند. */
export const ENRICHMENT_PAID_UI_ENABLED = false;
/** اجرای عملیات پولی enrichment از API؛ با `discovery.paidOperationsEnabled` و تعرفه هم‌راستا می‌شود. */
export const ENRICHMENT_PAID_EXECUTION_ENABLED = false;

export interface NeedFitDisplay {
  /** امتیاز نمایشی تطابق نیاز — بدون fallback به legacy وقتی v3 و displayScore=null */
  score: number | null;
  label: string;
  showRing: boolean;
  /** امتیاز اولویت عملیاتی legacy (همان score ذخیرهٔ کاندید برای مرتب‌سازی) */
  legacyOperationalScore: number;
  usesV3NeedFit: boolean;
}

export function resolveNeedFitDisplay(
  discoveryScores: SeoDiscoveryScores | null | undefined,
  legacyOperationalScore: number,
): NeedFitDisplay {
  const nf = discoveryScores?.scoreFamilies?.needFit;
  if (nf && discoveryScores?.scoreFamilies?.scoringEngineVersion === "v3") {
    const label = formatDiscoverySubscoreDisplay(nf.displayScore, "unknown", nf.status, { engineV3: true });
    return {
      score: nf.displayScore,
      label,
      showRing: nf.displayScore != null,
      legacyOperationalScore,
      usesV3NeedFit: true,
    };
  }
  const label = legacyOperationalScore > 0 ? faNum(legacyOperationalScore) : "نامشخص";
  return {
    score: legacyOperationalScore > 0 ? legacyOperationalScore : null,
    label,
    showRing: legacyOperationalScore > 0,
    legacyOperationalScore,
    usesV3NeedFit: false,
  };
}

export function resolveFamilyMetricDisplay(
  family: ScoreFamilyResult | undefined,
  legacyScore: number | null,
  legacyStatus: DiscoveryScoreAvailability,
  engineV3?: string | null,
): { score: number | null; label: string; showRing: boolean; historicalLegacyNote?: string | null } {
  const v3 = engineV3 === "v3";
  if (family && v3 && family.status !== "legacy") {
    const label = formatDiscoverySubscoreDisplay(family.displayScore, legacyStatus, family.status, {
      engineV3: true,
    });
    const historicalLegacyNote =
      family.displayScore == null && legacyScore != null && legacyScore > 0
        ? `امتیاز تاریخی کشف ${faNum(legacyScore)} — با شواهد v3 هم‌خوان نیست.`
        : null;
    return { score: family.displayScore, label, showRing: family.displayScore != null, historicalLegacyNote };
  }
  const label = formatDiscoverySubscoreDisplay(legacyScore, legacyStatus);
  return { score: legacyScore, label, showRing: legacyScore != null };
}

export function resolveSeoHealthDisplay(scores: SeoDiscoveryScores | null | undefined): DiscoveryFamilyDisplay {
  return resolveDiscoveryFamilyDisplay(scores, "seoHealth");
}

export function resolveSalesOpportunityDisplay(
  scores: SeoDiscoveryScores | null | undefined,
): DiscoveryFamilyDisplay {
  return resolveDiscoveryFamilyDisplay(scores, "salesOpportunity");
}

/** تطابق ضعیف (هم‌دسته / هم‌گروه) به‌عنوان اثبات محصول قطعی حساب نمی‌شود */
export function isStrongProductMatchCriterion(b: BreakdownItem): boolean {
  if (b.kind !== "product_match" || b.skipped || b.value == null || b.value <= 0) return false;
  const note = (b.note ?? "").trim();
  if (note === "هم‌دسته" || note.includes("هم‌گروه") || note.includes("هم‌دسته")) return false;
  if (b.value <= 0.6) return false;
  return true;
}

export function formatDiscoveryEngineFlagState(
  liveV3Enabled: boolean,
  snapshotEngine?: string | null,
): { liveLabel: string; snapshotLabel: string; showMismatchHint: boolean } {
  const snapV3 = snapshotEngine === "v3";
  const snapLegacy = snapshotEngine === "legacy" || (!!snapshotEngine && snapshotEngine !== "v3");
  return {
    liveLabel: liveV3Enabled ? "موتور v3 در سامانه: فعال" : "موتور v3 در سامانه: خاموش",
    snapshotLabel: snapV3 ? "امتیازدهی هنگام کشف: v3" : snapLegacy ? "امتیازدهی هنگام کشف: نسخهٔ قبلی" : "امتیازدهی هنگام کشف: نامشخص",
    showMismatchHint: (liveV3Enabled && snapLegacy) || (!liveV3Enabled && snapV3),
  };
}

/** دلیل پیشنهاد فقط از breakdown و شواهد ساختاریافته — نه aiReason و نه متن ساختگی */
export function buildStructuredRecommendationReason(breakdown: BreakdownItem[] | null | undefined): string | null {
  if (!breakdown?.length) return null;
  const ranked = breakdown
    .filter((b) => b.mode === "bonus" && !b.skipped && b.points > 0 && (b.kind !== "product_match" || isStrongProductMatchCriterion(b)))
    .sort((a, b) => b.points - a.points);
  if (!ranked.length) return null;
  const top = ranked.slice(0, 3);
  const parts = top.map((b) => {
    const note = b.note?.replace(/\s*\([^)]*\)\s*$/u, "").trim();
    return note ? `${b.label}: ${note}` : b.label;
  });
  return parts.join(" · ");
}

export function listPositiveProductEvidence(breakdown: BreakdownItem[] | null | undefined): string[] {
  if (!breakdown?.length) return [];
  const out: string[] = [];
  for (const b of breakdown) {
    if (isStrongProductMatchCriterion(b)) {
      out.push(b.note?.trim() || "تطابق محصول با نیاز ثبت‌شده در ارزیابی");
    }
    if (b.kind === "keyword" && !b.skipped && b.points > 0 && b.note) out.push(b.note.trim());
  }
  return [...new Set(out)].slice(0, 6);
}

function weakCriterionSummary(b: BreakdownItem): string | null {
  const { category, statusLabel } = classifyCriterionOutcome(b);
  const note = (typeof b.note === "string" ? b.note : "").replace(/\s*\([^)]*\)\s*$/u, "").trim();
  if (b.kind === "crm_history" && b.skipped) {
    if (/اتصال به CRM تریبون برقرار نیست/i.test(note)) {
      return `${b.label}: نیاز به اتصال CRM تریبون — چون اتصال برقرار نیست بررسی نشده`;
    }
    if (/سابقهٔ مشتری یا خرید تأیید نشده/i.test(note)) return `${b.label}: ${note}`;
    if (/خارج از سقف بررسی|هنوز از CRM پرسیده نشده/i.test(note)) return `${b.label}: ${note}`;
    if (/نبود یا بررسی نشد/i.test(note)) {
      return `${b.label}: نیاز به اتصال CRM تریبون — اتصال برقرار نیست یا هنوز بررسی نشده`;
    }
    if (note) return `${b.label}: ${note}`;
  }
  if (category === "unchecked" || category === "insufficient" || category === "timeout" || category === "service_error") {
    return note && note.length > 4 ? `${b.label}: ${note}` : `${b.label}: ${statusLabel}`;
  }
  return null;
}

export function listUnverifiedOrWeakFindings(
  breakdown: BreakdownItem[] | null | undefined,
  evidenceReview?: { status: "strong" | "partial" | "needs_review" } | null,
): string[] {
  const out: string[] = [];
  if (evidenceReview?.status === "needs_review") out.push("اعتبارسنجی شواهد: نیازمند بررسی کارشناس");
  if (evidenceReview?.status === "partial") out.push("اعتبارسنجی شواهد: شواهد جزئی");
  for (const b of breakdown ?? []) {
    const line = weakCriterionSummary(b);
    if (line) out.push(line);
    if (b.skipped && b.kind === "product_match") out.push(`${b.label}: هنوز تأیید نشده در ارزیابی`);
  }
  return [...new Set(out)].slice(0, 8);
}

export const ENRICHMENT_COMPLETENESS_LABEL: Record<
  EnrichmentSectionCompleteness,
  { label: string; hint: string }
> = {
  complete: { label: "کامل", hint: "شواهد تازه و قابل استفاده" },
  incomplete: { label: "ناقص", hint: "بخشی از داده موجود است؛ تکمیل مفید است" },
  stale: { label: "قدیمی", hint: "دادهٔ کش یا گزارش منقضی شده" },
  not_checked: { label: "بررسی‌نشده", hint: "هنوز در این بخش ارزیابی نشده" },
  failed: { label: "ناموفق", hint: "آخرین تلاش خطا داد یا نتیجهٔ معتبر نداشت" },
  unavailable: { label: "غیرفعال", hint: "در تنظیمات یا اتصال فعلی در دسترس نیست" },
};

export const ENRICHMENT_COST_LABEL: Record<EnrichmentCostClass, string> = {
  from_facts: "از دادهٔ موجود",
  cache_free: "بازیابی از کش (رایگان)",
  free_allowed: "رایگان",
  paid_api: "عملیات پولی",
  unavailable: "غیرفعال",
  unknown_cost: "هزینه نامشخص",
};

export function filterEnrichmentPlan(
  plan: EnrichmentCompletionPlan,
  selected: EnrichmentSectionId[],
): { sections: EnrichmentSectionAssessment[]; totals: EnrichmentCompletionPlan["totals"] } {
  const set = new Set(selected);
  const sections = plan.sections.filter((s) => set.has(s.id));
  let freeOperations = 0;
  let paidOperations = 0;
  let unknownCostOperations = 0;
  let maxRequests = 0;
  let estimatedUsdSum = 0;
  let hasUnknownUsd = false;
  for (const s of sections) {
    if (s.completeness === "complete") continue;
    if (s.completeness === "unavailable") continue;
    maxRequests += s.estimatedRequests;
    if (s.requiresPaidApproval) paidOperations += 1;
    else if (s.costClass === "free_allowed" || s.costClass === "cache_free" || s.costClass === "from_facts") freeOperations += 1;
    if (s.estimatedUsd === null && s.estimatedRequests > 0) {
      unknownCostOperations += 1;
      hasUnknownUsd = true;
    } else if (s.estimatedUsd != null) estimatedUsdSum += s.estimatedUsd;
  }
  return {
    sections,
    totals: {
      sectionsComplete: sections.filter((s) => s.completeness === "complete").length,
      sectionsActionable: sections.filter((s) => s.completeness !== "complete" && s.completeness !== "unavailable").length,
      freeOperations,
      paidOperations,
      unknownCostOperations,
      estimatedUsd: hasUnknownUsd ? null : estimatedUsdSum,
      maxRequests,
    },
  };
}

export function enrichmentSectionSelectableForRun(s: EnrichmentSectionAssessment): boolean {
  if (s.completeness === "unavailable") return false;
  if (s.requiresPaidApproval && !ENRICHMENT_PAID_UI_ENABLED) {
    if (ENRICHMENT_DISCOVERY_ALIGNED_BILLING) return true;
    return false;
  }
  if (s.requiresPaidApproval && s.estimatedUsd === null && !ENRICHMENT_DISCOVERY_ALIGNED_BILLING) return false;
  return true;
}

export function enrichmentRunPreview(
  plan: EnrichmentCompletionPlan,
  selected: EnrichmentSectionId[],
): {
  canSubmit: boolean;
  blockReason: string | null;
  needsPaidConfirm: boolean;
  selectedTotals: EnrichmentCompletionPlan["totals"];
} {
  const { totals, sections } = filterEnrichmentPlan(plan, selected);
  if (!selected.length) {
    return { canSubmit: false, blockReason: "حداقل یک بخش را انتخاب کنید", needsPaidConfirm: false, selectedTotals: totals };
  }
  const runnable = sections.filter((s) => s.completeness !== "complete" && enrichmentSectionSelectableForRun(s));
  if (!runnable.length) {
    return { canSubmit: false, blockReason: "بخش‌های انتخاب‌شده قابل اجرا نیستند یا کامل‌اند", needsPaidConfirm: false, selectedTotals: totals };
  }
  const needsPaid = runnable.some((s) => s.requiresPaidApproval);
  if (
    needsPaid &&
  !ENRICHMENT_DISCOVERY_ALIGNED_BILLING &&
    (!ENRICHMENT_PAID_UI_ENABLED || totals.unknownCostOperations > 0 || totals.estimatedUsd === null)
  ) {
    return {
      canSubmit: false,
      blockReason: "عملیات پولی تا تعریف تعرفه و تأیید بودجهٔ مدیریتی در دسترس نیست",
      needsPaidConfirm: false,
      selectedTotals: totals,
    };
  }
  return {
    canSubmit: true,
    blockReason: null,
    needsPaidConfirm: needsPaid,
    selectedTotals: totals,
  };
}

export interface ScoreTimelineEntry {
  kind: "discovery_initial" | "enrichment_rescore";
  label: string;
  scores: SeoDiscoveryScores;
  at: string | null;
}

export function buildScoreTimeline(
  current: SeoDiscoveryScores | null | undefined,
  enrichment: CandidateEnrichmentState | null | undefined,
): ScoreTimelineEntry[] {
  const out: ScoreTimelineEntry[] = [];
  const snap = enrichment?.discoveryScoreSnapshot;
  if (snap) {
    out.push({
      kind: "discovery_initial",
      label: "ارزیابی اولیهٔ کشف",
      scores: snap,
      at: enrichment?.discoveryFactsCapturedAt ?? null,
    });
  }
  const updated = enrichment?.enrichmentScores;
  if (updated && updated !== snap) {
    out.push({
      kind: "enrichment_rescore",
      label: "آخرین ارزیابی پس از تکمیل اطلاعات",
      scores: updated,
      at: enrichment?.rescoredAt ?? null,
    });
  }
  if (!out.length && current) {
    out.push({ kind: "discovery_initial", label: "ارزیابی ذخیره‌شده", scores: current, at: null });
  }
  return out;
}

export function confidencePercentLabel(confidence: number | null | undefined, asV3Family = false): string {
  if (confidence == null || !Number.isFinite(confidence)) return "نامشخص";
  const pct = Math.round(confidence * 100);
  return asV3Family ? `${faNum(pct)}٪ اعتبار شواهد` : `${faNum(pct)}٪`;
}