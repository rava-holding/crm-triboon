import { describe, expect, it } from "vitest";
import { discoveryStagesSequentialGate } from "./discovery-live-display";
import { DISCOVERY_SMART_PROGRESS_ORDER } from "./discovery-smart-progress";
import { DISCOVERY_STAGES, type DiscoveryStage, type StageProgress } from "./progress";

const st = (state: StageProgress["state"], extra: Partial<StageProgress> = {}): StageProgress => ({
  state,
  notes: [],
  ...extra,
});

describe("discoveryStagesSequentialGate", () => {
  const order = [...DISCOVERY_SMART_PROGRESS_ORDER];

  it("does not show earlier stage active after later stage is done (polling regression)", () => {
    const stages = Object.fromEntries(
      DISCOVERY_STAGES.map((k) => [k, st("pending")]),
    ) as Record<DiscoveryStage, StageProgress>;
    for (let i = 0; i <= order.indexOf("score"); i++) stages[order[i]].state = "done";
    stages.enrich.state = "active";
    stages.enrich.done = 2;
    stages.enrich.total = 10;
    const view = discoveryStagesSequentialGate(stages, order);
    expect(view.enrich.state).toBe("done");
    expect(view.score.state).toBe("done");
  });

  it("keeps incomplete counters from showing done", () => {
    const stages = Object.fromEntries(DISCOVERY_STAGES.map((k) => [k, st("pending")])) as Record<DiscoveryStage, StageProgress>;
    for (let i = 0; i <= order.indexOf("seo"); i++) stages[order[i]].state = "done";
    stages.seo.done = 3;
    stages.seo.total = 10;
    const view = discoveryStagesSequentialGate(stages, order);
    expect(view.seo.state).toBe("active");
  });
});