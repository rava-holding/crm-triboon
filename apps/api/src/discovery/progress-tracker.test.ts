import { describe, expect, it } from "vitest";
import { discoveryRadarMetrics } from "@triboon/shared";
import { ProgressTracker } from "./progress";

describe("ProgressTracker.start", () => {
  it("does not regress a completed stage", () => {
    const db = { update: () => ({ set: () => ({ where: async () => undefined }) }) } as never;
    const t = new ProgressTracker(db, 1, undefined);
    t.finish("enrich", "۳ شرکت");
    const ended = t.p.stages.enrich.endedAt;
    t.start("enrich", "دوباره");
    expect(t.p.stages.enrich.state).toBe("done");
    expect(t.p.stages.enrich.endedAt).toBe(ended);
  });
});
it("counts each committed domain once, independently of candidates, rankings or the existing queue", async () => {
  const db = { update: () => ({ set: () => ({ where: async () => undefined }) }) } as never;
  const t = new ProgressTracker(db, 3, undefined);
  t.counts({ found: 80, ranked: 18, qualified: 12 });
  t.recordFinalized([], 10);
  expect(discoveryRadarMetrics(t.p)).toMatchObject({ deliverable: 0, requested: 10 });
  const shops = Array.from({ length: 10 }, (_, n) => ({ domain: `test${n}.ir`, name: String(n) }));
  t.recordFinalized(shops.slice(0, 3), 10);
  t.recordFinalized(shops.slice(2, 7), 10);
  expect(discoveryRadarMetrics(t.p)).toMatchObject({ deliverable: 7, targetFrac: 0.7 });
  t.recordFinalized(shops.slice(7), 10);
  expect(discoveryRadarMetrics(t.p)).toMatchObject({ deliverable: 10, targetFrac: 1 });
  expect(t.p.finalized).toEqual(shops);
  await t.flush();
});
