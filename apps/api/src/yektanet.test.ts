import { describe, expect, it } from "vitest";
import { planPanelCharges } from "./etl/yektanet";

const row = (over: Record<string, string>) => ({
  "آیدی درخواست شارژ": "1", "زمان شمسی ساخت": "1403-10-22", "نام مشتری": "https://www.parspack.com/",
  "مبلغ تراکنش": "70000000", "وضعیت پرداخت": "paid", "وضعیت تراکنش": "تایید شده", "توضیحات": "تهاتر با پارس پک\r\nلینک", ...over,
});

describe("panel charge planning", () => {
  it("converts rial to toman, normalizes the domain and keeps only paid, confirmed rows", () => {
    const plan = planPanelCharges([
      row({}),
      row({ "آیدی درخواست شارژ": "2", "وضعیت پرداخت": "pending" }),
      row({ "آیدی درخواست شارژ": "3", "زمان شمسی ساخت": "نامعتبر" }),
      row({ "آیدی درخواست شارژ": "4", "مبلغ تراکنش": "" }),
      row({ "آیدی درخواست شارژ": "" }),
    ]);
    expect(plan.charges).toEqual([{ key: "yektanet:1", customer: "https://www.parspack.com/", domain: "parspack.com", dateIso: "2025-01-11", toman: 7_000_000, note: "تهاتر با پارس پک" }]);
    expect(plan.rejected.map((r) => [r.id, r.reason])).toEqual([["2", "not_paid"], ["3", "bad_date"], ["4", "bad_amount"]]);
  });
});
