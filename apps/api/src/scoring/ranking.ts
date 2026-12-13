import type { SupplierEvidenceReview } from "@triboon/shared";
import type { Ranked } from "./rank";

const EVIDENCE_RANK: Record<SupplierEvidenceReview["status"], number> = {
  strong: 3,
  partial: 2,
  needs_review: 1,
};

/** فقط وقتی score برابر است؛ مقدار مثبت یعنی a بعد از b (پایین‌تر در لیست نزولی). */
export function compareRankedTie(a: Ranked, b: Ranked): number {
  const confA = a.confidence ?? 0;
  const confB = b.confidence ?? 0;
  if (confB !== confA) return confB - confA;

  const evA = a.facts.evidenceReview?.status;
  const evB = b.facts.evidenceReview?.status;
  if (evA && evB && evA !== evB) return EVIDENCE_RANK[evB] - EVIDENCE_RANK[evA];
  if (evA && !evB) return -1;
  if (!evA && evB) return 1;

  const tmA = a.facts.textMatch ?? -1;
  const tmB = b.facts.textMatch ?? -1;
  if (tmB !== tmA) return tmB - tmA;

  const rankA = a.facts.rank;
  const rankB = b.facts.rank;
  if (rankA != null && rankB != null && rankA !== rankB) return rankA - rankB;
  if (rankA != null && rankB == null) return -1;
  if (rankA == null && rankB != null) return 1;

  const srcA = new Set(a.facts.sources ?? []).size;
  const srcB = new Set(b.facts.sources ?? []).size;
  if (srcB !== srcA) return srcB - srcA;

  const domA = a.raw.domain ?? "";
  const domB = b.raw.domain ?? "";
  return domA.localeCompare(domB, "fa");
}

export function sortRanked(list: Ranked[], tieBreakers: boolean): Ranked[] {
  return [...list].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (!tieBreakers) return 0;
    return compareRankedTie(a, b);
  });
}

export function productMatchSortValue(r: Ranked): number {
  const pm = r.breakdown.find((b) => b.kind === "product_match" && b.mode === "bonus" && !b.skipped);
  return pm?.value ?? -1;
}

/** انتخاب فینالیست: تطابق محصول، سپس امتیاز عملیاتی، سپس tie-breakers. */
export function sortRankedForFinalistAdmission(list: Ranked[], tieBreakers: boolean): Ranked[] {
  return [...list].sort((a, b) => {
    const pmA = productMatchSortValue(a);
    const pmB = productMatchSortValue(b);
    if (pmB !== pmA) return pmB - pmA;
    if (b.score !== a.score) return b.score - a.score;
    if (!tieBreakers) return 0;
    return compareRankedTie(a, b);
  });
}