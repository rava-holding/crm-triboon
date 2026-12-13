import { describe, expect, it } from "vitest";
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