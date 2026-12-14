import { beforeEach, describe, expect, it, vi } from "vitest";
import { safeFetch, type SafeResponse } from "./safe-fetch";
import { fetchSiteFavicon } from "./site-favicon";

vi.mock("./safe-fetch", async (orig) => ({ ...await orig<typeof import("./safe-fetch")>(), safeFetch: vi.fn() }));
const fetch = vi.mocked(safeFetch);
const page = (text: string, url = "https://www.shop.ir/home/"): SafeResponse =>
  ({ url, text, status: 200, contentType: "text/html", location: null });
const icon = (body: Buffer) => ({ ...page(""), body, contentType: "application/octet-stream" });
const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

describe("site favicon", () => {
  beforeEach(() => fetch.mockReset().mockResolvedValue({ ...page(""), status: 404 }));

  it("uses a single request for standard icons and caches by canonical domain", async () => {
    fetch.mockResolvedValueOnce(icon(png));
    const hit = await fetchSiteFavicon("https://www.example.ir/path");
    expect(hit?.contentType).toBe("image/png");
    expect(await fetchSiteFavicon("example.ir")).toBe(hit);
    expect(fetch).toHaveBeenCalledExactlyOnceWith("https://example.ir/favicon.ico", expect.objectContaining({ asBuffer: true }));
  });

  it("ignores HTML masquerading as an icon and resolves relative links after redirects", async () => {
    fetch.mockResolvedValueOnce({ ...icon(Buffer.from("<html>not an icon</html>")), contentType: "image/png" })
      .mockResolvedValueOnce(page('<base href="assets/"><link rel="apple-touch-icon" href="/touch.png"><link rel="shortcut ICON" href="brand.png?v=2">'))
      .mockResolvedValueOnce(icon(png));
    expect((await fetchSiteFavicon("shop.ir"))?.body).toEqual(png);
    expect(fetch.mock.calls[2][0]).toBe("https://www.shop.ir/home/assets/brand.png?v=2");
  });

  it("skips invalid links, supports CDN paths and limits response size", async () => {
    fetch.mockResolvedValueOnce(icon(Buffer.alloc(65000)))
      .mockResolvedValueOnce(page('<link rel="icon" href="http://127.0.0.1/"><link rel="icon" href="data:text/html,hi"><link rel="icon" href="//cdn.example.ir/a.svg">'))
      .mockResolvedValueOnce(icon(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')));
    expect((await fetchSiteFavicon("brand.ir"))?.contentType).toBe("image/svg+xml");
    expect(fetch.mock.calls[2][0]).toBe("https://cdn.example.ir/a.svg");
  });

  it("supports www-only hosts and falls back when a declared icon is unavailable", async () => {
    fetch.mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce(page('<link rel="icon" href="/missing">', "https://www.only.ir/"))
      .mockRejectedValueOnce(new Error()).mockResolvedValueOnce(icon(png));
    expect((await fetchSiteFavicon("only.ir"))?.contentType).toBe("image/png");
    expect(fetch.mock.calls[4][0]).toBe("https://www.only.ir/favicon.ico");
  });

  it("bounds failed lookups, caches misses and never caches caller cancellation", async () => {
    expect(await fetchSiteFavicon("empty.ir", AbortSignal.abort())).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(await fetchSiteFavicon("empty.ir")).toBeNull();
    const attempts = fetch.mock.calls.length;
    expect(attempts).toBeGreaterThan(0);
    expect(attempts).toBeLessThanOrEqual(7);
    expect(await fetchSiteFavicon("empty.ir")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(attempts);
  });
});
