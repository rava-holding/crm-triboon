import { faNum } from "./format";
import { effectiveSalesOpportunityScore, type DiscoveryScoreAvailability, type SeoDiscoveryScores } from "./seo-discovery-scores";
import type { ScoreFamilyResult, ScoreFamilyStatus } from "./scoring-engine-v3";

export interface FormatSubscoreOpts {
  /** وقتی موتور v3 فعال است، امتیاز legacy نباید جایگزین display شود */
  engineV3?: boolean;
}

/** نمایش زیرشاخص فاز ۲ — v3 اولویت دارد؛ بدون جایگزینی display با raw/legacy */
export function formatDiscoverySubscoreDisplay(
  displayValue: number | null,
  legacyStatus: DiscoveryScoreAvailability,
  familyStatus?: ScoreFamilyStatus,
  opts?: FormatSubscoreOpts,
): string {
  if (opts?.engineV3 && familyStatus === "insufficient_evidence") return "شواهد ناکافی";
  if (opts?.engineV3 && familyStatus === "provisional" && displayValue == null) return "موقت";
  if (displayValue != null) return faNum(displayValue);
  if (familyStatus === "insufficient_evidence") return "شواهد ناکافی";
  if (legacyStatus === "provisional") return "موقت";
  return "نامشخص";
}

export interface DiscoveryFamilyDisplay {
  score: number | null;
  label: string;
  showRing: boolean;
  /** وقتی عدد legacy در snapshot با v3 ناسازگار است */
  historicalLegacyNote: string | null;
  /** توضیح کوتاه زیر حلقه (موقت / ناکافی) */
  metricHint: string | null;
}

const SALES_INSUFFICIENT_HINT =
  "عدد فروش به ظرفیت تجاری سایت یا دادهٔ رپورتاژ/بک‌لینک نیاز دارد؛ تطابق نیاز به‌تنهایی کافی نیست.";

/** تا دو خط راهنما برای حلقهٔ موقت/ناکافی */
export function familyMetricHint(
  family: ScoreFamilyResult | undefined,
  familyKey: "seoHealth" | "salesOpportunity",
  extras?: { seoNote?: string | null; googleDisabled?: boolean },
): string | null {
  if (!family || family.status === "legacy" || family.status === "ok") return null;
  const lines: string[] = [];
  if (familyKey === "salesOpportunity" && family.status === "insufficient_evidence") {
    const need = family.criteriaBreakdown?.find((c) => c.key === "needFit");
    if (need?.state === "measured") lines.push(SALES_INSUFFICIENT_HINT);
  }
  if (familyKey === "seoHealth" && (family.status === "provisional" || family.status === "insufficient_evidence")) {
    const prio = ["external", "google", "technical", "internal"] as const;
    for (const key of prio) {
      const row = family.criteriaBreakdown?.find((c) => c.key === key);
      if (!row || (row.state !== "not_checked" && row.state !== "stale")) continue;
      if (row.note?.trim()) lines.push(row.note.trim());
      else if (key === "google" && extras?.googleDisabled) lines.push("رتبهٔ گوگل در این اجرا خاموش است");
      else if (key === "external") lines.push("بک‌لینک/رپورتاژ هنوز کامل نیست");
      if (lines.length >= 2) break;
    }
    const sn = extras?.seoNote?.trim();
    if (lines.length < 2 && sn && /بودجه|خطا|سرویس|ناقص/i.test(sn)) lines.push(sn.split("\n")[0]!.slice(0, 140));
  }
  return lines.length ? lines.slice(0, 2).join(" · ") : null;
}

function legacyMismatchNote(
  family: ScoreFamilyResult | undefined,
  legacyScore: number | null,
  engineV3: boolean,
): string | null {
  if (!engineV3 || !family || family.status === "legacy") return null;
  if (family.displayScore != null) return null;
  if (legacyScore == null || legacyScore <= 0) return null;
  return `امتیاز تاریخی کشف ${faNum(legacyScore)} است؛ با شواهد فعلی v3 قابل اتکا نیست و برای تصمیم فروش استفاده نشود.`;
}

export function resolveDiscoveryFamilyDisplay(
  scores: SeoDiscoveryScores | null | undefined,
  familyKey: "seoHealth" | "salesOpportunity",
): DiscoveryFamilyDisplay {
  const legacyScore =
    familyKey === "seoHealth" ? scores?.seoHealthScore ?? null : scores?.salesOpportunityScore ?? null;
  const legacyStatus =
    (familyKey === "seoHealth" ? scores?.seoHealthStatus : scores?.salesOpportunityStatus) ?? "unknown";
  const family = scores?.scoreFamilies?.[familyKey];
  const engineV3 = scores?.scoreFamilies?.scoringEngineVersion === "v3";

  if (family && engineV3 && family.status !== "legacy") {
    const score =
      familyKey === "salesOpportunity"
        ? effectiveSalesOpportunityScore(scores)
        : family.displayScore;
    const label =
      score != null
        ? faNum(score)
        : formatDiscoverySubscoreDisplay(family.displayScore, legacyStatus, family.status, {
            engineV3: true,
          });
    return {
      score,
      label,
      showRing: score != null,
      historicalLegacyNote: legacyMismatchNote(family, legacyScore, true),
      metricHint: familyMetricHint(family, familyKey),
    };
  }

  const label = formatDiscoverySubscoreDisplay(legacyScore, legacyStatus);
  return {
    score: legacyScore,
    label,
    showRing: legacyScore != null,
    historicalLegacyNote: null,
    metricHint: null,
  };
}