import type { SeoFacts } from "./scoring";

type CoverageSlice = Pick<
  NonNullable<SeoFacts["coverage"]>,
  "queries" | "successful" | "pages" | "failed"
>;

/** جست‌وجو از نظر محصول «شکست خورده» است (نه یک پرسش کم). */
export function offpageCoverageIsMateriallyIncomplete(c?: CoverageSlice | null): boolean {
  const q = c?.queries ?? 0;
  if (q <= 0) return false;
  const ok = c?.successful ?? 0;
  if (ok <= 0) return true;
  if (ok / q < 0.5) return true;
  const pages = c?.pages ?? 0;
  if (pages > 0) return false;
  return ok / q < 0.85;
}

export function offpageScanNeedsUserRetry(scan?: SeoFacts["scan"], coverage?: CoverageSlice | null): boolean {
  if (!scan) return false;
  if (scan.status === "failed") return true;
  if (scan.status === "partial" && offpageCoverageIsMateriallyIncomplete(coverage)) return true;
  return false;
}

export function offpageScanSettledSuccessfully(
  scan?: SeoFacts["scan"],
  coverage?: CoverageSlice | null,
): boolean {
  if (!scan) return false;
  if (scan.status === "done") return true;
  if (scan.status === "partial" && !offpageCoverageIsMateriallyIncomplete(coverage)) return true;
  return false;
}