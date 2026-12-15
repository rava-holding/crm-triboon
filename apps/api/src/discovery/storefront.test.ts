import { expect, test, vi } from "vitest";
import { aboutBrand, resolveStorefrontNames } from "./storefront";
import { safeFetch } from "../lib/safe-fetch";
vi.mock("../lib/safe-fetch", () => ({ safeFetch: vi.fn() }));

test("extracts Persian identity, never generic headings or product titles", () => {
  expect(aboutBrand("<title>درباره ما | ساب‌گیم</title>", "subgame.ir")).toBe("ساب‌گیم");
  expect(aboutBrand('<script type="application/ld+json">{"@type":"WebSite","name":"انار"}</script>', "a.ir")).toBe("انار");
  expect(aboutBrand("<title>خرید اکانت GTA</title><h1>درباره ما</h1>", "a.ir")).toBeUndefined();
});

test("one about page only, skips known brands and isolates errors", async () => {
  vi.mocked(safeFetch).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    status: 200, location: null, text: '<meta property="og:site_name" content="ساب گیم"><a href="/contact">تماس</a>',
    url: "https://subgame.ir/about-us/", contentType: "text/html",
  });
  const rows = [{ domain: "a.ir", name: "الف" }, { domain: "b.ir", name: "b.ir" }, { domain: "subgame.ir", name: "subgame.ir" }];
  await resolveStorefrontNames(rows, new AbortController().signal);
  expect(safeFetch).toHaveBeenCalledTimes(2);
  expect(safeFetch).toHaveBeenCalledWith("https://subgame.ir/about-us/", expect.objectContaining({ maxRedirects: 0 }));
  expect(rows.map(r => r.name)).toEqual(["الف", "b.ir", "ساب گیم"]);
});
