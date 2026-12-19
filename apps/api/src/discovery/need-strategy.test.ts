import { describe, expect, it } from "vitest";
import { augmentQueriesForProfile, inferNeedSearchProfile } from "./need-strategy";
import type { RequestForQuery } from "./queries";

const base = (p: Partial<RequestForQuery>): RequestForQuery => ({
  title: "کیبورد", product: "کیبورد", category: null, description: null, searchQueries: ["کیبورد مکانیکال"],
  ...p,
});

describe("inferNeedSearchProfile", () => {
  it("detects manufacturer and service needs", () => {
    expect(inferNeedSearchProfile(base({ title: "تولیدکننده پلاستیک" }))).toBe("manufacturer");
    expect(inferNeedSearchProfile(base({ title: "نصب داکت", description: "خدمات نصب" }))).toBe("service");
  });

  it("detects wholesale and organizational", () => {
    expect(inferNeedSearchProfile(base({ title: "خرید عمده لوازم تحریر" }))).toBe("wholesale");
    expect(inferNeedSearchProfile(base({ title: "لپ‌تاپ سازمانی", brief: [{ question: "q", answer: "سازمان" }] }))).toBe("organizational");
  });
});

describe("augmentQueriesForProfile", () => {
  it("keeps user queries and appends at most one complementary phrase", () => {
    const q = augmentQueriesForProfile(base({}), ["کیبورد مکانیکال"], "wholesale");
    expect(q[0]).toBe("کیبورد مکانیکال");
    expect(q.some((x) => x.includes("عمده"))).toBe(true);
  });

  it("does not mutate saved phrases when profile is general", () => {
    expect(augmentQueriesForProfile(base({ title: "هیتر" }), ["هیتر تابشی"], "general")).toEqual(["هیتر تابشی"]);
  });
});
it("adds distinct buying phrases for paired goods", () => {
  const q = ["خرید میز و صندلی"];
  const expanded = augmentQueriesForProfile(base({ title: "میز و صندلی" }), q, "goods");
  expect(expanded).toEqual(expect.arrayContaining(["ست میز و صندلی", "قیمت میز و صندلی"]));
  expect(q).toHaveLength(1);
});
