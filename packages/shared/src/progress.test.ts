import { describe, expect, it } from "vitest";
import { formatJobSearchCredits } from "./progress";

describe("formatJobSearchCredits", () => {
  it("shows breakdown when discovery and seo credits exist", () => {
    expect(formatJobSearchCredits({ searchCredits: 10, searchCreditsDiscovery: 3, searchCreditsSeo: 7 })).toBe(
      "۱۰ اعتبار (کشف ۳، بک‌لینک ۷)",
    );
  });

  it("shows seo-only breakdown", () => {
    expect(formatJobSearchCredits({ searchCredits: 7, searchCreditsDiscovery: 0, searchCreditsSeo: 7 })).toBe(
      "۷ اعتبار (بک‌لینک ۷)",
    );
  });

  it("falls back to total when no breakdown", () => {
    expect(formatJobSearchCredits({ searchCredits: 5 })).toBe("۵ اعتبار");
  });

  it("returns null when zero credits", () => {
    expect(formatJobSearchCredits({ searchCredits: 0 })).toBeNull();
  });
});