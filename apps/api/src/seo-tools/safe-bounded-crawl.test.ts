import { describe, expect, it, vi } from "vitest";

describe("safeBoundedCrawl", () => {
  it("rejects internal start URL", async () => {
    const { safeBoundedCrawl } = await import("./safe-bounded-crawl");
    const r = await safeBoundedCrawl("http://127.0.0.1/", { maxPages: 2 });
    expect(r.fetched).toBe(0);
    expect(r.error).toBeTruthy();
  });

  it("uses safeFetch for each page", async () => {
    vi.resetModules();
    vi.doMock("../lib/safe-fetch", () => ({
      parsePublicUrl: (raw: string) => new URL(raw),
      safeFetch: vi.fn(async (url: string) =>
        url.endsWith("/about")
          ? { text: "<html><a href='/'>home</a></html>", url, status: 200 }
          : { text: "<html><a href='/about'>about</a></html>", url, status: 200 },
      ),
      UnsafeUrlError: class UnsafeUrlError extends Error {},
    }));
    const { safeBoundedCrawl } = await import("./safe-bounded-crawl");
    const r = await safeBoundedCrawl("https://example.com/", { maxPages: 3 });
    expect(r.fetched).toBeGreaterThanOrEqual(1);
    vi.doUnmock("../lib/safe-fetch");
  });
});