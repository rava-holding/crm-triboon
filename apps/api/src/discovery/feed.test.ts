import { describe, expect, it } from "vitest";
import { dedupeDiscoveryFeedByRequest } from "./feed";

describe("dedupeDiscoveryFeedByRequest", () => {
  it("keeps newest row per request", () => {
    const items = [
      { jobId: 2, requestId: 1, title: "کیبورد", at: "2026-01-02T00:00:00Z", startedByName: "ا" },
      { jobId: 1, requestId: 1, title: "کیبورد", at: "2026-01-01T00:00:00Z", startedByName: "ب" },
      { jobId: 3, requestId: 2, title: "یخچال", at: "2026-01-03T00:00:00Z", startedByName: "ج" },
    ];
    expect(dedupeDiscoveryFeedByRequest(items, 10).map((x) => x.jobId)).toEqual([2, 3]);
  });
});