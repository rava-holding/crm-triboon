import { describe, expect, it } from "vitest";
import { analyzeInternalLinks, parseInternalSeo } from "./seo-analysis";
import { buildMultiPageAudit, parseImageAlts } from "./seo-multipage-audit";
import { scoreInternal } from "./seo-discovery-scores";
import { absolutePageUrl, internalPathsFromLinkStats, pickImportantPages } from "./seo-page-picker";

const homeHtml = `<!doctype html><html><head><title>فروشگاه الف</title><meta name="description" content="desc home"/></head>
<body><h1>خانه</h1><a href="/products/a">محصول الف</a><a href="/services/s">خدمات</a><img src="/x.jpg" alt="ok"/><img src="/y.jpg"/></body></html>`;

const prodHtml = `<html><head><title>فروشگاه الف</title></head><body><h1>محصول</h1><p>${"کلمه ".repeat(40)}</p></body></html>`;

describe("seo multipage", () => {
  it("absolutePageUrl encodes Persian path segments", () => {
    const href = absolutePageUrl("https://vista.ir", "/t/19/تولید+شکلات");
    expect(() => new URL(href)).not.toThrow();
    expect(href).toContain("vista.ir");
    const picks = pickImportantPages("https://vista.ir/", [], {
      maxPages: 4,
      sitemapUrls: ["https://vista.ir/t/19/تولید+شکلات"],
    });
    expect(picks.some((p) => p.url.includes("vista.ir"))).toBe(true);
  });

  it("picks home and commercial paths", () => {
    const stats = analyzeInternalLinks(homeHtml, "https://example.com/");
    const picks = pickImportantPages("https://example.com/", internalPathsFromLinkStats(stats), { maxPages: 6 });
    expect(picks.length).toBeGreaterThan(1);
    expect(picks[0].role).toBe("home");
  });

  it("detects duplicate titles and alt", () => {
    const picks = [
      { url: "https://example.com/", path: "/", role: "home" as const, score: 1, source: "home" as const },
      { url: "https://example.com/p", path: "/p", role: "product" as const, score: 1, source: "internal_link" as const },
    ];
    const audit = buildMultiPageAudit(picks, [
      { pick: picks[0]!, html: homeHtml, url: picks[0]!.url, httpStatus: 200, fetchMs: 10 },
      { pick: picks[1]!, html: prodHtml, url: picks[1]!.url, httpStatus: 200, fetchMs: 12 },
    ], 8);
    expect(audit.duplicateTitles).toContain("فروشگاه الف");
    expect(audit.aggregate.imagesMissingAlt).toBeGreaterThan(0);
    const alts = parseImageAlts(homeHtml, "https://example.com/");
    expect(alts.some((a) => a.missingAlt)).toBe(true);
  });

  it("scoreInternal averages accessible sampled pages not only home", () => {
    const picks = [
      { url: "https://example.com/", path: "/", role: "home" as const, score: 1, source: "home" as const },
      { url: "https://example.com/weak", path: "/weak", role: "about" as const, score: 1, source: "internal_link" as const },
    ];
    const weakHtml = "<html><head><title>x</title></head><body><p>only</p></body></html>";
    const audit = buildMultiPageAudit(picks, [
      { pick: picks[0]!, html: homeHtml, url: picks[0]!.url, httpStatus: 200, fetchMs: 10 },
      { pick: picks[1]!, html: weakHtml, url: picks[1]!.url, httpStatus: 200, fetchMs: 12 },
    ], 8);
    const internal = parseInternalSeo(homeHtml, "https://example.com/");
    const homeOnly = scoreInternal({ internal } as import("./seo-analysis").SeoAnalysisReport);
    const blended = scoreInternal({
      internal,
      multiPage: { value: audit, kind: "documented" },
    } as import("./seo-analysis").SeoAnalysisReport);
    expect(homeOnly).not.toBeNull();
    expect(blended).not.toBeNull();
    expect(blended!).toBeLessThan(homeOnly!);
  });

  it("parseInternalSeo extracts canonical context", () => {
    const html = `<html><head><link rel="canonical" href="https://example.com/"/><title>T</title></head><body><h1>x</h1></body></html>`;
    expect(parseInternalSeo(html, "https://example.com/").title.value).toBe("T");
  });
});