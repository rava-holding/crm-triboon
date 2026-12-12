import { describe, expect, it } from "vitest";
import { effectiveSeoInsightTrackState } from "./progress";

describe("effectiveSeoInsightTrackState", () => {
  it("shows done when counter complete even if state pending", () => {
    expect(effectiveSeoInsightTrackState({ state: "pending", done: 10, total: 10 })).toBe("done");
  });
});