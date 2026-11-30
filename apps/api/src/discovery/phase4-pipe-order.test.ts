import { describe, expect, it } from "vitest";
import { sortByWeakEvidence } from "./supplier-evidence";
import type { RawCandidate } from "../scoring/rank";

describe("phase4 enrich vs AI order", () => {
  it("weak-first reorder does not replace score-order list used for AI", () => {
    const scoreOrder: RawCandidate[] = [
      { name: "قوی", domain: "strong.ir", sources: ["google"], rank: 0, evidence: ["a", "b", "c"], siteText: "x".repeat(200) },
      { name: "ضعیف", domain: "weak.ir", sources: ["google"], rank: 1, evidence: [] },
    ];
    const fresh = [...scoreOrder];
    const weakFirst = sortByWeakEvidence(fresh, (r) => r);
    expect(weakFirst.map((r) => r.domain)).toEqual(["weak.ir", "strong.ir"]);
    expect(scoreOrder.map((r) => r.domain)).toEqual(["strong.ir", "weak.ir"]);
    const pre = scoreOrder.slice(0, 2);
    const preRaw = new Set(pre.map((r) => r));
    const aiOrder = [...pre.map((r) => r), ...fresh.filter((r) => !preRaw.has(r))];
    expect(aiOrder[0].domain).toBe("strong.ir");
    const siteOrder = weakFirst;
    expect(siteOrder[0].domain).toBe("weak.ir");
  });
});