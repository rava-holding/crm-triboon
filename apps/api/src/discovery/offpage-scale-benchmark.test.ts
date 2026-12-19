import { describe, expect, it } from "vitest";
import { plannedSearchCredits, smartOffpageQueriesPerDomain } from "./search-cost-plan";
import { analysisExecutionClampPaidSeo } from "./pipeline-v2";
import { applyOverrides, defaultScoringConfig, stampAnalysisExecutionOnRun } from "@triboon/shared";

/** Provider شبیه‌سازی‌شده — بدون شبکه؛ گزارش ظرفیت worker و اعتبار. */
function benchSiteCount(n: number, workers: number) {
  const run = stampAnalysisExecutionOnRun({ analysisMode: "smart" }, n);
  const cfg = applyOverrides(defaultScoringConfig(), { maxResults: n, discoveryRun: run });
  const exec = analysisExecutionClampPaidSeo(cfg.discoveryRun!.analysisExecution!)!;
  const credits = plannedSearchCredits({
    googleSource: true,
    googlePhrases: 8,
    maxResults: n,
    exec,
    openPageRankConfigured: false,
    analysisMode: "smart",
  });
  const tasks = n;
  const serperCalls = credits.serper;
  const msPerTask = 120;
  const parallelMs = Math.ceil((tasks * msPerTask) / Math.max(1, workers));
  return {
    sites: n,
    workers,
    offpageTasks: tasks,
    initialQueriesPerSite: smartOffpageQueriesPerDomain(),
    discoveryBacklinkCredits: credits.discoveryBacklink,
    maxSerperCredits: serperCalls,
    estOffpageWallMs: parallelMs,
  };
}

describe("offpage scale capacity model (analytic only — not execution benchmark)", () => {
  for (const n of [15, 40, 80, 200] as const) {
    for (const workers of [4, 8, 12] as const) {
      it(`${n} sites × ${workers} workers`, () => {
        const r = benchSiteCount(n, workers);
        expect(r.discoveryBacklinkCredits).toBe(n * smartOffpageQueriesPerDomain());
        expect(r.offpageTasks).toBe(n);
        expect(r.estOffpageWallMs).toBeGreaterThan(0);
      });
    }
  }

  it("two consecutive 40-site discoveries double backlink credits", () => {
    const a = benchSiteCount(40, 8);
    const b = benchSiteCount(40, 8);
    expect(a.discoveryBacklinkCredits + b.discoveryBacklinkCredits).toBe(40 * smartOffpageQueriesPerDomain() * 2);
  });
});