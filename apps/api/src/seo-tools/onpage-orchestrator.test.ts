import { describe, expect, it, vi, beforeEach } from "vitest";
import { DEFAULT_SEO_TOOL_REGISTRY, parseInternalSeo } from "@triboon/shared";
import { runOnPageOrchestrator } from "./onpage-orchestrator";

vi.mock("../lib/render", () => ({
  renderEnabled: () => true,
  renderHtml: vi.fn(),
}));

vi.mock("./safe-bounded-crawl", () => ({
  safeBoundedCrawl: vi.fn(async () => ({
    startUrl: "https://a.ir/",
    fetched: 1,
    urls: ["https://a.ir/"],
    pages: [{ url: "https://a.ir/", html: "<html><body></body></html>", status: 200, fetchMs: 1 }],
  })),
}));

vi.mock("../lib/safe-fetch", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../lib/safe-fetch")>();
  return {
    ...orig,
    safeFetch: vi.fn(async (url: string) => ({
      status: 200,
      url,
      contentType: "text/html",
      text: "<html><body>ok</body></html>",
      location: null,
    })),
  };
});

const richHtml = `<!doctype html><html><head><title>Shop</title><meta name="description" content="desc"></head><body><h1>Hi</h1><a href="/p">p</a></body></html>`;
const shellHtml = `<html><head><title></title></head><body><div id="root"></div><script>app</script></body></html>`;

