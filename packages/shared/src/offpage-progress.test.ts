import { expect, it } from "vitest";
import { emptyJobProgress } from "./progress";
import { discoveryOffpageInlineTargetRatio, discoveryOffpageInlineWaitMs, liveOffpageProgress, offpageSummary, type ScanRow } from "./offpage-progress";

it("bounds inline offpage wait for discovery runner", () => {
  expect(discoveryOffpageInlineWaitMs(0)).toBe(90_000);
  expect(discoveryOffpageInlineWaitMs(15)).toBe(180_000);
  expect(discoveryOffpageInlineTargetRatio(null)).toBe(0.6);
  expect(discoveryOffpageInlineTargetRatio(0.7)).toBe(0.7);
  expect(discoveryOffpageInlineTargetRatio(2)).toBe(0.95);
});

it("keeps background work distinct from terminal issues across two rounds of 40", () => {
  const rows: ScanRow[] = Array.from({ length: 80 }, (_, id) => ({
    id, jobId: id < 40 ? 1 : 2,
    seoFacts: { scan: { status: id < 20 ? "done" : id < 28 ? "running" : "queued", deep: false } },
  }));
  const p = emptyJobProgress();
  p.stages.seo = {state:"done", outcome:"partial", notes:[]};
  expect(offpageSummary([...rows, rows[0]])).toMatchObject({total:80, completed:20, running:8, queued:52});
  expect(liveOffpageProgress(p, rows, 1)?.stages.seo).toMatchObject({state:"active",done:20,total:40});
  for (const r of rows.slice(20,40)) r.seoFacts!.scan!.status = "done";
  expect(liveOffpageProgress(p, rows, 1)?.stages.seo).toMatchObject({state:"done",outcome:"complete",done:40});
  rows[2].seoFacts!.scan!.status = "failed";
  expect(offpageSummary(rows, 1).issues).toEqual([2]);
  expect(liveOffpageProgress(p, rows, 1)?.stages.seo.outcome).toBe("partial");
  expect(offpageSummary(rows, 2).pending).toHaveLength(40);
});
