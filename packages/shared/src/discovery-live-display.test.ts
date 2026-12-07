import { describe, expect, it } from "vitest";
import { DISCOVERY_STAGES, emptyJobProgress, type JobProgress } from "./progress";
import { discoveryRadarLabel, discoverySupplyMetrics, discoveryTargetFraction } from "./discovery-live-display";

function progress(partial: Partial<JobProgress>): JobProgress {
  const base = emptyJobProgress();
  return { ...base, ...partial, counts: { ...base.counts, ...partial.counts }, stages: { ...base.stages, ...partial.stages } };
}

describe("discoverySupplyMetrics", () => {
  it("does not drop to zero when fresh is 0 but found is positive", () => {
    const p = progress({
      counts: { found: 18, fresh: 0, ranked: 6, requested: 20 },
      stages: Object.fromEntries(DISCOVERY_STAGES.map((k) => [k, { state: "done", notes: [] }])) as unknown as JobProgress["stages"],
    });
    expect(discoverySupplyMetrics(p).uniqueFound).toBe(18);
  });

  it("tracks supplement growth via ranked/saved even if fresh cleared", () => {
    const p = progress({
      counts: { found: 22, fresh: 0, ranked: 15, saved: 12, requested: 20 },
    });
    expect(discoverySupplyMetrics(p).uniqueFound).toBe(22);
  });

  it("shows real count above target while fraction caps at 100%", () => {
    const p = progress({ counts: { found: 26, fresh: 0, ranked: 26, saved: 24, requested: 20 } });
    expect(discoverySupplyMetrics(p).uniqueFound).toBe(26);
    expect(discoveryTargetFraction(p)).toBe(1);
  });

  it("keeps radar label on unique found", () => {
    const p = progress({ counts: { found: 10, fresh: 0, ranked: 10, saved: 10, requested: 20 } });
    expect(discoveryRadarLabel(p)).toBe("یافت‌شده");
  });
});