import { faNum } from "./format";
import type { DiscoveryScoreAvailability, SeoDiscoveryScores } from "./seo-discovery-scores";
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
    const label = formatDiscoverySubscoreDisplay(family.displayScore, legacyStatus, family.status, {
      engineV3: true,
    });
    return {
      score: family.displayScore,
      label,
      showRing: family.displayScore != null,
      historicalLegacyNote: legacyMismatchNote(family, legacyScore, true),
    };
  }

  const label = formatDiscoverySubscoreDisplay(legacyScore, legacyStatus);
  return {
    score: legacyScore,
    label,
    showRing: legacyScore != null,
    historicalLegacyNote: null,
  };
}