import { describe, expect, it } from "vitest";
import { DISCOVERY_LANDING_FRESH_MS, isDiscoveryLandingFresh } from "./discovery-landing";

describe("isDiscoveryLandingFresh", () => {
  const base = Date.parse("2026-12-05T12:00:00.000Z");

  it("is fresh within two days", () => {
    const last = new Date(base - DISCOVERY_LANDING_FRESH_MS + 60_000).toISOString();
    expect(isDiscoveryLandingFresh(last, base)).toBe(true);
  });

  it("is stale after two days", () => {
    const last = new Date(base - DISCOVERY_LANDING_FRESH_MS - 1).toISOString();
    expect(isDiscoveryLandingFresh(last, base)).toBe(false);
  });

  it("handles null", () => {
    expect(isDiscoveryLandingFresh(null, base)).toBe(false);
  });
});