import { supplierBrand } from "@triboon/shared";
import { expect, it } from "vitest";
import { relevantOffer } from "./commercial";

it("requires a seller signal for Apple credit and rejects editorial pages", () => {
  const offer = (title: string, path = "") => relevantOffer("گیفت کارت اپل", title, "https://example.ir/" + path);
  expect(offer("کاربردهای گیفت کارت اپل")).toBe(false);
  expect(offer("گیفت کارت اپل چیست؟ راهنمای خرید")).toBe(false);
  expect(offer("خرید گیفت کارت اپل آیتونز")).toBe(false);
  expect(offer("قیمت گیفت کارت اپل", "blog/apple")).toBe(false);
  expect(offer("قیمت گیفت کارت استیم")).toBe(false);
  expect(offer("خرید گیفت کارت اپل", "product/apple")).toBe(true);
  expect(offer("فروش گیفت کارت اپل با تحویل فوری")).toBe(true);
});

it("rejects generic TV guides but accepts office furniture sellers", () => {
  expect(relevantOffer("تلویزیون", "بهترین مارک تلویزیون ایرانی")).toBe(false);
  expect(relevantOffer("مبلمان اداری", "راهنمای خرید مبلمان")).toBe(false);
  expect(relevantOffer("مبلمان اداری", "فروش مبلمان اداری", "https://x.ir/products/chair")).toBe(true);
});

it("keeps product copy out of brand labels", () => {
  expect(supplierBrand("خرید گیفت کارت اپل", "anargift.com")).toBe("انار گیفت");
  expect(supplierBrand("خرید گیفت کارت اپل【𝔾iftcard𝕊tore】", "giftcardstore.ir")).toBe("GiftcardStore");
  expect(supplierBrand("خرید گیفت کارت اپل", "example.ir")).toBe("example.ir");
});
