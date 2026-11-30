import { describe, expect, it } from "vitest";
import { sumPurposeBreakdown } from "./job-cost";

describe("job cost breakdown", () => {
  it("job 59: stored cost matches in-job purposes only (query_gen was outside job)", () => {
    const byPurpose = { ai_search: 0.004173, discovery_score: 0.000379 };
    const inJob = sumPurposeBreakdown(byPurpose);
    expect(inJob).toBeCloseTo(0.004552, 6);
    const withOrphanQueryGen = inJob + 0.000021;
    expect(withOrphanQueryGen).toBeCloseTo(0.004573, 6);
    expect(withOrphanQueryGen).not.toBeCloseTo(0.007984, 4);
  });

  it("sums purpose rows", () => {
    expect(sumPurposeBreakdown({ a: 1, b: 2.5 })).toBe(3.5);
  });
});