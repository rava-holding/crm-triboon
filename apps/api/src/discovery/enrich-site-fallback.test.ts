import { describe, expect, it } from "vitest";
import { buildHomeFetchUrls } from "./enrich-site-fallback";
import { extractContacts } from "./enrich";

describe("buildHomeFetchUrls", () => {
  it("tries bare, www, https and http", () => {
    const urls = buildHomeFetchUrls("khanehshokolati.com");
    expect(urls).toContain("https://khanehshokolati.com/");
    expect(urls).toContain("https://www.khanehshokolati.com/");
    expect(urls).toContain("http://khanehshokolati.com/");
  });
});

describe("plain text contacts", () => {
  it("finds phones in cached discovery text", () => {
    const text = "تماس: ۰۲۱-۸۸۷۷۶۶۵۵ و info@shop.ir";
    const c = extractContacts(`<motion>${text}</motion>`, "https://example.com/");
    expect(c.phones.length).toBeGreaterThan(0);
    expect(c.emails).toContain("info@shop.ir");
  });
});