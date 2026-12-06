import { describe, expect, it } from "vitest";
import { SETTINGS } from "@triboon/shared";

describe("seo insights phase3", () => {
  it("discovery.seoInsightsPhase3 defaults off", () => {
    expect(SETTINGS.find((s) => s.key === "discovery.seoInsightsPhase3")?.default).toBe(false);
  });
});