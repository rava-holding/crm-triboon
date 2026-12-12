import { describe, expect, it } from "vitest";
import { catalogTitleStrongMatches, exactNameMatches, matchCategoryLocal, pickProductCandidates, resolveSuggestCategoryId } from "./suggest";

describe("catalogTitleStrongMatches", () => {
  const prods = [
    { id: 10, name: "هارد و SSD", category_id: 5, keywords: [] as string[], ckw: null as string[] | null },
    { id: 11, name: "لپ‌تاپ", category_id: 5, keywords: [] as string[], ckw: null },
  ];
  it("maps short title to shortest strong catalog name", () => {
    expect(catalogTitleStrongMatches(prods, "هارد").map((p) => p.id)).toEqual([10]);
  });
});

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

describe("matchCategoryLocal", () => {
  const cats = [
    { id: 1, name: "دیجیتال", parent_id: null, keywords: [] as string[] },
    { id: 2, name: "تجهیزات صدا", parent_id: 1, keywords: ["میکروفون", "اسپیکر"] },
    { id: 3, name: "لوازم تحریر", parent_id: null, keywords: ["خودکار", "مداد"] },
  ];
  it("matches subcategory by keyword synonym", () => {
    expect(matchCategoryLocal(cats, "خرید میکروفون استودیو")?.id).toBe(2);
  });
  it("prefers exact category name", () => {
    expect(matchCategoryLocal(cats, "لوازم تحریر")?.id).toBe(3);
  });
});

describe("pickProductCandidates", () => {
  const prods = [
    { id: 1, name: "میکروفون", category_id: 2, keywords: [] as string[], ckw: null as string[] | null },
    { id: 2, name: "دوربین", category_id: 3, keywords: [] as string[], ckw: null },
    { id: 3, name: "لیوان", category_id: 4, keywords: [] as string[], ckw: null },
  ];
  it("includes exact match first and relevant items", () => {
    const picked = pickProductCandidates(prods, "میکروفون استودیو", 10);
    expect(picked[0]?.id).toBe(1);
    expect(picked.some((p) => p.id === 2)).toBe(false);
  });
});