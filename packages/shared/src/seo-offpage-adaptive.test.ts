import { describe, expect, it } from "vitest";
import {
  bucketOffpageEvidence,
  createOffpageAdaptiveState,
  offpageScanLimits,
  planInitialOffpageQueries,
  offpageSalesBrief,
  planSupplementalOffpageQueries,
  recordOffpageHits,
  shouldStopAdaptiveOffpage,
} from "./seo-offpage-adaptive";

describe("offpage adaptive", () => {
  it("does not wrap the registrable domain in quotes", () => {
    const q = planInitialOffpageQueries("technolife.com", "تکنولایف");
    expect(q.every((line) => !line.includes('"technolife.com"'))).toBe(true);
    expect(q[0]).toContain("technolife.com");
    expect(q[0]).toContain("-site:technolife.com");
    const sup = planSupplementalOffpageQueries("technolife.com", "تکنولایف");
    expect(sup).toHaveLength(4);
    expect(sup.every((line) => !/"[a-z0-9.-]+\.[a-z]{2,}"/i.test(line))).toBe(true);
    const deep = planSupplementalOffpageQueries("technolife.com", "تکنولایف", undefined, 7);
    expect(deep.length).toBeGreaterThan(sup.length);
    expect(deep.length).toBeLessThanOrEqual(7);
  });

  it("deep scan allows more pages and the ten-query budget", () => {
    expect(offpageScanLimits(false)).toEqual({ maxPages: 12, maxSamples: 12, extraQueries: 4 });
    const deep = offpageScanLimits(true);
    expect(deep.maxPages).toBeGreaterThan(8);
    expect(planInitialOffpageQueries("a.com", "برند").length + deep.extraQueries).toBe(10);
  });

  it("stops on low yield", () => {
    const st = createOffpageAdaptiveState();
    recordOffpageHits(st, [{ link: "https://a.com/1" }]);
    recordOffpageHits(st, []);
    recordOffpageHits(st, []);
    expect(shouldStopAdaptiveOffpage({ maxQueries: 6, queriesUsed: 5, minYieldPerQuery: 1 }, st, 1)).toBe(true);
  });

  it("separates brand mentions from unrelated reportage pages", () => {
    const brief = offpageSalesBrief({
      domain: "mashhaddavam.com",
      brand: "مشهد دوام",
      samples: [],
      inferredNotes: [
        "در e-estekhdam.com لینک به دامنه در متن اصلی تأیید نشد (عنوان جست‌وجو: معرفی مشهد دوام)",
        "در ratin.agency لینک به دامنه در متن اصلی تأیید نشد (عنوان جست‌وجو: رپورتاژ آگهی در سایت های معتبر)",
      ],
    });
    expect(brief.mentions).toEqual([{ host: "e-estekhdam.com", title: "معرفی مشهد دوام" }]);
    expect(brief.unrelated).toHaveLength(1);
    expect(brief.summary).toContain("رپورتاژ آگهی تاریخ‌دار");
    expect(brief.summary).toContain("فهرست کامل بک‌لینک");
  });

  it("buckets backlink vs reportage", () => {
    const buckets = bucketOffpageEvidence([
      { host: "news.ir", url: "https://news.ir/p", type: "link", activity: "backlink", liveBacklinkVerified: true, documented: true },
      { host: "mag.ir", url: "https://mag.ir/r", type: "reportage", activity: "reportage", liveBacklinkVerified: true, documented: true },
    ]);
    expect(buckets.verifiedBacklinks).toHaveLength(1);
    expect(buckets.probableReportage).toHaveLength(1);
  });
});