import { describe, expect, it } from "vitest";
import { classifyRel, hasReportageSignal, inferMediaType, isNonEditorialHost, isTransientSearchError, registrableDomain, seoValue } from "./index";

describe("seo helpers", () => {
  it("registrableDomain merges subdomains and handles co.ir style", () => {
    expect(registrableDomain("blog.example.ir")).toBe("example.ir");
    expect(registrableDomain("example.ir")).toBe("example.ir");
    expect(registrableDomain("a.b.example.co.ir")).toBe("example.co.ir");
  });
  it("aggregators and platforms are not editorial hosts", () => {
    for (const h of ["torob.com", "www.torob.com", "m.emalls.ir", "instagram.com", "t.me", "digikala.com"]) expect(isNonEditorialHost(h)).toBe(true);
    for (const h of ["khabaronline.ir", "taniroo.ir", "search.bertina.ir"]) expect(isNonEditorialHost(h)).toBe(false);
  });
  it("classifies rel, sponsored strongest", () => {
    expect(classifyRel(null)).toBe("followed");
    expect(classifyRel("noopener")).toBe("followed");
    expect(classifyRel("nofollow")).toBe("nofollow");
    expect(classifyRel("nofollow ugc")).toBe("ugc");
    expect(classifyRel("sponsored nofollow")).toBe("sponsored");
  });
  it("reportage needs a strong signal; a generic ad label is not enough", () => {
    expect(hasReportageSignal({ title: "رپورتاژ آگهی: معرفی فروشگاه" })).toBe(true);
    expect(hasReportageSignal({ url: "https://news.ir/advertorial/some-shop" })).toBe(true);
    expect(hasReportageSignal({ articleText: "این یک پست مهمان است" })).toBe(true);
    expect(hasReportageSignal({ title: "مقایسهٔ قیمت", articleText: "نتایج حمایت شده و اسپانسر در منو" })).toBe(false);
    expect(hasReportageSignal({ title: "Sponsored" })).toBe(false);
  });
  it("classifies transient Serper/network errors", () => {
    expect(isTransientSearchError("Serper 429: Too Many Requests")).toBe(true);
    expect(isTransientSearchError("Serper 503: unavailable")).toBe(true);
    expect(isTransientSearchError("دامنه نامعتبر")).toBe(false);
  });
  it("infers media type from path heuristics", () => {
    expect(inferMediaType("https://khabaronline.ir/news/123", "")).toBe("news");
    expect(inferMediaType("https://x.ir/blog/post", "")).toBe("blog");
  });
  it("seoValue weights followed links over nofollow and handles old data", () => {
    const followed = seoValue({ referringHosts: 4, reportageHosts: 0, followedHosts: 4 });
    const nofollow = seoValue({ referringHosts: 4, reportageHosts: 0, followedHosts: 0 });
    expect(followed).toBeGreaterThan(nofollow);
    expect(seoValue({ referringHosts: 4, reportageHosts: 0 })).toBe(followed); // داده قدیمی = همه دنبال‌شونده
    expect(seoValue({ referringHosts: 0, reportageHosts: 2 })).toBeGreaterThan(0.25);
  });
});
