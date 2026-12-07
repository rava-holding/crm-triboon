import { EVIDENCE_FRESHNESS_TTL_DAYS } from "./scoring-engine-v3-config";
import type { EvidenceQuality, EvidenceState } from "./evidence-state";

/** نسخهٔ ضرایب confidence — در snapshot v3 ذخیره می‌شود */
export const CONFIDENCE_FORMULA_VERSION = "v3.1" as const;

export const CONFIDENCE_V3_WEIGHTS = {
  completeness: 0.35,
  quality: 0.4,
  freshness: 0.25,
} as const;

export interface EvidenceFreshnessInput {
  /** زمان تحلیل تکمیلی سئو (ISO) */
  seoAnalysisAt?: string | null;
  /** آخرین بررسی بک‌لینک در کش (از samples یا facts) */
  seoBacklinkAt?: string | null;
  /** آخرین خرید ثبت‌شده از CRM */
  crmPurchaseAt?: string | null;
  /** زمان اجرای کشف/محاسبه — برای مقایسه TTL؛ نه جایگزین تاریخ شواهد */
  runAt: string;
}

const parseIso = (s: string | null | undefined): number | null => {
  if (!s || typeof s !== "string") return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
};

/** ۰ تا ۱ — بدون تاریخ معتبر، تازه فرض نمی‌شود */
export function freshnessFactorFromAge(ageDays: number | null, ttlDays: number): number {
  if (ageDays == null || !Number.isFinite(ageDays) || ageDays < 0) return 0.55;
  if (ageDays <= ttlDays * 0.25) return 1;
  if (ageDays >= ttlDays) return 0.35;
  return 0.35 + (0.65 * (1 - (ageDays - ttlDays * 0.25) / (ttlDays * 0.75)));
}

export function ageDaysBetween(evidenceAt: string | null | undefined, runAt: string): number | null {
  const e = parseIso(evidenceAt);
  const r = parseIso(runAt);
  if (e == null || r == null) return null;
  return (r - e) / (1000 * 60 * 60 * 24);
}

/** تازگی وزنی از چند منبع — کمینهٔ معتبر (بدون تاریخ → ضریب پایین) */
export function computeEvidenceFreshness(input: EvidenceFreshnessInput, rows: { state: EvidenceState; source?: string }[]): number {
  const runAt = input.runAt;
  const parts: number[] = [];
  const seoAge = ageDaysBetween(input.seoAnalysisAt, runAt);
  if (seoAge != null) parts.push(freshnessFactorFromAge(seoAge, EVIDENCE_FRESHNESS_TTL_DAYS.seoAnalysis));
  const blAge = ageDaysBetween(input.seoBacklinkAt, runAt);
  if (blAge != null) parts.push(freshnessFactorFromAge(blAge, EVIDENCE_FRESHNESS_TTL_DAYS.seoBacklink));
  const crmAge = ageDaysBetween(input.crmPurchaseAt, runAt);
  if (crmAge != null) parts.push(freshnessFactorFromAge(crmAge, EVIDENCE_FRESHNESS_TTL_DAYS.crmPurchase));

  const needsProfile = rows.some((r) => r.state === "measured" && r.source === "profile");
  if (needsProfile && !parts.length) return 0.55;

  if (!parts.length) return 0.55;
  return parts.reduce((a, b) => a + b, 0) / parts.length;
}

function qualityWeight(q: EvidenceQuality): number {
  if (q === "documented") return 1;
  if (q === "inferred") return 0.65;
  return 0.4;
}

/** اعتماد قطعی — نه احتمال آماری صحت */
export function computeFamilyConfidenceV3(
  rows: { quality: EvidenceQuality; state: EvidenceState; weight: number; source?: string }[],
  validWeightedCoverage: number,
  freshness: EvidenceFreshnessInput,
): number {
  const valid = rows.filter((r) => r.state === "measured");
  if (!valid.length) return 0;
  const wSum = valid.reduce((s, r) => s + r.weight, 0);
  const quality = wSum > 0 ? valid.reduce((s, r) => s + qualityWeight(r.quality) * r.weight, 0) / wSum : 0.5;
  const completeness = Math.max(0, Math.min(1, validWeightedCoverage));
  const fresh = computeEvidenceFreshness(freshness, rows);
  const { completeness: cw, quality: qw, freshness: fw } = CONFIDENCE_V3_WEIGHTS;
  return Math.max(0, Math.min(1, completeness ** cw * quality ** qw * fresh ** fw));
}