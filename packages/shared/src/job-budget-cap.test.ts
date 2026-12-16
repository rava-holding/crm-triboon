import { describe, expect, it } from "vitest";
import { discoveryJobBudgetCapUsd, mergeAcceptedUsdIntoEstimate, resolveJobBudgetCapUsd } from "./job-budget-cap";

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

  it("smart mode uses usdMax when higher than acceptedUsd", () => {
    expect(resolveJobBudgetCapUsd({ analysisMode: "smart", acceptedUsd: 0.5, usdMax: 0.9 })).toBe(0.9);
  });

  it("discoveryJobBudgetCapUsd prefers usdMax for smart", () => {
    expect(discoveryJobBudgetCapUsd({ analysisMode: "smart", usdTypical: 0.5, usdMax: 0.8 }, 0.5)).toBe(0.8);
  });
});