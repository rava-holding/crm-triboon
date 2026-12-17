import { expect, it, vi } from "vitest";
import type { AppDeps } from "../context";
import { offpageCapacity, slowOffpage } from "./offpage-capacity";

it("halves new admissions after throttling and restores the configured limit after a quiet minute", () => {
  const deps = {} as AppDeps;
  vi.useFakeTimers();
  try {
    expect(offpageCapacity(deps, undefined)).toBe(8);
    slowOffpage(deps);
    expect(offpageCapacity(deps, 12)).toBe(6);
    expect(offpageCapacity(deps, 1)).toBe(1);
    vi.advanceTimersByTime(59_000);
    slowOffpage(deps);
    vi.advanceTimersByTime(2_000);
    expect(offpageCapacity(deps, 8)).toBe(4);
    vi.advanceTimersByTime(58_000);
    expect(offpageCapacity(deps, 8)).toBe(8);
  } finally {
    vi.useRealTimers();
  }
});
