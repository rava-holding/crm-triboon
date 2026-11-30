import { describe, expect, it } from "vitest";
import { maybeExpandSavedBuyQueries } from "./expand-queries";

describe("maybeExpandSavedBuyQueries", () => {
  const req = { title: "کیبورد سازمانی", product: "کیبورد", category: null, description: "سازمانی", searchQueries: ["خرید کیبورد"] };

  it("keeps a single non-buy phrase unchanged", () => {
    expect(maybeExpandSavedBuyQueries(["کیبورد مکانیکال"], req)).toEqual(["کیبورد مکانیکال"]);
  });

  it("adds complementary phrases for lone buy-prefix saved query", () => {
    const out = maybeExpandSavedBuyQueries(["خرید کیبورد"], req);
    expect(out[0]).toBe("خرید کیبورد");
    expect(out.length).toBeGreaterThan(1);
    expect(out.some((q) => q.includes("کیبورد") && q !== "خرید کیبورد")).toBe(true);
  });

  it("does not change multiple saved queries", () => {
    const q = ["خرید کیبورد", "کیبورد بی‌سیم"];
    expect(maybeExpandSavedBuyQueries(q, req)).toEqual(q);
  });
});