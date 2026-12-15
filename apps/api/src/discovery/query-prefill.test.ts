import { describe, expect, it } from "vitest";
import { balanceSearchPhrases, cleanGeneratedQueries, instantQueryPrefill, relevantFallbackQueries } from "./queries";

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
it("keeps location and model even with broader catalog terms", () => {
  const title = "کارت گرافیک RX 9070 شیراز";
  const phrases = relevantFallbackQueries({ title, product: "کارت گرافیک", categoryKeywords: ["قطعات"] }, 12);
  expect(phrases.length).toBeGreaterThan(2);
  expect(phrases.every((q) => q.includes("9070") && q.includes("شیراز"))).toBe(true);
});

it("targets service providers without unrelated product channels", () => {
  const phrases = relevantFallbackQueries({ title: "طراحی سایت برای شرکت کمک رسان", product: null }, 12);
  expect(phrases.join(" ")).toContain("پیمانکار");
  expect(phrases.join(" ")).not.toMatch(/اپل|MacBook|واردکننده|عمده|کارخانه/);
});

it("cleans numbered model output and drops generic and URL-only searches", () => {
  expect(cleanGeneratedQueries(["۱. پخش برنج", "پخش برنج", "خرید آنلاین", "https://example.org", "123", "• نصب کولر"]))
    .toEqual(["پخش برنج", "نصب کولر"]);
});

it("mixes short, medium and detailed searches even if all model phrases are long", () => {
  const title = "مبلمان اداری";
  const rules = relevantFallbackQueries({ title, product: null }, 7);
  const model = ["خرید عمده مبلمان اداری برای تجهیز دفتر کار", "تولید کننده مبلمان اداری برای شرکت های خصوصی"];
  for (const list of [rules, balanceSearchPhrases(title, model, rules, 7)]) {
    expect(list).toHaveLength(7);
    expect(list).toContain("خرید مبلمان اداری");
    expect(list.some(q => q.split(" ").length === 4)).toBe(true);
    expect(list.some(q => q.split(" ").length >= 6)).toBe(true);
    expect(new Set(list).size).toBe(7);
  }
  expect(balanceSearchPhrases(title, model, rules, 7)).toContain(model[0]);
});

it("retains seven commercial entry points for office furniture", () => {
  const q = instantQueryPrefill({ title: "مبلمان اداری", product: "مبلمان اداری", kind: "goods", description: null }, 7);
  expect(new Set(q).size).toBe(7);
  expect(q.join(" ")).toMatch(/تولیدکننده/);
  expect(q.join(" ")).toMatch(/تجهیز/);
});
