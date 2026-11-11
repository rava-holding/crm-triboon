import { describe, expect, it } from "vitest";
import { analyzeLinkingPage } from "./scoring/seo";
import { mainContentHtml } from "./lib/safe-fetch";

const page = (body: string, title = "یک صفحه") => `<html><head><title>${title}</title></head><body>${body}</body></html>`;
const D = "shop.ir";

describe("analyzeLinkingPage", () => {
  it("counts an in-article followed link", () => {
    const r = analyzeLinkingPage(page(`<article><p>خرید از <a href="https://shop.ir/x">فروشگاه</a></p></article>`), "https://news.ir/a", D, "");
    expect(r).toMatchObject({ linked: true, rel: "followed", reportage: false });
  });
  it("ignores links that live only in nav, footer or aside", () => {
    const html = page(`<nav><a href="https://shop.ir">منو</a></nav><footer><a href="https://shop.ir">فوتر</a></footer><aside><a href="https://shop.ir">کنار</a></aside><article><p>متن</p></article>`);
    expect(analyzeLinkingPage(html, "https://news.ir/a", D, "").linked).toBe(false);
  });
  it("rel=sponsored is reportage; nofollow is a link but not followed", () => {
    expect(analyzeLinkingPage(page(`<p><a rel="sponsored nofollow" href="https://shop.ir">x</a></p>`), "https://news.ir/a", D, "")).toMatchObject({ linked: true, rel: "sponsored", reportage: true });
    expect(analyzeLinkingPage(page(`<p><a rel="nofollow" href="https://shop.ir">x</a></p>`), "https://news.ir/a", D, "")).toMatchObject({ linked: true, rel: "nofollow", reportage: false });
  });
  it("a followed link wins over a nofollow one on the same page", () => {
    const html = page(`<p><a rel="nofollow" href="https://shop.ir/a">a</a> <a href="https://shop.ir/b">b</a></p>`);
    expect(analyzeLinkingPage(html, "https://news.ir/a", D, "").rel).toBe("followed");
  });
  it("detects reportage from title or heading, not from a sponsored label in the menu", () => {
    expect(analyzeLinkingPage(page(`<p><a href="https://shop.ir">x</a></p>`, "رپورتاژ آگهی فروشگاه"), "https://news.ir/a", D, "").reportage).toBe(true);
    expect(analyzeLinkingPage(page(`<nav>اسپانسر</nav><p>نتایج حمایت شده و sponsored در بنر</p><p><a href="https://shop.ir">x</a></p>`), "https://compare.ir/a", D, "").reportage).toBe(false);
  });
  it("mainContentHtml drops script blocks and unterminated tags safely", () => {
    expect(mainContentHtml("<p>a</p><script>var x='<a href=https://shop.ir>';</script><p>b</p>")).toBe("<p>a</p><p>b</p>");
    expect(mainContentHtml("<p>a</p><nav><a href='x'>never closed")).toBe("<p>a</p>");
  });
});
