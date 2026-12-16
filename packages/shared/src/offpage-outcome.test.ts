import { describe, expect, it } from "vitest";
import {
  offpageCoverageIsMateriallyIncomplete,
  offpageScanNeedsUserRetry,
  offpageScanSettledSuccessfully,
} from "./offpage-outcome";

describe("offpageCoverageIsMateriallyIncomplete", () => {
  it("treats 6/7 searches with pages read as acceptable", () => {
    expect(offpageCoverageIsMateriallyIncomplete({ queries: 7, successful: 6, pages: 5, failed: 3 })).toBe(false);
  });
  it("flags zero successful searches", () => {
    expect(offpageCoverageIsMateriallyIncomplete({ queries: 7, successful: 0, pages: 0, failed: 0 })).toBe(true);
  });
  it("flags majority search failure without pages", () => {
    expect(offpageCoverageIsMateriallyIncomplete({ queries: 8, successful: 2, pages: 0, failed: 0 })).toBe(true);
  });
});

describe("offpageScanSettledSuccessfully", () => {
  it("accepts partial scan with good coverage", () => {
    const cov = { queries: 7, successful: 6, pages: 5, failed: 3 };
    expect(offpageScanSettledSuccessfully({ status: "partial", deep: true }, cov)).toBe(true);
    expect(offpageScanNeedsUserRetry({ status: "partial", deep: true }, cov)).toBe(false);
  });
});