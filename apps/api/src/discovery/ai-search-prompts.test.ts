import { describe, expect, it } from "vitest";
import { enhancedAiSearchSystem, legacyAiSearchSystem } from "./ai-search-prompts";

describe("ai search prompts", () => {
  it("legacy prompt unchanged in spirit", () => {
    const s = legacyAiSearchSystem(10);
    expect(s).toContain("Digikala");
    expect(s).not.toContain("do NOT require .ir");
    expect(s).toMatch(/untrusted/i);
    expect(s).toMatch(/does not make that site a supplier/i);
  });

  it("enhanced prompt allows .com and stresses relevance", () => {
    const s = enhancedAiSearchSystem(10, "wholesale");
    expect(s).toMatch(/do NOT require .ir/i);
    expect(s).toMatch(/B2B|wholesal/i);
  });
});