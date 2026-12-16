import { describe, expect, it } from "vitest";
import { discoveryJobBudgetCapUsd, discoveryStartNeedsReconfirm, mergeAcceptedUsdIntoEstimate, resolveJobBudgetCapUsd } from "./job-budget-cap";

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

  it("legacy estimate with backlink line uses usdMax", () => {
    expect(resolveJobBudgetCapUsd({
      acceptedUsd: 0.0619, usdMax: 0.1128,
      items: [{ step: "search_discovery_backlink" }],
    })).toBe(0.1128);
  });

  it("discoveryJobBudgetCapUsd prefers usdMax for smart", () => {
    expect(discoveryJobBudgetCapUsd({ analysisMode: "smart", usdTypical: 0.5, usdMax: 0.8 }, 0.5)).toBe(0.8);
  });

  it("discoveryStartNeedsReconfirm ignores smart cap slack", () => {
    const est = { analysisMode: "smart", usdTypical: 0.5, usdMax: 0.8 };
    expect(discoveryJobBudgetCapUsd(est, 0.5)).toBeGreaterThan(0.5 * 1.5);
    expect(discoveryStartNeedsReconfirm(est, 0.5)).toBe(false);
  });

  it("discoveryStartNeedsReconfirm when typical grew", () => {
    expect(discoveryStartNeedsReconfirm({ usdTypical: 0.9 }, 0.5)).toBe(true);
    expect(discoveryStartNeedsReconfirm({ usdTypical: 0.05 }, 0.0001)).toBe(true);
  });
});