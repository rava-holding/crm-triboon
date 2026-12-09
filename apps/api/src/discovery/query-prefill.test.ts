import { describe, expect, it } from "vitest";
import { instantQueryPrefill, relevantFallbackQueries } from "./queries";

describe("instant query prefill", () => {
  it("شامل نقش‌های تأمین و کلیدواژهٔ کاتالوگ می‌شود", () => {
    const r = {
      title: "مک بوک",
      product: "مک بوک",
      kind: "goods",
      description: null,
      products: [{ name: "مک بوک", keywords: ["MacBook", "اپل"] }],
      categoryKeywords: ["لپ‌تاپ"],
    };
    const q = relevantFallbackQueries(r, 12);
    expect(q[0]).toMatch(/مک/);
    expect(q.some((x) => /عمده|واردکننده|سازمانی/i.test(x))).toBe(true);
    expect(q.some((x) => /MacBook/i.test(x))).toBe(true);
    expect(instantQueryPrefill(r, 8).length).toBeGreaterThanOrEqual(5);
  });
});