describe("runOnPageOrchestrator", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const { renderHtml } = await import("../lib/render");
    vi.mocked(renderHtml).mockResolvedValue(null);
  });

  it("runs full stack on user request and records providers", async () => {
    const r = await runOnPageOrchestrator({
      domain: "a.ir",
      home: { url: "https://a.ir/", html: richHtml, status: 200, fetchMs: 10, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 3,
      multiPageEnabled: true,
      userRequestedOnPage: true,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
    });
    expect(r.onPageProviders.safe_fetch?.state).toBe("completed");
    expect(r.onPageProviders.cheerio_parse?.state).toBe("completed");
    expect(r.onPageProviders.triboon_onpage?.state).toBe("completed");
    expect(r.internal.title.value).toContain("Shop");
    expect(r.onPageScoreDetail.score).not.toBeNull();
  });

  it("uses Playwright for thin shell HTML", async () => {
    const { renderHtml } = await import("../lib/render");
    vi.mocked(renderHtml).mockResolvedValue({
      url: "https://spa.ir/",
      html: `<html><head><title>Rendered SPA Title Long Enough</title></head><body><h1>App</h1><p>${"word ".repeat(80)}</p></body></html>`,
    });
    const r = await runOnPageOrchestrator({
      domain: "spa.ir",
      home: { url: "https://spa.ir/", html: shellHtml, status: 200, fetchMs: 5, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 1,
      multiPageEnabled: false,
      userRequestedOnPage: true,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
    });
    expect(renderHtml).toHaveBeenCalled();
    expect(r.onPageProviders.playwright_render?.state).toBe("completed");
    expect(r.internal.headings.value?.missingH1).toBe(false);
  });

  it("keeps triboon result when cheerio would throw", async () => {
    const { renderHtml } = await import("../lib/render");
    vi.mocked(renderHtml).mockResolvedValue(null);
    const spy = vi.spyOn(await import("./onpage-cheerio-internal"), "parseInternalSeoWithCheerio").mockImplementation(() => {
      throw new Error("cheerio boom");
    });
    const r = await runOnPageOrchestrator({
      domain: "a.ir",
      home: { url: "https://a.ir/", html: richHtml, status: 200, fetchMs: 1, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 1,
      multiPageEnabled: false,
      userRequestedOnPage: true,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
    });
    expect(r.onPageProviders.cheerio_parse?.state).toBe("failed");
    expect(r.internal).toEqual(parseInternalSeo(richHtml, "https://a.ir/"));
    spy.mockRestore();
  });

  it("marks safe_fetch failed without aborting triboon and cheerio", async () => {
    const r = await runOnPageOrchestrator({
      domain: "down.ir",
      home: { url: "https://down.ir/", html: "", status: 403, fetchMs: 5, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 1,
      multiPageEnabled: false,
      userRequestedOnPage: true,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
    });
    expect(r.onPageProviders.safe_fetch?.state).toBe("failed");
    expect(r.onPageProviders.triboon_onpage?.state).toBe("completed");
    expect(r.onPageProviders.cheerio_parse?.state).toBe("completed");
  });

  it("does not crawl or audit pages without explicit user on-page request", async () => {
    const { safeBoundedCrawl } = await import("./safe-bounded-crawl");
    vi.mocked(safeBoundedCrawl).mockClear();
    const r = await runOnPageOrchestrator({
      domain: "a.ir",
      home: { url: "https://a.ir/", html: richHtml, status: 200, fetchMs: 1, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 8,
      multiPageEnabled: false,
      userRequestedOnPage: false,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
    });
    expect(safeBoundedCrawl).not.toHaveBeenCalled();
    expect(r.onPageProviders.crawlee_crawl?.state).toBe("skipped");
    expect(r.multiPage.value).toBeNull();
  });

  it("runs crawler on explicit user on-page even when multiPageEnabled is false", async () => {
    const { safeBoundedCrawl } = await import("./safe-bounded-crawl");
    vi.mocked(safeBoundedCrawl).mockResolvedValueOnce({
      startUrl: "https://a.ir/",
      fetched: 2,
      urls: ["https://a.ir/", "https://a.ir/p"],
      pages: [
        { url: "https://a.ir/", html: richHtml, status: 200, fetchMs: 1 },
        { url: "https://a.ir/p", html: richHtml, status: 200, fetchMs: 2 },
      ],
    });
    const r = await runOnPageOrchestrator({
      domain: "a.ir",
      home: { url: "https://a.ir/", html: richHtml, status: 200, fetchMs: 1, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 8,
      multiPageEnabled: false,
      userRequestedOnPage: true,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
    });
    expect(safeBoundedCrawl).toHaveBeenCalled();
    expect(r.onPageProviders.crawlee_crawl?.state).not.toBe("skipped");
    expect(r.multiPage.value?.limits.sampled).toBeGreaterThanOrEqual(1);
  });

  it("isolates crawlee_crawl failure from triboon_onpage", async () => {
    const { safeBoundedCrawl } = await import("./safe-bounded-crawl");
    vi.mocked(safeBoundedCrawl).mockRejectedValueOnce(new Error("crawl down"));
    const r = await runOnPageOrchestrator({
      domain: "a.ir",
      home: { url: "https://a.ir/", html: richHtml, status: 200, fetchMs: 1, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 4,
      multiPageEnabled: true,
      userRequestedOnPage: true,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
    });
    expect(r.onPageProviders.crawlee_crawl?.state).toBe("failed");
    expect(r.onPageProviders.triboon_onpage?.state).toBe("completed");
    expect(r.internal.title.value).toContain("Shop");
  });

  it("isolates playwright_render timeout from cheerio success", async () => {
    const { renderHtml } = await import("../lib/render");
    vi.mocked(renderHtml).mockRejectedValue(new Error("timeout exceeded"));
    const r = await runOnPageOrchestrator({
      domain: "spa.ir",
      home: { url: "https://spa.ir/", html: shellHtml, status: 200, fetchMs: 1, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 1,
      multiPageEnabled: false,
      userRequestedOnPage: true,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
    });
    expect(r.onPageProviders.playwright_render?.state).toBe("failed");
    expect(r.onPageProviders.cheerio_parse?.state).toBe("completed");
    expect(r.onPageProviders.triboon_onpage?.state).toBe("completed");
  });

  it("merges previous provider success on partial retry", async () => {
    const first = await runOnPageOrchestrator({
      domain: "a.ir",
      home: { url: "https://a.ir/", html: richHtml, status: 200, fetchMs: 1, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 1,
      multiPageEnabled: false,
      userRequestedOnPage: true,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
    });
    const { renderHtml } = await import("../lib/render");
    vi.mocked(renderHtml).mockRejectedValue(new Error("timeout"));
    const second = await runOnPageOrchestrator({
      domain: "spa.ir",
      home: { url: "https://spa.ir/", html: shellHtml, status: 200, fetchMs: 1, fromCache: false },
      robotsSitemapUrls: [],
      needTerms: [],
      maxPages: 1,
      multiPageEnabled: false,
      userRequestedOnPage: true,
      registry: DEFAULT_SEO_TOOL_REGISTRY,
      previousProviders: first.onPageProviders,
    });
    expect(first.onPageProviders.cheerio_parse?.state).toBe("completed");
    expect(second.onPageProviders.cheerio_parse?.state).toBe("completed");
    expect(second.onPageProviders.playwright_render?.state).toBe("failed");
  });
});