import { describe, expect, it } from "vitest";
import {
  offpageCoverageIsMateriallyIncomplete,
  offpageScanNeedsUserRetry,
  offpageScanSettledSuccessfully,
  offpageScanStaleInFlight,
} from "./offpage-outcome";
import { enrichmentSectionRecordHasIssue } from "./candidate-enrichment";
import { offpageSummary } from "./offpage-progress";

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

describe("offpageScanStaleInFlight", () => {
  it("treats running with coverage as settled for summary", () => {
    const seo = {
      scan: { status: "running" as const, deep: false },
      coverage: { at: "2026-01-01T00:00:00.000Z", queries: 7, successful: 6, pages: 5, failed: 1, partial: false, deep: false, truncated: false },
      referringHosts: 2,
      reportageHosts: 0,
    };
    expect(offpageScanStaleInFlight(seo)).toBe(true);
    expect(offpageSummary([{ id: 1, seoFacts: seo }]).pending).toHaveLength(0);
  });
});

describe("enrichmentSectionRecordHasIssue", () => {
  it("ignores advisory done notes on broken_links", () => {
    expect(enrichmentSectionRecordHasIssue({ status: "done", error: "فقط حداکثر ۲۰ لینک بررسی شد؛ صفر لینک خراب" })).toBe(false);
    expect(enrichmentSectionRecordHasIssue({ status: "done", error: "دریافت HTML صفحهٔ اصلی ناموفق بود" })).toBe(true);
  });
});