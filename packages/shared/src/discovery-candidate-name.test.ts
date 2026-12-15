import { describe, expect, it } from "vitest";
import { normalizeDiscoveryCandidateName, supplierBrand } from "./discovery-candidate-name";

describe("normalizeDiscoveryCandidateName", () => {
  it("strips raw URL titles", () => {
    expect(normalizeDiscoveryCandidateName("https://sabtkarimkhan.com/foo", "sabtkarimkhan.com")).toBe("sabtkarimkhan");
  });

  it("keeps brand-like titles", () => {
    expect(normalizeDiscoveryCandidateName("شکلات ویستا", "vista.ir")).toBe("شکلات ویستا");
  });
});

describe("supplierBrand", () => {
  const queries = "«هیتر برقی»:  | «پخش هیتر تابشی برقی دیواری»: ";

  it("keeps the domain when the shop name is the domain and evidence is only search queries", () => {
    expect(supplierBrand("nm-2.ir", "nm-2.ir", queries)).toBe("nm-2.ir");
  });

  it("does not keep a stored search phrase that was copied from query evidence", () => {
    expect(supplierBrand("پخش هیتر تابشی برقی دیواری:", "nm-2.ir", queries)).toBe("nm-2.ir");
  });

  it("uses a real brand shown after the product title", () => {
    expect(supplierBrand("nm-2.ir", "nm-2.ir", "خرید هیتر برقی | فروشگاه شقایق")).toBe("فروشگاه شقایق");
    expect(supplierBrand("خرید گیفت کارت اپل【𝔾iftcard𝕊tore】", "giftcardstore.ir")).toBe("GiftcardStore");
  });

  it("falls back to the domain when nothing identifiable is present", () => {
    expect(supplierBrand("nm-2.ir", "nm-2.ir")).toBe("nm-2.ir");
    expect(supplierBrand("", "nm-2.ir", "خرید هیتر برقی")).toBe("nm-2.ir");
  });

  it("keeps a previously identified shop name", () => {
    expect(supplierBrand("فروشگاه شقایق", "nm-1.ir", queries)).toBe("فروشگاه شقایق");
    expect(supplierBrand("پخش کراتین پارس", "creatine.ir", "«کراتین»: ")).toBe("پخش کراتین پارس");
  });
});it("labels saved domain-only Subgame cards", () => {
  expect(supplierBrand("subgame.ir", "subgame.ir")).toBe("ساب‌گیم");
});
