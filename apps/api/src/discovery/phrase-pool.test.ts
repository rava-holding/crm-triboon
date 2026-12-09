import { describe, expect, it } from "vitest";
import { DISCOVERY_MAX_QUERIES } from "@triboon/shared";
import { _testFilterUnused, _testHiddenCap, _testNeedCacheKey } from "./phrase-pool";
import type { NeedContext } from "../scoring/need";

const baseNeed = (): NeedContext => ({
  title: "مک بوک",
  description: null,
  groups: [["مک بوک"]],
  productGroups: [["مک بوک"]],
  products: [{ id: 1, name: "مک بوک", keywords: [] }],
  category: null,
  categoryExplicit: false,
  kind: "goods",
  purposeKey: "unknown",
  searchQueries: [],
  brief: [],
  referenceLinks: [],
  attachmentCount: 0,
  quantity: null,
  estimatedValueRial: null,
  dueDate: null,
  purposeLabel: null,
});

describe("phrase pool cache", () => {
  const keyOpts = { enhancedQueryGen: false, queryModel: null as string | null };

  it("cache key is stable when visible phrase list changes", () => {
    const n = baseNeed();
    const a = _testNeedCacheKey(n, keyOpts);
    const b = _testNeedCacheKey({ ...n, searchQueries: ["مک بوک", "واردکننده"] }, keyOpts);
    expect(a).toBe(b);
  });

  it("cache key changes when need title changes", () => {
    const a = _testNeedCacheKey(baseNeed(), keyOpts);
    const b = _testNeedCacheKey({ ...baseNeed(), title: "آیفون" }, keyOpts);
    expect(a).not.toBe(b);
  });
});

describe("phrase pool capacity", () => {
  it("hidden cap is total max minus visible count", () => {
    expect(_testHiddenCap(7)).toBe(DISCOVERY_MAX_QUERIES - 7);
    expect(_testHiddenCap(50)).toBe(0);
  });
});

describe("phrase pool filter", () => {
  it("drops duplicates and near-duplicates", () => {
    const pool = [
      { text: "واردکننده مک بوک", origin: "ai" as const },
      { text: "خرید عمده مک بوک", origin: "ai" as const },
    ];
    const out = _testFilterUnused(pool, ["مک بوک", "واردکننده مک بوک"]);
    expect(out.map((x) => x.text)).toEqual(["خرید عمده مک بوک"]);
  });
});
