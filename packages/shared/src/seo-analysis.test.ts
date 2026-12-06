import { describe, expect, it } from "vitest";
import { analyzeInternalLinks, detectTechnologies, extractCommercialKeywords, parseCanonical, parseInternalSeo, parseRobotsTxt, parseSchemaTypes } from "./seo-analysis";

const page = (body: string, head = "") => `<html><head>${head}</head><body>${body}</body></html>`;

describe("seo-analysis parsers", () => {
  it("reads title, meta and headings", () => {
    const html = page("<h1>فروشگاه الف</h1><h2>محصولات</h2><p>متن</p>", '<title>فروشگاه الف | خرید</title><meta name="description" content="توضیح کوتاه">');
    const r = parseInternalSeo(html, "https://shop.ir/");
    expect(r.title.value).toContain("فروشگاه الف");
    expect(r.metaDescription.value).toBe("توضیح کوتاه");
    expect(r.headings.value?.h1).toEqual(["فروشگاه الف"]);
    expect(r.headings.value?.multipleH1).toBe(false);
  });

  it("classifies internal product and service paths", () => {
    const html = page('<a href="/products/a">a</a><a href="/services/x">s</a><a href="https://other.ir/x">out</a>');
    const links = analyzeInternalLinks(html, "https://shop.ir/");
    expect(links.internal).toBe(2);
    expect(links.external).toBe(1);
    expect(links.productPaths).toContain("/products/a");
    expect(links.servicePaths).toContain("/services/x");
  });

  it("extracts commercial keywords without AI", () => {
    const k = extractCommercialKeywords({
      name: "روغن موتور پارس",
      domain: "pars-oil.ir",
      title: "روغن موتور و گریس صنعتی",
      h1: ["روغن موتور"],
      siteText: "تولید روغن موتور و گریس",
    });
    expect(k.length).toBeGreaterThan(0);
    expect(k.length).toBeLessThanOrEqual(5);
    expect(k.some((w) => /روغن|موتور|پارس|گریس/i.test(w))).toBe(true);
  });

  it("parses robots and schema", () => {
    expect(parseRobotsTxt("User-agent: *\nDisallow: /\nSitemap: https://x.ir/sitemap.xml").disallowRoot).toBe(true);
    expect(parseRobotsTxt("User-agent: *\nAllow: /\nSitemap: https://x.ir/sitemap.xml").sitemapUrls[0]).toContain("sitemap");
    const html = page("", '<script type="application/ld+json">{"@type":"Product"}</script>');
    expect(parseSchemaTypes(html)).toContain("Product");
    expect(parseCanonical(page("", '<link rel="canonical" href="https://shop.ir/x">'))).toBe("https://shop.ir/x");
  });

  it("detects common analytics snippets", () => {
    const html = page("", '<script src="https://www.googletagmanager.com/gtm.js"></script>');
    expect(detectTechnologies(html).some((t) => t.name.includes("Tag Manager"))).toBe(true);
  });
});