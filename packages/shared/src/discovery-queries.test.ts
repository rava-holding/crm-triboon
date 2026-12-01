import { describe, expect, it } from "vitest";
import { classifyQueryDimension, cleanDiscoveryQueries, DISCOVERY_MAX_QUERIES, isNearDuplicatePhrase } from "./discovery-queries";

describe("discovery query hygiene", () => {
  it("keeps distinct dimensions with shared product word", () => {
    expect(isNearDuplicatePhrase("میز اداری", "تولیدکننده میز اداری")).toBe(false);
    expect(isNearDuplicatePhrase("میز اداری", "میز اداری سازمانی")).toBe(false);
  });

  it("caps at DISCOVERY_MAX_QUERIES", () => {
    const many = Array.from({ length: 40 }, (_, i) => `قطب-${i}-${i * 17 + 3}`);
    expect(cleanDiscoveryQueries(many)).toHaveLength(DISCOVERY_MAX_QUERIES);
  });

  it("classifies dimensions", () => {
    expect(classifyQueryDimension("کارخانه مبل")).toBe("manufacturer");
    expect(classifyQueryDimension("نصب دوربین")).toBe("service");
    expect(classifyQueryDimension("عمده خودکار")).toBe("wholesale");
  });
});