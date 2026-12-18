import { describe, expect, it } from "vitest";
import { analyzeLinkingPage, prioritizePublisherPages } from "./scoring/seo";
import { mainContentHtml } from "./lib/safe-fetch";

const page = (body: string, title = "یک صفحه") => `<html><head><title>${title}</title></head><body>${body}</body></html>`;
const D = "shop.ir";

describe("analyzeLinkingPage", () => {
  it("counts an in-article followed link", () => {
    const r = analyzeLinkingPage(page(`<article><p>خرید از <a href="https://shop.ir/x">فروشگاه</a></p></article>`), "https://news.ir/a", D, "");
    expect(r).toMatchObject({
      linked: true, rel: "followed", reportage: false, backlink: true,
      targetUrl: "https://shop.ir/x", anchorText: "فروشگاه",
    });
  });
  it("extracts publication date from meta", () => {
    const html = `<html><head><meta property="article:published_time" content="2023-01-02T12:00:00Z"></head><body><p><a href="https://shop.ir">x</a></p></body></html>`;
    expect(analyzeLinkingPage(html, "https://news.ir/a", D, "").publicationDate).toBe("2023-01-02");
  });
  it("ignores links that live only in nav, footer or aside", () => {
    const html = page(`<nav><a href="https://shop.ir">منو</a></nav><footer><a href="https://shop.ir">فوتر</a></footer><aside><a href="https://shop.ir">کنار</a></aside><article><p>متن</p></article>`);
    expect(analyzeLinkingPage(html, "https://news.ir/a", D, "").linked).toBe(false);
  });
  it("sponsored links require corroboration for confirmed reportage; nofollow is not followed", () => {
    const sponsored = page(`<p><a rel="sponsored nofollow" href="https://shop.ir">x</a></p>`);
    expect(analyzeLinkingPage(sponsored, "https://news.ir/a", D, "")).toMatchObject({
      linked: true, rel: "sponsored", reportage: false, backlink: true, advertorialKind: "probable",
    });
    expect(analyzeLinkingPage(sponsored, "https://news.ir/reportage/a", D, "")).toMatchObject({
      linked: true, rel: "sponsored", reportage: true, backlink: false, advertorialKind: "confirmed",
    });
    expect(analyzeLinkingPage(page(`<p><a rel="nofollow" href="https://shop.ir">x</a></p>`), "https://news.ir/a", D, "")).toMatchObject({ linked: true, rel: "nofollow", reportage: false, backlink: true });
  });
  it("a followed link wins over a nofollow one on the same page", () => {
    const html = page(`<p><a rel="nofollow" href="https://shop.ir/a">a</a> <a href="https://shop.ir/b">b</a></p>`);
    expect(analyzeLinkingPage(html, "https://news.ir/a", D, "").rel).toBe("followed");
  });
  it("detects reportage from title or heading, not from a sponsored label in the menu", () => {
    expect(analyzeLinkingPage(page(`<p><a href="https://shop.ir">x</a></p>`, "رپورتاژ آگهی فروشگاه"), "https://news.ir/a", D, "").reportage).toBe(true);
    expect(analyzeLinkingPage(page(`<nav>اسپانسر</nav><p>نتایج حمایت شده و sponsored در بنر</p><p><a href="https://shop.ir">x</a></p>`), "https://compare.ir/a", D, "").reportage).toBe(false);
  });
  it("strict mode ignores Serper title for reportage (فاز ۵)", () => {
    const body = page(`<p><a href="https://shop.ir">خرید</a></p>`, "مقایسهٔ قیمت");
    expect(analyzeLinkingPage(body, "https://compare.ir/a", D, { serpTitle: "رپورتاژ آگهی فروشگاه", strictPageSignals: true }).reportage).toBe(false);
    expect(analyzeLinkingPage(body, "https://news.ir/a", D, { serpTitle: "مقایسه", strictPageSignals: true }).reportage).toBe(false);
    expect(analyzeLinkingPage(page(`<p><a href="https://shop.ir">x</a></p>`, "رپورتاژ آگهی فروشگاه"), "https://news.ir/a", D, { strictPageSignals: true }).reportage).toBe(true);
  });
  it("mainContentHtml drops script blocks and unterminated tags safely", () => {
    expect(mainContentHtml("<p>a</p><script>var x='<a href=https://shop.ir>';</script><p>b</p>")).toBe("<p>a</p><p>b</p>");
    expect(mainContentHtml("<p>a</p><nav><a href='x'>never closed")).toBe("<p>a</p>");
  });
});

describe("discovery backlink verification", () => {
  const valid = '<a href="https://shop.ir/p">خرید</a>';
  const check = (body: string, url = "https://media.ir/news/ad") =>
    analyzeLinkingPage(page(body), url, D, "رپورتاژ آگهی");
  it("only accepts external editorial publishers and real http links", () => {
    for (const url of ["https://blog.shop.ir/a", "https://go.torob.com/intro"]) expect(check(valid, url).linked).toBe(false);
    for (const body of ['<a data-href="https://shop.ir">fake</a>', '<a href="ftp://shop.ir">x</a>',
      '<a href="https://shop.ir.evil.ir">x</a>', '<a href="https://ir">x</a>', '<!--' + valid + '-->',
      '<div hidden>' + valid + '</div>', '<main><article>متن</article>' + valid + '</main>']) expect(check(body).linked).toBe(false);
  });
  it("separates search titles and articles about buying ads from actual disclosures", () => {
    expect(check(valid)).toMatchObject({ linked: true, reportage: false, advertorialKind: "probable" });
    expect(check("<p>آموزش خرید رپورتاژ آگهی</p>" + valid).reportage).toBe(false);
    expect(check("<p>ریپورتاژ آگهی</p>" + valid).reportage).toBe(true);
  });
  it("reads JSON-LD and actual href, rel and label from the DOM", () => {
    const body = '<script type="application/ld+json">{"datePublished":"2025-03-16"}</script><article><a href=//www.shop.ir/page?a=1&amp;b=2 rel=sponsored><b>معرفی</b></a></article>';
    expect(check(body, "https://media.ir/advertorial/ad")).toMatchObject({ linked: true, rel: "sponsored", reportage: true,
      publicationDate: "2025-03-16", targetUrl: "https://www.shop.ir/page?a=1&b=2", anchorText: "معرفی" });
  });
});

it("reads likely editorial references before directories and still requires an actual link", () => {
  const directory = {link:"https://jobvision.ir/company/shop",title:"shop.ir"};
  const news = {link:"https://news.ir/pr/story",title:"رپورتاژ",snippet:"shop.ir"};
  expect(prioritizePublisherPages([[directory],[news]], D)[0]?.hit).toBe(news);
  expect(analyzeLinkingPage(page("رپورتاژ بدون پیوند"),news.link,D,news.title).linked).toBe(false);
});

it("recognizes an explicit publisher disclosure after a long article", () => {
  const body = '<article><a href="https://shop.ir">فروشگاه</a>' + "متن ".repeat(1200);
  const check = (end:string) => analyzeLinkingPage(page(body + end + "</article>"),"https://news.ir/item", D, {strictPageSignals:true});
  expect(check("این مطلب یک رپورتاژ آگهی است")).toMatchObject({linked:true,reportage:true});
  expect(check("راهنمای خرید رپورتاژ آگهی")).toMatchObject({linked:true,reportage:false});
});
