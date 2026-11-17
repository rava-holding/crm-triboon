import { describe, expect, it } from "vitest";
import { MAX_QUERIES, cleanQueries } from "./discovery/queries";

describe("search phrase cap", () => {
  it("keeps up to 12 distinct phrases and drops duplicates and extras", () => {
    expect(MAX_QUERIES).toBe(12);
    const many = Array.from({ length: 15 }, (_, i) => `عبارت شمارهٔ ${i + 1}`);
    expect(cleanQueries(many)).toHaveLength(12);
    expect(cleanQueries(["کارت گرافیک", "کارت  گرافیک", "x"])).toEqual(["کارت گرافیک"]);
  });
});

import { hitsToShops } from "./discovery/websearch";
describe("found-by tracking for web sources", () => {
  it("tags each shop with the phrase that found it", () => {
    const shops = hitsToShops([{ link: "https://shop.ir/p", title: "فروشگاه الف - کارت گرافیک" }], "google", "RX 9070 GRE");
    expect(shops[0].queries).toEqual(["RX 9070 GRE"]);
    expect(hitsToShops([{ link: "https://shop.ir/p", title: "x" }], "google")[0].queries).toBeUndefined();
  });
});
