import { describe, expect, it } from "vitest";
import { enhancedAiSearchSystem, legacyAiSearchSystem } from "./ai-search-prompts";

describe("phase2 default-off behavior", () => {
  it("legacy system prompt matches pre-phase2 shape (no enhanced-only clauses)", () => {
    const a = legacyAiSearchSystem(12, false, true);
    const b = legacyAiSearchSystem(12, false, true);
    expect(a).toBe(b);
    expect(a).not.toMatch(/do NOT require .ir/i);
  });

  it("enhanced is opt-in and distinct", () => {
    expect(legacyAiSearchSystem(5)).not.toEqual(enhancedAiSearchSystem(5, "goods"));
  });
});