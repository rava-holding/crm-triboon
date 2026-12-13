import { describe, expect, it } from "vitest";
import { stampAnalysisExecutionOnRun, defaultScoringConfig, applyOverrides } from "@triboon/shared";
import { plannedSearchCredits } from "./search-cost-plan";
import { discoveryEnrichPoolCap } from "@triboon/shared";
import { analysisExecutionClampPaidSeo } from "./pipeline-v2";

/** سناریوهای ۱۰ / ۲۰ / ۵۰ تأمین‌کننده — بدون DB */
describe("smart discovery scenarios", () => {
  const smartCfg = (maxResults: number) => {
    const run = stampAnalysisExecutionOnRun({ analysisMode: "smart" }, maxResults);
    return applyOverrides(defaultScoringConfig(), { maxResults, discoveryRun: run });
  };

  for (const n of [10, 20, 50] as const) {
    it(`${n} finalists: enrich pool covers all and backlink credits scale`, () => {
      const cfg = smartCfg(n);
      const exec = analysisExecutionClampPaidSeo(cfg.discoveryRun!.analysisExecution!)!;
      const cap = discoveryEnrichPoolCap(n, n, exec, 1);
      expect(cap).toBe(n);
      expect(exec.insightsTarget).toBe(n);
      const credits = plannedSearchCredits({
        googleSource: true,
        googlePhrases: 8,
        maxResults: n,
        exec,
        openPageRankConfigured: false,
        analysisMode: "smart",
      });
      expect(credits.discoveryBacklink).toBe(n * 3);
      expect(credits.offpage).toBe(0);
    });
  }
});