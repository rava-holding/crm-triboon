import { describe, expect, it, vi } from "vitest";
vi.mock("../db/schema", () => ({ discoveryJobs: {} }));
vi.mock("drizzle-orm", () => ({ eq: () => ({}), sql: (x: unknown) => x }));

import { ProgressTracker } from "./progress";

describe("ProgressTracker.pulse", () => {
  it("keeps save active across updates until finish", () => {
    const db = { update: () => ({ set: () => ({ where: () => Promise.resolve() }) }) };
    const t = new ProgressTracker(db as never, 1, undefined);
    t.start("save", "ذخیره اولیه");
    t.pulse("save", 3, 5, "ادامه تحلیل");
    expect(t.p.stages.save.state).toBe("active");
    expect(t.p.stages.save.done).toBe(3);
    expect(t.p.stages.save.total).toBe(5);
    t.finish("save", "تمام");
    expect(t.p.stages.save.state).toBe("done");
    expect(t.p.stages.save.endedAt).toBeDefined();
    expect(t.p.stages.save.detail).toBe("تمام");
  });
});