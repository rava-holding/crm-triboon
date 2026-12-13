import { describe, expect, it } from "vitest";
import { DISCOVERY_STAGES, emptyJobProgress, type JobProgress } from "./progress";
import {
  discoveryRadarLabel,
  discoveryStagesSequentialGate,
  discoveryRadarMetrics,
  discoverySupplyMetrics,
  discoveryTargetFraction,
} from "./discovery-live-display";
import type { StageProgress } from "./progress";

function progress(partial: Partial<JobProgress>): JobProgress {
  const base = emptyJobProgress();
  return { ...base, ...partial, counts: { ...base.counts, ...partial.counts }, stages: { ...base.stages, ...partial.stages } };
}

describe("discoverySupplyMetrics", () => {
  it("does not drop to zero when fresh is 0 but found is positive", () => {
    const p = progress({
      counts: { found: 18, fresh: 0, ranked: 6, requested: 20 },
      stages: Object.fromEntries(DISCOVERY_STAGES.map((k) => [k, { state: "done" as const, notes: [] }])) as unknown as JobProgress["stages"],
    });
    expect(discoverySupplyMetrics(p).uniqueFound).toBe(18);
  });

  it("tracks supplement growth via ranked/saved even if fresh cleared", () => {
    const p = progress({
      counts: { found: 22, fresh: 0, ranked: 15, saved: 12, requested: 20 },
    });
    expect(discoverySupplyMetrics(p).uniqueFound).toBe(22);
  });

  it("keeps unique found separate from deliverable saved count", () => {
    const p = progress({ counts: { found: 26, fresh: 0, ranked: 26, saved: 24, requested: 20 } });
    expect(discoverySupplyMetrics(p).uniqueFound).toBe(26);
    expect(discoverySupplyMetrics(p).deliverable).toBe(24);
    expect(discoveryTargetFraction(p)).toBe(1);
  });

  it("radar metrics use quota queued total even when quotaTrusted is false", () => {
    const p = progress({
      counts: { found: 0, fresh: 0, ranked: 0, requested: 10, saved: 5 },
      outcome: { requested: 10, saved: 0, shortageReason: null },
    });
    const job = { status: "done" as const, progress: p, partialRun: false };
    const m = discoveryRadarMetrics(p, job, null);
    expect(m.deliverable).toBe(5);
  });

  it("radar metrics while running use this job saved count not total queue size", () => {
    const p = progress({ counts: { found: 40, fresh: 30, ranked: 40, requested: 10, saved: 3 } });
    const job = { status: "running" as const, progress: p, partialRun: false };
    const m = discoveryRadarMetrics(p, job, 12);
    expect(m.deliverable).toBe(3);
    expect(m.requested).toBe(10);
    expect(m.targetFrac).toBeCloseTo(0.3);
  });

  it("target fraction follows deliverable not internal found pool", () => {
    const p = progress({ counts: { found: 26, fresh: 20, ranked: 26, requested: 10 } });
    expect(discoverySupplyMetrics(p).uniqueFound).toBe(26);
    expect(discoverySupplyMetrics(p).deliverable).toBe(0);
    expect(discoveryTargetFraction(p)).toBe(0);
    const saved = progress({ counts: { found: 26, fresh: 0, ranked: 26, saved: 6, requested: 10 } });
    expect(discoveryTargetFraction(saved)).toBeCloseTo(0.6);
  });

  it("keeps radar label on unique found", () => {
    const p = progress({ counts: { found: 10, fresh: 0, ranked: 10, saved: 10, requested: 20 } });
    expect(discoveryRadarLabel(p)).toBe("سایت");
  });

  it("prefers telemetry unique domains over ranked/saved inflation", () => {
    const p = progress({
      counts: { found: 26, fresh: 20, ranked: 26, saved: 24, requested: 10 },
      outcome: { requested: 10, saved: 24, shortageReason: null, telemetry: { uniqueDomains: 26, rawHits: 40 } as never },
    });
    expect(discoverySupplyMetrics(p).uniqueFound).toBe(26);
  });
});

describe("discoveryStagesSequentialGate", () => {
  const st = (state: StageProgress["state"]): StageProgress => ({ state, notes: [] });

  it("forces later stages to pending if an earlier one is still running", () => {
    const stages = Object.fromEntries(DISCOVERY_STAGES.map((k) => [k, st("pending")])) as JobProgress["stages"];
    stages.history = st("done");
    stages.search = st("done");
    stages.merge = st("active");
    stages.save = { ...st("done"), detail: "ok" };
    const view = discoveryStagesSequentialGate(stages, [...DISCOVERY_STAGES]);
    expect(view.merge.state).toBe("active");
    expect(view.save.state).toBe("pending");
  });
});