import { describe, expect, it } from "vitest";
import { evaluateSoftDeadline, JOB_DEADLINE_EXTENSION_MS } from "./soft-deadline";

describe("evaluateSoftDeadline", () => {
  const startedAt = 1_000_000;

  it("extends when quota open and recent progress", () => {
    const d = evaluateSoftDeadline({
      startedAt,
      currentEndsAt: startedAt + 8 * 60_000,
      extensionsUsed: 0,
      lastProgressAt: startedAt + 7 * 60_000,
      saved: 3,
      requested: 10,
      budgetOk: true,
      now: startedAt + 8 * 60_000,
    });
    expect(d.action).toBe("extend");
    if (d.action === "extend") expect(d.extensionMs).toBe(JOB_DEADLINE_EXTENSION_MS);
  });

  it("stops at max extensions", () => {
    const d = evaluateSoftDeadline({
      startedAt,
      currentEndsAt: startedAt + 10 * 60_000,
      extensionsUsed: 3,
      lastProgressAt: startedAt + 9 * 60_000,
      saved: 2,
      requested: 10,
      budgetOk: true,
      now: startedAt + 10 * 60_000,
    });
    expect(d.action).toBe("stop");
  });

  it("stops when budget exhausted", () => {
    const d = evaluateSoftDeadline({
      startedAt,
      currentEndsAt: startedAt + 8 * 60_000,
      extensionsUsed: 0,
      lastProgressAt: startedAt + 7 * 60_000,
      saved: 1,
      requested: 5,
      budgetOk: false,
      now: startedAt + 8 * 60_000,
    });
    expect(d.action).toBe("stop");
    if (d.action === "stop") expect(d.reason).toMatch(/بودجه/);
  });
});