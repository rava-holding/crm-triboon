import { describe, expect, it } from "vitest";
import { evalCriterion, makeCriterion } from "./scoring";

describe("multi_source single appearance", () => {
  const multi = makeCriterion("multi_source", { id: "multi_source", weight: 10 });

  it("is NA when only one source searched", () => {
    const r = evalCriterion(multi, { name: "x", domain: "x.ir", sources: ["google"], searchedSources: 1 });
    expect(r.na).toBe(true);
  });

  it("is NA when candidate seen in only one of two searched sources", () => {
    const r = evalCriterion(multi, { name: "x", domain: "x.ir", sources: ["google"], searchedSources: 2 });
    expect(r.na).toBe(true);
  });
});