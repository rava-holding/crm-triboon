import { describe, expect, it } from "vitest";
import { discoveryDomainQualityReason, shouldRejectDiscoveryCandidate } from "./discovery-domain-quality";

describe("discovery-domain-quality", () => {
  it("rejects marketplaces and aggregators", () => {
    expect(shouldRejectDiscoveryCandidate("snappfood.ir")).toBe(true);
    expect(shouldRejectDiscoveryCandidate("shop.avval.ir")).toBe(true);
    expect(discoveryDomainQualityReason("sabtkarimkhan.com")).toBe("registration_service");
  });

  it("rejects listing/article evidence", () => {
    expect(shouldRejectDiscoveryCandidate("example.com", "https://vista.ir/t/19/chocolate")).toBe(true);
  });
});