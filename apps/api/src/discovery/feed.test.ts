import { describe, expect, it } from "vitest";
import { dedupeDiscoveryFeedForLanding } from "./feed";

describe("dedupeDiscoveryFeedForLanding", () => {
  it("keeps newest row per request id", () => {
    const items = [
      { jobId: 2, requestId: 1, title: "کیبورد", at: "2026-01-02T00:00:00Z", startedByName: "ا" },
      { jobId: 1, requestId: 1, title: "کیبورد", at: "2026-01-01T00:00:00Z", startedByName: "ب" },
      { jobId: 3, requestId: 2, title: "یخچال", at: "2026-01-03T00:00:00Z", startedByName: "ج" },
    ];
    expect(dedupeDiscoveryFeedForLanding(items, 10).map((x) => x.jobId)).toEqual([2, 3]);
  });

  it("merges different requests with the same title", () => {
    const items = [
      { jobId: 10, requestId: 5, title: "تست", at: "2026-01-02T12:00:00Z", startedByName: "الف" },
      { jobId: 9, requestId: 3, title: "تست", at: "2026-01-02T10:00:00Z", startedByName: "ب" },
      { jobId: 8, requestId: 4, title: "هارد", at: "2026-01-01T00:00:00Z", startedByName: "ج" },
    ];
    expect(dedupeDiscoveryFeedForLanding(items, 10).map((x) => x.jobId)).toEqual([10, 8]);
  });
});