import { expect, test, vi } from "vitest";
import { aboutBrand, offerPageBrand, resolveStorefrontNames } from "./storefront";
import { safeFetch } from "../lib/safe-fetch";
vi.mock("../lib/safe-fetch", () => ({ safeFetch: vi.fn() }));

test("extracts Persian identity, never generic headings or product titles", () => {
  expect(aboutBrand("<title>درباره ما | ساب‌گیم</title>", "subgame.ir")).toBe("ساب‌گیم");
  expect(aboutBrand('<script type="application/ld+json">{"@type":"WebSite","name":"انار"}</script>', "a.ir")).toBe("انار");
  expect(aboutBrand("<title>خرید اکانت GTA</title><h1>درباره ما</h1>", "a.ir")).toBeUndefined();
});

test("one homepage suffices, skips known brands and isolates errors", async () => {
  vi.mocked(safeFetch).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    status: 200, location: null, text: '<meta property="og:site_name" content="ساب گیم"><a href="/contact">تماس</a>',
    url: "https://subgame.ir/", contentType: "text/html",
  });
  const rows = [{ domain: "a.ir", name: "الف" }, { domain: "b.ir", name: "b.ir" }, { domain: "subgame.ir", name: "subgame.ir" }];
  await resolveStorefrontNames(rows, new AbortController().signal);
  expect(safeFetch).toHaveBeenCalledTimes(2);
  expect(safeFetch).toHaveBeenCalledWith("https://subgame.ir/", expect.objectContaining({ maxRedirects: 2 }));
  expect(rows.map(r => r.name)).toEqual(["الف", "b.ir", "ساب گیم"]);
});

test("uses a same-site About link after a www redirect and caches only verified names", async () => {
  vi.clearAllMocks();
  const host = "brand-test.ir";
  const page = { status: 200, location: null, contentType: "text/html", url: "https://www.brand-test.ir/" };
  vi.mocked(safeFetch).mockResolvedValueOnce({ ...page,
    text: '<a href="https://other.ir/about">درباره ما</a><a href="/fa/about">درباره ما</a>' })
    .mockResolvedValueOnce({ ...page, url: page.url + "fa/about", text: "<h1>درباره ما | مبلمان ساویس</h1>" });
  for (let i = 0; i < 2; i++) {
    const rows = [{ domain: host, name: host }];
    await resolveStorefrontNames(rows, new AbortController().signal);
    expect(rows[0].name).toBe("مبلمان ساویس");
  }
  expect(safeFetch).toHaveBeenCalledTimes(2);
  expect(safeFetch).toHaveBeenLastCalledWith(page.url + "fa/about", expect.anything());
});

test("rejects foreign metadata and requires corroboration to strip sales taglines", () => {
  expect(aboutBrand('<script type="application/ld+json">{"@type":"Organization","name":"سایت دیگر","url":"https://other.ir"}</script>', "shop.ir")).toBeUndefined();
  expect(aboutBrand('<title>هورکا چیر - میز و صندلی</title><meta property="og:site_name" content="هورکا چیر ، مرجع فروش عمده">', "shop.ir")).toBe("هورکا چیر");
});

test("recognizes a short name beside a verified tagline and a late first-party logo", () => {
  expect(offerPageBrand('<title>مهماندوست - تولیدکننده میز و صندلی، تالار و هتل</title><meta property="og:site_name" content="تولیدکننده میز و صندلی، تالار و هتل">', "store.ir")).toBe("مهماندوست");
  expect(offerPageBrand('<a href="/products?brand=7"><img src="/logo-1.png" alt="برند کالا"></a>', "a.ir")).toBeUndefined();
  const large = "<style>" + " ".repeat(110000) + "</style>";
  expect(offerPageBrand(large + '<a href="/"><img src="/catalog/logo-350.png" alt="خواب شاپ"></a>', "a.ir")).toBe("خواب شاپ");
  expect(offerPageBrand(large + '<a href="/"><img src="https://other.ir/logo-350.png" alt="برند دیگر"></a>', "a.ir")).toBeUndefined();
});
