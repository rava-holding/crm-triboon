import { describe, expect, it } from "vitest";
import { mergeAcceptedUsdIntoEstimate, resolveJobBudgetCapUsd } from "./job-budget-cap";

describe("job-budget-cap", () => {
  it("uses acceptedUsd over usdMax slack", () => {
    expect(resolveJobBudgetCapUsd({ usdMax: 2, acceptedUsd: 0.5 })).toBe(0.5);
  });

  it("legacy slack when no acceptedUsd", () => {
    expect(resolveJobBudgetCapUsd({ usdMax: 2 })).toBe(3);
  });

  it("mergeAcceptedUsdIntoEstimate", () => {
    expect(mergeAcceptedUsdIntoEstimate({ usdMax: 1 }, 0.4).acceptedUsd).toBe(0.4);
  });
});