import { describe, expect, it } from "vitest";
import { resolveDiscoveryAnalysisExecution } from "@triboon/shared";
import { plannedSearchCredits } from "./search-cost-plan";
import { relevantFallbackQueries } from "./queries";

describe("planned search credits", () => {
  it("counts off-page and visibility when discovery google is off", () => {
    const exec = resolveDiscoveryAnalysisExecution("standard", 5);
    const plan = plannedSearchCredits({
      googleSource: false,
      googlePhrases: 3,
      maxResults: 5,
      exec,
      openPageRankConfigured: true,
      includeAutomaticSeo: true,
    });
    const discoveryOnly = plannedSearchCredits({
      googleSource: false,
      googlePhrases: 3,
      maxResults: 5,
      exec,
      openPageRankConfigured: true,
    });
    expect(discoveryOnly.offpage).toBe(0);
    expect(discoveryOnly.serper).toBe(0);
    expect(plan.discovery).toBe(0);
    expect(plan.offpage).toBe(5 * 3);
    expect(plan.visibility).toBe(5 * exec.googleKeywordMax);
    expect(plan.oprCalls).toBe(5);
    expect(plan.serper).toBe((plan.offpage + plan.visibility + plan.brand) * 2);
  });

  it("smart mode reserves initial backlink queries and retries for all finalists", () => {
    const exec = resolveDiscoveryAnalysisExecution("smart", 10);
    const plan = plannedSearchCredits({
      googleSource: true,
      googlePhrases: 8,
      maxResults: 10,
      exec,
      openPageRankConfigured: false,
      analysisMode: "smart",
    });
    expect(plan.discoveryBacklink).toBe(70);
    expect(plan.discovery).toBe(8);
    expect(plan.retry).toBe(70);
    expect(plan.supplement).toBe(4);
    expect(plan.serper).toBe(152);
  });

  it("fast mode does not invent serper credits", () => {
    const exec = resolveDiscoveryAnalysisExecution("fast", 5);
    const plan = plannedSearchCredits({
      googleSource: false,
      googlePhrases: 7,
      maxResults: 5,
      exec,
      openPageRankConfigured: true,
    });
    expect(plan.serper).toBe(0);
    expect(plan.oprCalls).toBe(0);
  });
});

describe("relevant query fallback", () => {
  it("keeps the title and does not substitute a broad catalog product", () => {
    const q = relevantFallbackQueries({ title: "کراتین", product: "دارو" }, 7);
    expect(q[0]).toBe("کراتین");
    expect(q).toHaveLength(7);
    expect(q.some((x) => x === "دارو" || x === "مکمل ورزشی")).toBe(false);
    expect(q.some((x) => x.includes("عمده"))).toBe(true);
  });
});
