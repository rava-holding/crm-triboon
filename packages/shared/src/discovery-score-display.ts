import { faNum } from "./format";
import type { DiscoveryScoreAvailability } from "./seo-discovery-scores";
import type { ScoreFamilyStatus } from "./scoring-engine-v3";

/** نمایش زیرشاخص فاز ۲ — بدون fallback به raw یا legacy */
export function formatDiscoverySubscoreDisplay(
  displayValue: number | null,
  legacyStatus: DiscoveryScoreAvailability,
  familyStatus?: ScoreFamilyStatus,
): string {
  if (displayValue != null) return faNum(displayValue);
  if (familyStatus === "insufficient_evidence") return "شواهد ناکافی";
  if (legacyStatus === "provisional") return "موقت";
  return "نامشخص";
}