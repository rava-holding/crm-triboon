import { describe, expect, it } from "vitest";
import { exactNameMatches, resolveSuggestCategoryId } from "./suggest";

describe("exactNameMatches", () => {
  const prods = [
    { id: 1, name: "لیوان", category_id: 10 },
    { id: 2, name: "لیوان کاغذی", category_id: 10 },
    { id: 3, name: "چاپ لیوان", category_id: 11 },
    { id: 4, name: "دستگاه سیل لیوان", category_id: 12 },
    { id: 5, name: "میز", category_id: 20 },
  ];

  it("prefers exact product name over longer names that only share a word", () => {
    const hits = exactNameMatches(prods, "لیوان");
    expect(hits.map((p) => p.id)).toEqual([1]);
  });

  it("keeps precise multi-word matches when title has those words", () => {
    const hits = exactNameMatches(prods, "لیوان کاغذی");
    expect(hits[0]?.id).toBe(2);
  });
});

describe("resolveSuggestCategoryId", () => {
  const cats = [
    { id: 1, name: "کیف، چاپ و بسته‌بندی", parent_id: null },
    { id: 2, name: "بسته‌بندی", parent_id: 1 },
    { id: 3, name: "خانه و آشپزخانه", parent_id: null },
    { id: 4, name: "ظروف و آشپزخانه", parent_id: 3 },
  ];

  it("rehomes لیوان from packaging subcategory to kitchenware", () => {
    expect(resolveSuggestCategoryId(cats, "لیوان", 2)).toBe(4);
    expect(resolveSuggestCategoryId(cats, "لیوان", 4)).toBe(4);
    expect(resolveSuggestCategoryId(cats, "میز", 2)).toBe(2);
  });
});