import { describe, expect, it } from "vitest";
import { extractLinkEvidenceFromMain, parsePublicationDateFromHtml } from "./seo-link-evidence";

describe("parsePublicationDateFromHtml", () => {
  it("reads article:published_time", () => {
    const html = `<html><head><meta property="article:published_time" content="2024-06-15T10:00:00+03:30"></head></html>`;
    expect(parsePublicationDateFromHtml(html)).toEqual({ date: "2024-06-15", source: "article:published_time" });
  });
  it("rejects garbage", () => {
    expect(parsePublicationDateFromHtml("<html></html>").date).toBeNull();
  });
});

describe("extractLinkEvidenceFromMain", () => {
  it("captures target, anchor and title", () => {
    const main = `<p>خرید از <a href="https://shop.ir/p">فروشگاه آنلاین</a></p>`;
    const ev = extractLinkEvidenceFromMain({
      mainHtml: main,
      pageUrl: "https://news.ir/post/1",
      targetDomain: "shop.ir",
      pageTitle: "معرفی فروشگاه",
      pageHeading: "تیتر",
      links: [{ href: "https://shop.ir/p", label: "فروشگاه آنلاین", rel: null }],
    });
    expect(ev.linked).toBe(true);
    expect(ev.targetUrl).toBe("https://shop.ir/p");
    expect(ev.anchorText).toContain("فروشگاه");
    expect(ev.advertorialKind).toBe("none");
  });
  it("marks probable advertorial from path only", () => {
    const ev = extractLinkEvidenceFromMain({
      mainHtml: `<p><a href="https://shop.ir">لینک</a></p>`,
      pageUrl: "https://media.ir/reportage/123",
      targetDomain: "shop.ir",
      pageTitle: "خبر",
      links: [{ href: "https://shop.ir", label: "لینک", rel: "nofollow" }],
    });
    expect(ev.reportage).toBe(false);
    expect(ev.advertorialKind).toBe("probable");
  });
});
it("treats a /pr/ URL as a clue only and requires a real target", () => {
  const page = { mainHtml: "", pageUrl: "https://zoomit.ir/pr/example/", targetDomain: "shop.ir", strictPageSignals: true };
  const links = [{ href:"https://shop.ir/product", label:"محصول", rel:null }];
  expect(extractLinkEvidenceFromMain({ ...page, links: [] }).linked).toBe(false);
  expect(extractLinkEvidenceFromMain({ ...page, links })).toMatchObject({ reportage:false, advertorialKind:"probable" });
  expect(extractLinkEvidenceFromMain({ ...page, links, articleText:"رپورتاژ آگهی" }).reportage).toBe(true);
});
