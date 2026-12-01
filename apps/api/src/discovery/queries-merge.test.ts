import { describe, expect, it } from "vitest";
import { cleanQueries, mergeComplementQueries, MAX_QUERIES } from "./queries";

describe("mergeComplementQueries", () => {
  it("appends without replacing user phrases", () => {
    const user = ["میز اداری", "تولیدکننده میز اداری"];
    const out = mergeComplementQueries(user, ["عمده میز اداری", "میز اداری", "نصب میز"]);
    expect(out.slice(0, 2)).toEqual(user);
    expect(out.some((q) => q.includes("عمده"))).toBe(true);
    expect(out.length).toBeLessThanOrEqual(MAX_QUERIES);
  });
});

describe("cleanQueries volume", () => {
  it("stores 20 and 30 distinct phrases", () => {
    const base = Array.from({ length: 22 }, (_, i) => `قطب-${i}-${i * 3}`);
    expect(cleanQueries(base, 20)).toHaveLength(20);
    const big = Array.from({ length: 35 }, (_, i) => `قطب-${i}-${i * 7}`);
    expect(cleanQueries(big, 30)).toHaveLength(30);
  });
});