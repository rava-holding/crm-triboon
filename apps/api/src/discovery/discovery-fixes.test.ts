import { describe, expect, it } from "vitest";
import { fmtUsdExact, classifyCandidateOrigin } from "@triboon/shared";
import { withSearchExcludes as apiExcludes } from "./known";
import { sumPurposeBreakdown } from "./job-cost";

describe("fmtUsdExact", () => {
  it("shows sub-cent amounts precisely", () => {
    expect(fmtUsdExact(0.004552)).toMatch(/\$.*٫/);
    expect(fmtUsdExact(0.004552)).not.toContain("کمتر");
  });
});

describe("classifyCandidateOrigin", () => {
  it("separates this run, prior, and internal", () => {
    expect(classifyCandidateOrigin(5, 5, "google", null)).toBe("this_run_web");
    expect(classifyCandidateOrigin(4, 5, "google", null)).toBe("prior_run");
    expect(classifyCandidateOrigin(5, 5, "history", "uuid")).toBe("internal");
  });
});

describe("job 59 cost reconciliation", () => {
  it("rejects mistaken discovery_score decimal (0.00379 vs 0.000379)", () => {
    const wrong = sumPurposeBreakdown({ ai_search: 0.004173, discovery_score: 0.00379 }) + 0.000021;
    expect(wrong).toBeCloseTo(0.007984, 4);
    const right = sumPurposeBreakdown({ ai_search: 0.004173, discovery_score: 0.000379 });
    expect(right).toBeCloseTo(0.004552, 6);
  });
});

describe("withSearchExcludes", () => {
  it("appends -site clauses with cap", () => {
    const q = apiExcludes("خرید میز", ["a.ir", "b.ir"]);
    expect(q).toContain("-site:a.ir");
    expect(q).toContain("خرید میز");
  });
});