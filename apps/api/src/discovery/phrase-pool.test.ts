import { describe, expect, it } from "vitest";
import { DISCOVERY_MAX_QUERIES } from "@triboon/shared";
import { _testFilterUnused, _testHiddenCap, _testNeedCacheKey, composeInitialPhraseList, phraseBatchFailureOutcome, phraseBatchWouldExceedDailyCap } from "./phrase-pool";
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

describe("initial phrases", () => {
  it("uses pool stock and does not call the list AI when rules must fill the gap", () => {
    const pool = [
      { text: "نمایندگی رسمی اپل", origin: "ai" as const },
      { text: "خرید عمده مک بوک", origin: "ai" as const },
    ];
    const mixed = composeInitialPhraseList(pool, ["مک بوک", "خرید عمده مک بوک", "واردکننده مک بوک"], 4);
    expect(mixed.source).toBe("rule");
    expect(mixed.queries[0]).toBe("نمایندگی رسمی اپل");
    expect(mixed.queries).toContain("واردکننده مک بوک");
    expect(mixed.queries.filter((q) => q === "خرید عمده مک بوک")).toHaveLength(1);
    const only = composeInitialPhraseList(pool, ["مک بوک"], 2);
    expect(only).toEqual({ queries: ["نمایندگی رسمی اپل", "خرید عمده مک بوک"], source: "ai" });
  });
});

describe("phrase batch budget", () => {
  it("blocks a new batch when the daily remainder cannot cover the guard", () => {
    expect(phraseBatchWouldExceedDailyCap(4.99, 0, 5)).toBe(true);
    expect(phraseBatchWouldExceedDailyCap(0.008, 0.13, 5)).toBe(false);
    expect(phraseBatchWouldExceedDailyCap(10, 0, 0)).toBe(false);
  });
});

describe("phrase batch failure", () => {
  it("does not reuse a dispatched or uncertain key", () => {
    expect(phraseBatchFailureOutcome("نتیجهٔ Provider نامشخص است؛ فراخوانی مجدد بدون محافظت انجام نمی‌شود")).toBe("stuck_prior");
    expect(phraseBatchFailureOutcome("The operation was aborted due to timeout")).toBe("dispatched_uncertain");
    expect(phraseBatchFailureOutcome("سقف هزینهٔ روزانهٔ هوش مصنوعی پر شده است")).toBe("pre_dispatch");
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
