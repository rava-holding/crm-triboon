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
