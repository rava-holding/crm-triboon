import { describe, expect, it } from "vitest";
import { requestInfoGap } from "./request-quality";

const base = { title: "رنگ ساختمانی", products: [], description: null, searchQueries: [] };

describe("requestInfoGap", () => {
  it("flags a title-only need", () => {
    expect(requestInfoGap({ ...base, title: "رنگ" }).low).toBe(true);
    expect(requestInfoGap(base).low).toBe(true);
  });
  it("is fine with a product, description or saved queries", () => {
    expect(requestInfoGap({ ...base, products: [{ id: 1 }] }).low).toBe(false);
    expect(requestInfoGap({ ...base, description: "رنگ پلاستیک مات سفید ۱۰ لیتری" }).low).toBe(false);
    expect(requestInfoGap({ ...base, title: "رنگ", searchQueries: ["رنگ پلاستیک"] }).low).toBe(false);
  });
  it("flags a very short title even with a product", () => {
    const g = requestInfoGap({ ...base, title: "رنگ", products: [{ id: 1 }] });
    expect(g.low).toBe(true);
    expect(g.text).toContain("کامل‌تر");
  });
  it("ignores blank description and finished needs", () => {
    expect(requestInfoGap({ ...base, description: "   " }).low).toBe(true);
    expect(requestInfoGap({ ...base, title: "رنگ", status: "done" }).low).toBe(false);
    expect(requestInfoGap({ ...base, title: "رنگ", status: "cancelled" }).low).toBe(false);
  });
});
