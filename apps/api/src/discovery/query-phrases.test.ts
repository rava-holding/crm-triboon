import { describe, expect, it } from "vitest";
import type { RequestForQuery } from "./queries";
import {
  formatGoogleSearchPhrase,
  flattenReachSearches,
  pickAiSearchQueries,
  pickMarketplaceQueries,
  reachSearchPhrases,
} from "./query-phrases";

const req = (p: Partial<RequestForQuery>): RequestForQuery => ({
  title: "میز اداری", product: "میز اداری", category: null, description: null, searchQueries: [],
  ...p,
});

const deskPhrases = [
  "میز اداری",
  "تولیدکننده میز اداری",
  "عمده میز اداری",
  "میز اداری سازمانی",
  "کارخانه میز و صندلی اداری",
  "پخش میز اداری",
  "میز مدیریت MDF",
  "فروشگاه تخصصی مبلمان اداری",
  "تامین میز اداری شرکت‌ها",
  "میز کنفرانس",
];

const servicePhrases = [
  "نصب دوربین مداربسته",
  "پیمانکار دوربین مداربسته",
  "خدمات دوربین امنیتی ساختمان",
  "راه‌اندازی CCTV سازمانی",
];

describe("pickMarketplaceQueries", () => {
  it("prefers product-like phrases for desk need", () => {
    const mp = pickMarketplaceQueries(deskPhrases, req({}), 2);
    expect(mp).toHaveLength(2);
    expect(mp.some((q) => /میز اداری$/u.test(q) && !/تولید|عمده/.test(q))).toBe(true);
  });
});

describe("pickAiSearchQueries", () => {
  it("deduplicates equivalent Persian phrases even below the limit", () => {
    expect(pickAiSearchQueries(["  میز اداری ", "ميز اداري", "میز اداری", "", "فروش میز"])).toEqual(["میز اداری", "فروش میز"]);
  });

  it("spreads dimensions instead of first eight", () => {
    const ai = pickAiSearchQueries(deskPhrases, 8);
    expect(ai).toHaveLength(8);
    const hasMfg = ai.some((q) => /تولید|کارخانه/.test(q));
    const hasWhole = ai.some((q) => /عمده|پخش/.test(q));
    expect(hasMfg && hasWhole).toBe(true);
    expect(ai[0]).not.toBe(deskPhrases[7]);
  });
});

describe("google and reach phrasing", () => {
  it("skips buy prefix for manufacturer and service", () => {
    expect(formatGoogleSearchPhrase("تولیدکننده میز اداری", "goods")).toBe("تولیدکننده میز اداری");
    expect(formatGoogleSearchPhrase("نصب دوربین", "service")).toBe("نصب دوربین");
    expect(formatGoogleSearchPhrase("میز اداری", "goods")).toBe("خرید میز اداری");
  });

  it("reach uses intent-specific queries", () => {
    expect(reachSearchPhrases("تولیدکننده پلاستیک", "manufacturer")).toEqual(["تولیدکننده پلاستیک"]);
    const svc = reachSearchPhrases("نصب دوربین", "service");
    expect(svc.some((q) => /پیمانکار|خدمات/.test(q))).toBe(true);
    expect(flattenReachSearches(["میز اداری", "عمده میز اداری"], "goods").length).toBeGreaterThan(1);
  });
});

describe("need profiles", () => {
  it("wholesale and service lists are usable", () => {
    expect(pickAiSearchQueries(servicePhrases, 4)).toHaveLength(4);
    expect(pickMarketplaceQueries(servicePhrases, req({ title: "نصب دوربین", product: null }), 2).length).toBeGreaterThan(0);
  });
});