import type { CandidateFacts, Criterion, CriterionKind, EvalResult } from "./scoring";
import { evalCriterion } from "./scoring";

/** وضعیت شواهد برای یک معیار یا بُعد — ناموجود ≠ صفر */
export const EVIDENCE_STATES = [
  "measured",
  "not_checked",
  "unavailable",
  "not_applicable",
  "failed",
  "stale",
  "provisional",
] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];

export type EvidenceQuality = "documented" | "inferred" | "unknown";

export interface CriterionEvidenceRow {
  id: string;
  kind: CriterionKind;
  label: string;
  weight: number;
  state: EvidenceState;
  value: number | null;
  note: string;
  quality: EvidenceQuality;
  sourceId?: string;
  /** measured + provisional با کیفیت پایین در پوشش معتبر؛ stale در پوشش تاریخی */
  countsTowardValidCoverage: boolean;
  countsTowardHistoricalCoverage: boolean;
}

const HISTORY_KINDS: ReadonlySet<CriterionKind> = new Set([
  "answer_rate",
  "cooperation",
  "deal_history",
  "crm_history",
  "partner",
  "recency",
  "contact_ready",
]);

export const NEED_FIT_CRITERION_KINDS: ReadonlySet<CriterionKind> = new Set([
  "product_match",
  "ai",
  "keyword",
  "multi_source",
  "source_rank",
  "source_trust",
  "site_signal",
  "city",
]);

/** معیارهای مستقل برای شمارش حداقل شواهد فروش — gap مشتق از commercial است */
export const INDEPENDENT_SALES_KEYS = ["needFit", "commercial", "purchaseContext"] as const;
export const COMMERCIAL_SALES_KEYS = ["commercial", "tribuneServiceGap", "purchaseContext"] as const;
export type CommercialSalesKey = (typeof COMMERCIAL_SALES_KEYS)[number];

/** معیار برای این کاندید قابل اعمال است؟ */
export function criterionApplicable(c: Criterion, f: CandidateFacts): boolean {
  if (!c.enabled || c.weight <= 0) return false;
  if (c.mode !== "bonus") return false;
  if (c.kind === "crm_history") return true;
  if (HISTORY_KINDS.has(c.kind)) {
    if (f.calls == null && f.deals == null && f.partner == null && f.inActiveList == null && f.daysSinceLastCall === undefined && f.hasPhone == null) {
      return false;
    }
  }
  if (c.kind === "source_rank") {
    const fromGoogle = f.sources?.some((s) => s === "google" || s.startsWith("google"));
    if (!fromGoogle) return false;
  }
  return true;
}

function noteIndicates(nc: string): { state: EvidenceState; quality: EvidenceQuality } {
  if (/بررسی نشد|نیامده|تأمین‌کنندهٔ جدید|هنوز تماس/.test(nc)) return { state: "not_checked", quality: "unknown" };
  if (/ناموجود|در دسترس نیست|crm/.test(nc)) return { state: "unavailable", quality: "unknown" };
  if (/خطا|ناموفق/.test(nc)) return { state: "failed", quality: "unknown" };
  if (/استنباط|نامشخص/.test(nc)) return { state: "provisional", quality: "inferred" };
  return { state: "not_checked", quality: "unknown" };
}

export function classifyCriterionEvidence(c: Criterion, f: CandidateFacts): CriterionEvidenceRow {
  const r: EvalResult = evalCriterion(c, f);
  let state: EvidenceState;
  let quality: EvidenceQuality = "unknown";
  if (!criterionApplicable(c, f)) {
    state = "not_applicable";
  } else if (c.kind === "crm_history" && f.crmCustomer === undefined) {
    state = "unavailable";
    quality = "unknown";
  } else if (r.na) {
    ({ state, quality } = noteIndicates(r.note));
  } else if (r.value != null) {
    state = c.kind === "ai" && /نامشخص|استنباط/.test(r.note) ? "provisional" : "measured";
    quality = state === "provisional" ? "inferred" : c.kind === "ai" ? "inferred" : "documented";
    if (c.kind === "product_match" && r.note.includes("شباهت")) quality = "documented";
  } else {
    state = "not_checked";
  }

  const validMeasured = state === "measured";
  const historical = validMeasured || state === "stale" || state === "provisional";

  return {
    id: c.id,
    kind: c.kind,
    label: c.label,
    weight: c.weight,
    state,
    value: r.na ? null : r.value,
    note: r.note,
    quality,
    countsTowardValidCoverage: validMeasured,
    countsTowardHistoricalCoverage: historical,
  };
}

export function buildCriterionEvidenceRows(cfg: { criteria: Criterion[] }, f: CandidateFacts): CriterionEvidenceRow[] {
  return cfg.criteria.filter((c) => c.enabled).map((c) => classifyCriterionEvidence(c, f));
}