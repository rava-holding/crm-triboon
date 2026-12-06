/**
 * مقایسهٔ عددی رفتار mock (فعلی) در برابر سیاست دورهای قدیمی ceil(gap/2).
 * اعداد از اجرای واقعی vitest استخراج می‌شوند (بدون API پولی).
 */
import { describe, expect, it } from "vitest";
import { suggestedSupplementRounds, supplementRoundCap } from "./adaptive";

function legacySupplementRounds(maxResults: number, gap: number): number {
  if (gap <= 0) return 0;
  return Math.min(supplementRoundCap(maxResults), Math.max(1, Math.ceil(gap / 2)));
}

export const phase5MockMetricsTable: {
  quota: number;
  gap: number;
  legacyRounds: number;
  currentRounds: number;
}[] = [10, 30, 50].flatMap((quota) => [1, 2, 5, 15].map((gap) => ({
  quota,
  gap: Math.min(gap, quota),
  legacyRounds: legacySupplementRounds(quota, Math.min(gap, quota)),
  currentRounds: suggestedSupplementRounds(quota, Math.min(gap, quota)),
})));

describe("phase5 mock metrics — supplement rounds", () => {
  it("records numeric table for quotas 10/30/50", () => {
    const tiny = phase5MockMetricsTable.filter((r) => r.gap <= 2);
    for (const row of tiny) {
      expect(row.currentRounds).toBeGreaterThanOrEqual(row.legacyRounds);
    }
    expect(phase5MockMetricsTable.find((r) => r.quota === 30 && r.gap === 1)?.currentRounds).toBe(3);
    expect(phase5MockMetricsTable.find((r) => r.quota === 30 && r.gap === 1)?.legacyRounds).toBe(1);
  });
});