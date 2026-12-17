import { describe, expect, it } from "vitest";
import { stampAnalysisExecutionOnRun, defaultScoringConfig, applyOverrides } from "@triboon/shared";
import { offpageScanLimits, planInitialOffpageQueries } from "@triboon/shared";
import { plannedSearchCredits } from "./search-cost-plan";
import { discoveryEnrichPoolCap } from "@triboon/shared";
import { analysisExecutionClampPaidSeo } from "./pipeline-v2";

/** سناریوهای ۱۰ / ۲۰ / ۵۰ تأمین‌کننده — بدون DB */
describe("smart discovery scenarios", () => {
  const smartCfg = (maxResults: number) => {
    const run = stampAnalysisExecutionOnRun({ analysisMode: "smart" }, maxResults);
    return applyOverrides(defaultScoringConfig(), { maxResults, discoveryRun: run });
  };

  for (const n of [1, 10, 15, 20, 25, 30, 35, 40, 45, 50, 80, 200] as const) {
    it(`${n} finalists: manual research consumes no discovery credits`, () => {
      const cfg = smartCfg(n);
      const exec = analysisExecutionClampPaidSeo(cfg.discoveryRun!.analysisExecution!)!;
      const cap = discoveryEnrichPoolCap(n, n, exec, 1);
      expect(cap).toBe(0);
      expect(cfg.maxResults).toBe(n);
      expect(exec.fetchSites).toBe(false);
      expect(exec.insightsTarget).toBe(Math.min(n, 60));
      const credits = plannedSearchCredits({
        googleSource: true,
        googlePhrases: 8,
        maxResults: n,
        exec,
        openPageRankConfigured: false,
        analysisMode: "smart",
      });
      const initial = planInitialOffpageQueries("shop.ir", "فروشگاه").length;
      expect(credits.discoveryBacklink).toBe(n * (initial + offpageScanLimits(false).extraQueries));
      expect(credits.offpage).toBe(0);
    });
  }
});