import { describe, expect, it } from "vitest";
import { countSuccessfulSearchGroups, discoverySourceBucket, uniqueDiscoverySourceBuckets } from "./search-source-metrics";

describe("discoverySourceBucket", () => {
  it("merges google and serpapi", () => {
    expect(discoverySourceBucket("google")).toBe("google");
    expect(discoverySourceBucket("serpapi")).toBe("google");
  });
  it("collapses ai models", () => {
    expect(discoverySourceBucket("ai:m1")).toBe("ai");
    expect(discoverySourceBucket("ai:m2")).toBe("ai");
  });
});

describe("uniqueDiscoverySourceBuckets", () => {
  it("keeps one representative per bucket", () => {
    expect(uniqueDiscoverySourceBuckets(["google", "serpapi", "torob"])).toEqual(["google", "torob"]);
  });
});

describe("countSuccessfulSearchGroups", () => {
  it("counts only tasks without error", () => {
    const tasks = [
      { key: "google", group: "google" },
      { key: "ai:m", group: "ai" },
      { key: "torob", group: "torob" },
    ];
    const outcomes = new Map<string, string | null>([
      ["google", null],
      ["ai:m", "403"],
      ["torob", null],
    ]);
    expect(countSuccessfulSearchGroups(tasks, outcomes)).toBe(2);
  });
});