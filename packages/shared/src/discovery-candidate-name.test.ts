import { describe, expect, it } from "vitest";
import { normalizeDiscoveryCandidateName } from "./discovery-candidate-name";

describe("normalizeDiscoveryCandidateName", () => {
  it("strips raw URL titles", () => {
    expect(normalizeDiscoveryCandidateName("https://sabtkarimkhan.com/foo", "sabtkarimkhan.com")).toBe("sabtkarimkhan");
  });

  it("keeps brand-like titles", () => {
    expect(normalizeDiscoveryCandidateName("شکلات ویستا", "vista.ir")).toBe("شکلات ویستا");
  });
});