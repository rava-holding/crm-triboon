import { describe, expect, it } from "vitest";
import {
  DISCOVERY_MIN_RESULTS_ADMIN_ONLY,
  discoveryMaxResultsForbidden,
  serperFuelBlocked,
  SERPER_LOW_BALANCE_THRESHOLD,
} from "./discovery-serper-policy";

describe("discovery-serper-policy", () => {
  it("blocks low maxResults for non-admin", () => {
    expect(discoveryMaxResultsForbidden("specialist", 5)).toBe(true);
    expect(discoveryMaxResultsForbidden("manager", 10)).toBe(true);
    expect(discoveryMaxResultsForbidden("admin", 5)).toBe(false);
    expect(discoveryMaxResultsForbidden("specialist", DISCOVERY_MIN_RESULTS_ADMIN_ONLY)).toBe(false);
  });

  it("blocks non-admin when Serper balance is low or under estimate", () => {
    expect(serperFuelBlocked({
      googleEnabled: true,
      provider: "serper",
      estimate: 100,
      providerBalance: 80,
      isAdmin: false,
    })).toBe(true);
    expect(serperFuelBlocked({
      googleEnabled: true,
      provider: "serper",
      estimate: 10,
      providerBalance: SERPER_LOW_BALANCE_THRESHOLD - 1,
      isAdmin: false,
    })).toBe(true);
    expect(serperFuelBlocked({
      googleEnabled: true,
      provider: "serper",
      estimate: 10,
      providerBalance: 200,
      isAdmin: false,
    })).toBe(false);
    expect(serperFuelBlocked({
      googleEnabled: true,
      provider: "serper",
      estimate: 100,
      providerBalance: 20,
      isAdmin: true,
    })).toBe(false);
    expect(serperFuelBlocked({
      googleEnabled: false,
      provider: "serper",
      estimate: 100,
      providerBalance: 0,
      isAdmin: false,
    })).toBe(false);
  });
});