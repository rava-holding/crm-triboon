import { describe, expect, it } from "vitest";
import { classifyQueryDimension, cleanDiscoveryQueries, DISCOVERY_MAX_QUERIES, isNearDuplicatePhrase, pickNextQueryChannel } from "./discovery-queries";

describe("discovery query hygiene", () => {
  it("keeps distinct dimensions with shared product word", () => {
    expect(isNearDuplicatePhrase("میز اداری", "تولیدکننده میز اداری")).toBe(false);
    expect(isNearDuplicatePhrase("میز اداری", "میز اداری سازمانی")).toBe(false);
  });

  it("caps at DISCOVERY_MAX_QUERIES", () => {
    const many = Array.from({ length: 60 }, (_, i) => `قطب-${i}-${i * 17 + 3}`);
    expect(cleanDiscoveryQueries(many)).toHaveLength(DISCOVERY_MAX_QUERIES);
  });

  it("classifies dimensions", () => {
    expect(classifyQueryDimension("کارخانه مبل")).toBe("manufacturer");
    expect(classifyQueryDimension("نصب دوربین")).toBe("service");
    expect(classifyQueryDimension("عمده خودکار")).toBe("wholesale");
    expect(classifyQueryDimension("فروشگاه چراغ")).toBe("supplier");
  });

  it("rotates append channel toward missing wholesale/org/shop", () => {
    const existing = ["تولیدکننده چراغ", "کارخانه چراغ", "سازنده چراغ"];
    expect(pickNextQueryChannel(existing)).not.toBe("manufacturer");
  });
});
it("keeps single digit sizes distinct and folds equivalent Persian/Latin digits", () => {
  expect(cleanDiscoveryQueries(["میز ناهارخوری ۴ نفره", "میز ناهارخوری ۶ نفره", "میز ناهارخوری 6 نفره", "میز ناهارخوری ۸ نفره"])).toHaveLength(3);
});
