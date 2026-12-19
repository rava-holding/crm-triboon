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
import { ENRICHMENT_DISCOVERY_ALIGNED_BILLING, ENRICHMENT_OFFPAGE_DISCOVERY_BUSY_NOTE } from "./candidate-enrichment";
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

/** دلیل امتیاز حلقهٔ «تطابق با نیاز» از همان معیارهایی که عدد را ساخته‌اند. */
export function explainNeedFitScore(
  discoveryScores: SeoDiscoveryScores | null | undefined,
  legacyScore: number,
  breakdown: BreakdownItem[] | null | undefined,
): string {
  const nf = discoveryScores?.scoreFamilies?.needFit;
  if (nf && discoveryScores?.scoreFamilies?.scoringEngineVersion === "v3") {
    if (nf.displayScore == null) {
      return nf.status === "insufficient_evidence"
        ? "شواهد تطابق برای یک عدد قابل‌نمایش کافی نیست. حلقه فقط وقتی نمایش داده می‌شود که پوشش معیارها به حد موتور برسد."
        : "امتیاز تطابق هنوز قطعی نیست و به‌صورت عدد نهایی نشان داده نمی‌شود.";
    }
    const measured = nf.criteriaBreakdown.filter((c) => c.state === "measured" && (c.note || c.value != null));
    const lines = [`این ${faNum(nf.displayScore)} تطابق تأمین‌کننده با همین نیاز است، نه امتیاز سئو.`];
    if (nf.status === "provisional") lines.push("وضعیت شواهد موقت است؛ پوشش معیارها هنوز کامل نیست.");
    if (!measured.length) lines.push("جزئیات تک‌تک معیارها در این نتیجه ذخیره نشده.");
    else {
      lines.push("معیارهایی که در عدد آمده‌اند:");
      for (const c of measured.slice(0, 6)) {
        const pct = c.value == null ? "" : faNum(Math.round(c.value <= 1 ? c.value * 100 : c.value));
        const note = c.note?.trim();
        lines.push(`${c.label}${pct ? ` ${pct} از ۱۰۰` : ""}${note ? ` — ${note.slice(0, 140)}` : ""}`);
      }
    }
    return lines.join("\n");
  }
  const used = (breakdown ?? []).filter((b) => !b.skipped && b.mode !== "penalty" && (b.points > 0 || b.note));
  const lines = [`این ${faNum(legacyScore)} امتیاز اولویت کشف برای همین نیاز است و از معیارهای پروفایل امتیازدهی همین اجرا آمده.`];
  if (!used.length) lines.push("ریز معیارها برای این نتیجه ذخیره نشده.");
  else for (const b of used.slice(0, 6)) lines.push(`${b.label}: ${b.note?.trim() ? b.note.trim().slice(0, 140) : `${faNum(b.points)} امتیاز`}`);
  return lines.join("\n");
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
  if (b.kind === "ai" && (category === "unchecked" || category === "insufficient" || /پاسخ هوشمند نیامده/i.test(note))) {
    return "ارزیابی متن با هوش مصنوعی: هنوز برای این فروشگاه اجرا نشده یا جواب معتبر نرسیده — روی تطابق محصول و دادهٔ سایت تکیه کنید؛ در صورت نیاز «امتیازدهی دوباره» بزنید.";
  }
  if (b.kind === "multi_source" && (category === "unchecked" || category === "insufficient" || /یک منبع|تنها/i.test(note))) {
    return "یافتن در چند منبع: فقط در یک منبع جست‌وجو (مثل ترب یا گوگل) دیده شده — در چند منبع بودن یعنی تصادفی نیست؛ با کشف بعدی یا منابع بیشتر تقویت می‌شود.";
  }
  if (b.kind === "seo_activity" && (b.skipped || category === "unchecked" || category === "insufficient")) {
    if (/تنظیمات|فعال نیست|بررسی نشد/i.test(note)) {
      return "بک‌لینک و رپورتاژ: در همین کشف بررسی نشده (محدودیت زمان یا خاموش بودن مرحله) — از تب «تحلیل سئو» می‌توانید جست‌وجو یا تکمیل انجام دهید. صفر شواهد ≠ نبود لینک در کل وب.";
    }
    return note && note.length > 4 ? `بک‌لینک و رپورتاژ: ${note}` : "بک‌لینک و رپورتاژ: هنوز شواهد کافی در این اجرا ثبت نشده — تکمیل در تب تحلیل سئو ممکن است.";
  }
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
  incomplete: { label: "ناقص", hint: "بخشی از داده موجود است؛ اجرای تکمیل بقیه را پر می‌کند" },
  stale: { label: "قدیمی", hint: "دادهٔ کش یا گزارش منقضی شده؛ به‌روزرسانی توصیه می‌شود" },
  not_checked: { label: "بررسی‌نشده", hint: "هنوز برای این بخش کاری انجام نشده" },
  failed: { label: "خطا در آخرین تلاش", hint: "دلیل دقیق در خط زیر آمده است" },
  unavailable: { label: "غیرفعال", hint: "در تنظیمات یا حالت کشف فعلی این بخش اجرا نمی‌شود" },
};

/** توضیح خوانا برای هر ردیف تکمیل — ترکیب وضعیت برنامه و آخرین اجرا */
export function enrichmentSectionDisplayHint(
  s: EnrichmentSectionAssessment,
  run?: import("./candidate-enrichment").EnrichmentSectionRunState | null,
): string {
  const base = ENRICHMENT_COMPLETENESS_LABEL[s.completeness];
  const parts: string[] = [];
  if (s.note?.trim()) parts.push(s.note.trim());
  else parts.push(base.hint);
  if (run?.status === "running") parts.push("هم‌اکنون در حال اجرا…");
  else if (run?.status === "queued") parts.push("در صف اجرای تکمیل…");
  if (run?.error?.trim()) parts.push(`پیام سیستم: ${run.error.trim()}`);
  else if (run?.status === "done" && run.fromCache) parts.push("آخرین بار از کش بازیابی شد (بدون درخواست تازه)");
  return parts.join(" · ");
}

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
  if (s.note === ENRICHMENT_OFFPAGE_DISCOVERY_BUSY_NOTE) return false;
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
    const offpageBusy = sections.some((s) => s.id === "backlink_evidence" && s.note === ENRICHMENT_OFFPAGE_DISCOVERY_BUSY_NOTE);
    const blockReason = offpageBusy && selected.includes("backlink_evidence")
      ? "بررسی بک‌لینک در کشف در حال انجام است. بخش‌های on-page یا تکنیکال را انتخاب کنید یا پس از اتمام کشف دوباره تلاش کنید."
      : "بخش‌های انتخاب‌شده قابل اجرا نیستند یا کامل‌اند";
    return { canSubmit: false, blockReason, needsPaidConfirm: false, selectedTotals: totals };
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
/** Enrichment may update sales/SEO, but must not replace the discovery match. */
export function scoresForSupplierCard(
  initial: SeoDiscoveryScores | null | undefined,
  enrichment: CandidateEnrichmentState | undefined,
): SeoDiscoveryScores | null {
  const updated = enrichment?.enrichmentScores;
  if (!updated) return initial ?? null;
  const original = initial?.scoreFamilies;
  if (!original) return updated;
  if (!updated.scoreFamilies) return initial ?? null;
  return {
    ...updated,
    scoreFamilies: {
      ...updated.scoreFamilies,
      needFit: original.needFit,
      legacyNeedMatchScore: original.legacyNeedMatchScore,
      legacyConfidence: original.legacyConfidence,
      excluded: original.excluded,
      excludedReason: original.excludedReason,
    },
  };
}
