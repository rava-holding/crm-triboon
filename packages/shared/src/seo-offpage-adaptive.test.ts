import { describe, expect, it } from "vitest";
import {
  bucketOffpageEvidence,
  createOffpageAdaptiveState,
  recordOffpageHits,
  shouldStopAdaptiveOffpage,
} from "./seo-offpage-adaptive";

describe("offpage adaptive", () => {
  it("stops on low yield", () => {
    const st = createOffpageAdaptiveState();
    recordOffpageHits(st, [{ link: "https://a.com/1" }]);
    recordOffpageHits(st, []);
    recordOffpageHits(st, []);
    expect(shouldStopAdaptiveOffpage({ maxQueries: 6, queriesUsed: 5, minYieldPerQuery: 1 }, st, 1)).toBe(true);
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