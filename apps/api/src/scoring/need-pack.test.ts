import { describe, expect, it } from "vitest";
import { buildNeed, type NeedCategory } from "./need";
import { packNeedForAi, splitDescriptionText } from "./need-pack";

const cat = (name: string, kw: string[]): NeedCategory => ({
  id: 1, name, path: name, keywords: kw, torobRef: null, emallsRef: null,
});

const baseMeta = {
  kind: "goods" as const,
  purposeKey: "internal_need",
  purposeLabel: "نیاز داخلی",
  quantity: "۱۰۰ عدد",
  estimatedValueRial: 45_000_000_000,
  dueDate: "1405-06-30",
  referenceLinks: [{ title: "نمونه", host: "example.ir" }],
  attachmentCount: 2,
};

describe("splitDescriptionText", () => {
  it("خطوط الزامی را از ترجیح جدا می‌کند و خلاصه نمی‌اندازد", () => {
    const longNeutral = "توضیح کلی ".repeat(40);
    const text = `الزام: فقط برند SAMSUNG\nترجیح: رنگ مشکی\n${longNeutral}\nمدل باید 990 پرو باشد`;
    const s = splitDescriptionText(text);
    expect(s.constraintLines.some((l) => /SAMSUNG|990/.test(l))).toBe(true);
    expect(s.preferenceLines.some((l) => /مشکی/.test(l))).toBe(true);
  });
});

describe("packNeedForAi regression", () => {
  it("فیلدهای فرم پر شده: مقدار و بودجه در essentials الزام", () => {
    const n = buildNeed("لیوان یکبارمصرف", "برای رستوران", [{ id: 1, name: "لیوان", keywords: [] }], null, false, [], [], baseMeta);
    const p = packNeedForAi(n) as {
      essentials: { requiredQuantity?: string; budgetCap?: string; deliveryDeadline?: string };
      hints?: { unspecifiedFields?: string[] };
    };
    expect(p.essentials.requiredQuantity).toContain("۱۰۰");
    expect(p.essentials.budgetCap).toMatch(/تومان/);
    expect(p.essentials.deliveryDeadline).toBeDefined();
    expect((p.hints?.unspecifiedFields ?? [])).not.toContain("quantity");
  });

  it("نیاز تخصصی با برند و مدل در عنوان در essentials می‌ماند", () => {
    const n = buildNeed("کارت گرافیک ASUS RTX 4070", null, [{ id: 2, name: "کارت گرافیک", keywords: ["GPU"] }], null, false, [], []);
    const p = packNeedForAi(n) as { essentials: { title: string } };
    expect(p.essentials.title).toMatch(/4070/);
  });

  it("چندمحصولی: همه محصولات در payload", () => {
    const n = buildNeed("تجهیزات استودیو", null, [
      { id: 1, name: "میکروفون", keywords: [] },
      { id: 2, name: "کارت صدا", keywords: [] },
    ], null, false, [], []);
    const p = packNeedForAi(n) as { essentials: { products: { name: string }[] } };
    expect(p.essentials.products).toHaveLength(2);
  });

  it("حجم خرید بالا در essentials.requiredQuantity", () => {
    const n = buildNeed("سوزن تزریق", null, [], null, false, [], [], { ...baseMeta, quantity: "۵۰۰۰ جعبه" });
    const p = packNeedForAi(n) as { essentials: { requiredQuantity?: string } };
    expect(p.essentials.requiredQuantity).toContain("۵۰۰۰");
  });

  it("توضیحات طولانی: الزام خط آخر حفظ می‌شود نه فقط ۳۰۰ کاراکتر اول", () => {
    const filler = "جملهٔ خنثی. ".repeat(80);
    const n = buildNeed("پمپ آب", `${filler}\nفقط مدل Grundfos CR ۵-۸`, [], null, false, [], []);
    const p = packNeedForAi(n) as { essentials: { constraints?: string[] } };
    expect(p.essentials.constraints?.some((c) => /Grundfos|فقط مدل/.test(c))).toBe(true);
  });

  it("دستهٔ استنتاج‌شده: نقش کمکی، بدون keywords پهن", () => {
    const n = buildNeed("مداد مشکی", null, [], cat("کیف و چاپ", ["بسته‌بندی", "چاپ"]), false, [], []);
    const p = packNeedForAi(n) as { category?: { role?: string; keywords?: string[] } };
    expect(p.category?.role).toBe("catalog_hint_only");
    expect(p.category?.keywords).toBeUndefined();
    expect((p.category as { note?: string })?.note).toMatch(/Do not replace/);
  });

  it("دستهٔ صریح کاربر: keywords مجاز", () => {
    const n = buildNeed("مداد مشکی", null, [], cat("لوازم تحریر", ["مداد", "خودکار"]), true, [], []);
    const p = packNeedForAi(n) as { category?: { role?: string; keywords?: string[] } };
    expect(p.category?.role).toBe("user_selected");
    expect(p.category?.keywords?.length).toBeGreaterThan(0);
  });

  it("مشخصات متناقض: عنوان و constraints هر دو به مدل می‌رسند", () => {
    const n = buildNeed("هیتر برقی", "الزام: فقط فضای باز\nترجیح: برند A", [], cat("لوازم خانگی", ["جارو"]), true, [
      { question: "نوع؟", answer: "تابشی" },
    ], []);
    const p = packNeedForAi(n) as { essentials: { title: string; constraints?: string[] }; category?: { path: string } };
    expect(p.essentials.title).toBe("هیتر برقی");
    expect(p.essentials.constraints?.join(" ")).toMatch(/تابشی|فضای باز/);
    expect(p.category?.path).toContain("لوازم خانگی");
  });

  it("فیلدهای نامشخص علامت‌گذاری می‌شوند", () => {
    const n = buildNeed("سرویس نظافت", null, [], null, false, [], [], {
      kind: null, purposeKey: "unknown", purposeLabel: null, quantity: null,
      estimatedValueRial: null, dueDate: null, referenceLinks: [], attachmentCount: 0,
    });
    const p = packNeedForAi(n) as { hints: { unspecifiedFields?: string[]; treatUnspecifiedAsUnknown?: boolean } };
    expect(p.hints.treatUnspecifiedAsUnknown).toBe(true);
    expect(p.hints.unspecifiedFields).toEqual(expect.arrayContaining(["quantity", "budget", "deliveryDeadline"]));
  });
});