import { describe, expect, it, vi, beforeEach } from "vitest";
import { scoreInternalPage } from "@triboon/shared";
import { analyzeSeoInsights, attachSeoInsights, clearSeoInsightsCache } from "../scoring/seo-insights";
import { clearSeoPageSession } from "../scoring/seo-page-session";
import * as orchestrator from "./onpage-orchestrator";

vi.mock("../lib/render", () => ({
  renderEnabled: () => false,
  renderHtml: vi.fn(),
}));

const { crawlMock, crawlAboutHtml } = vi.hoisted(() => {
  const crawlAboutHtml = (title: string) =>
    `<html><head><title>${title}</title><meta name="description" content="desc a long enough for meta"></head><body><h1>${title}</h1><p>content</p></body></html>`;
  return {
    crawlAboutHtml,
    crawlMock: vi.fn(async (_startUrl: string, _opts: { maxPages: number }) => ({
      startUrl: "https://a.ir/",
      fetched: 3,
      urls: ["https://a.ir/", "https://a.ir/about", "https://a.ir/fail"],
      pages: [
        { url: "https://a.ir/about", html: crawlAboutHtml("About Crawled"), status: 200, fetchMs: 2 },
      ],
    })),
  };
});

vi.mock("./safe-bounded-crawl", () => ({
  safeBoundedCrawl: crawlMock,
}));

const aboutNetworkFetchCount = vi.hoisted(() => ({ n: 0 }));

vi.mock("../lib/safe-fetch", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../lib/safe-fetch")>();
  const pageHtml = (title: string) =>
    `<html><head><title>${title}</title><meta name="description" content="desc a long enough for meta"></head><body><h1>${title}</h1><p>content</p></body></html>`;
  return {
    ...orig,
    safeFetch: vi.fn(async (url: string) => {
      if (url.includes("robots.txt")) {
        return { status: 404, url, contentType: "text/plain", text: "", location: null };
      }
      if (url.includes("/about")) {
        aboutNetworkFetchCount.n += 1;
        return {
          status: 200,
          url,
          contentType: "text/html",
          text: pageHtml("Would Refetch About"),
          location: null,
        };
      }
      let title = "Home A";
      if (url.includes("b.ir")) title = "Home B";
      if (url.includes("/fail")) {
        return { status: 500, url, contentType: "text/html", text: "", location: null };
      }
      return { status: 200, url, contentType: "text/html", text: pageHtml(title), location: null };
    }),
  };
});

vi.mock("../seo-tools/load-registry", () => ({
  loadSeoToolRegistry: vi.fn(async () => ({
    customized: false,
    executionMode: "on_demand",
    orchestratorMode: "smart",
    onPageMaxPages: 8,
    analysisSiteCap: 20,
    categories: { on_page: true, off_page: true, technical: true },
    tools: {},
    ahrefsDrVersion: "dr3",
  })),
}));

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => {
    if (key === "seo.insightsTop") return 20;
    if (key === "seo.insightsBudgetSec") return 120;
    if (key === "seo.pageSpeedReady") return false;
    return false;
  }),
  readSecret: vi.fn(async () => null),
}));

const defaultReadSetting = async (_db: unknown, key: string) => {
  if (key === "seo.insightsTop") return 20;
  if (key === "seo.insightsBudgetSec") return 120;
  if (key === "seo.pageSpeedReady") return false;
  return false;
};

describe("on-page orchestrator via attachSeoInsights", () => {
  beforeEach(async () => {
    clearSeoInsightsCache();
    clearSeoPageSession();
    aboutNetworkFetchCount.n = 0;
    vi.clearAllMocks();
    const { readSetting } = await import("../routes/settings");
    vi.mocked(readSetting).mockImplementation(defaultReadSetting as never);
    crawlMock.mockClear();
  });

  it("invokes runOnPageOrchestrator for manual on-page analysis", async () => {
    const spy = vi.spyOn(orchestrator, "runOnPageOrchestrator");
    const deps = { db: {} } as never;
    await analyzeSeoInsights(
      deps,
      { domain: "a.ir", name: "A" },
      undefined,
      {},
      { manualParts: { onPage: true, technical: false } },
    );
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("fetches crawled URLs into multi-page audit and score when multiPageOnPage is off", async () => {
    const { readSetting } = await import("../routes/settings");
    vi.mocked(readSetting).mockImplementation(async (_db, key: string) => {
      if (key === "seo.multiPageOnPage") return false;
      return defaultReadSetting(_db, key);
    });
    const deps = { db: {} } as never;
    const report = await analyzeSeoInsights(
      deps,
      { domain: "a.ir", name: "A" },
      undefined,
      {},
      { manualParts: { onPage: true, technical: false } },
    );
    expect(crawlMock).toHaveBeenCalled();
    expect(report.multiPage?.value?.pages.length).toBeGreaterThanOrEqual(2);
    const about = report.multiPage?.value?.pages.find((p) => p.url.includes("/about"));
    expect(about?.internal.title.value).toBe("About Crawled");
    expect(report.onPageScoreDetail?.score).not.toBeNull();
    const failed = report.multiPage?.value?.pages.find((p) => p.url.includes("/fail"));
    expect(failed?.inaccessible || (failed?.httpStatus != null && failed.httpStatus >= 400)).toBeTruthy();
    expect(report.multiPage?.value?.pages.some((p) => p.url.includes("/") && !p.inaccessible)).toBe(true);
    expect(aboutNetworkFetchCount.n).toBe(0);
  });

  it("reuses crawl HTML in audit without safeFetch on crawled subpages", async () => {
    const { readSetting } = await import("../routes/settings");
    vi.mocked(readSetting).mockImplementation(async (_db, key: string) => {
      if (key === "seo.multiPageOnPage") return false;
      return defaultReadSetting(_db, key);
    });
    crawlMock.mockImplementationOnce(async () => ({
      startUrl: "https://a.ir/",
      fetched: 2,
      urls: ["https://a.ir/", "https://a.ir/about"],
      pages: [{ url: "https://a.ir/about", html: crawlAboutHtml("CrawlSeed Only"), status: 200, fetchMs: 1 }],
    }));
    const deps = { db: {} } as never;
    const report = await analyzeSeoInsights(
      deps,
      { domain: "a.ir", name: "A" },
      undefined,
      {},
      { manualParts: { onPage: true, technical: false } },
    );
    const about = report.multiPage?.value?.pages.find((p) => p.url.includes("/about"));
    expect(about?.internal.title.value).toBe("CrawlSeed Only");
    expect(aboutNetworkFetchCount.n).toBe(0);
  });

  it("lowers on-page score when crawled subpage lacks title meta and h1", async () => {
    const { readSetting } = await import("../routes/settings");
    vi.mocked(readSetting).mockImplementation(async (_db, key: string) => {
      if (key === "seo.multiPageOnPage") return false;
      return defaultReadSetting(_db, key);
    });
    crawlMock.mockImplementationOnce(async () => ({
      startUrl: "https://a.ir/",
      fetched: 2,
      urls: ["https://a.ir/", "https://a.ir/about"],
      pages: [
        {
          url: "https://a.ir/about",
          html: "<html><head><title>کوتاه</title></head><body><p>بدون h1 و متا</p></body></html>",
          status: 200,
          fetchMs: 1,
        },
      ],
    }));
    const deps = { db: {} } as never;
    const report = await analyzeSeoInsights(
      deps,
      { domain: "a.ir", name: "A" },
      undefined,
      {},
      { manualParts: { onPage: true, technical: false } },
    );
    expect(report.multiPage?.value?.pages.length).toBeGreaterThanOrEqual(2);
    const homeScore = scoreInternalPage(report.internal);
    expect(report.onPageScoreDetail?.score).not.toBeNull();
    expect(report.onPageScoreDetail!.score!).toBeLessThan(homeScore!);
    expect(
      report.multiPage?.value?.pages.find((p) => p.url.includes("/about"))?.contentSignals.missingMetaDescription,
    ).toBe(true);
  });

  it("skips crawl and multi-page score blend without manual on-page request", async () => {
    const deps = { db: {} } as never;
    await analyzeSeoInsights(
      deps,
      { domain: "a.ir", name: "A" },
      undefined,
      {},
      { manualParts: { onPage: false, technical: true } },
    );
    expect(crawlMock).not.toHaveBeenCalled();
  });

  it("runs bounded crawl on manual on-page when seo.multiPageOnPage is off", async () => {
    const { readSetting } = await import("../routes/settings");
    vi.mocked(readSetting).mockImplementation(async (_db, key: string) => {
      if (key === "seo.multiPageOnPage") return false;
      return defaultReadSetting(_db, key);
    });
    const deps = { db: {} } as never;
    const report = await analyzeSeoInsights(
      deps,
      { domain: "a.ir", name: "A" },
      undefined,
      {},
      { manualParts: { onPage: true, technical: false } },
    );
    expect(crawlMock).toHaveBeenCalled();
    expect(report.onPageProviders?.crawlee_crawl?.state).not.toBe("skipped");
    expect(["completed", "partial"]).toContain(report.onPageProviders?.crawlee_crawl?.state);
    expect(report.onPageProviders?.cheerio_parse?.state).toBe("completed");
    expect(report.onPageProviders?.triboon_onpage?.state).toBe("completed");
  });

  it("analyzes multiple domains in parallel with on-page providers", async () => {
    const deps = { db: {} } as never;
    const items = [
      { domain: "a.ir", name: "A", set: vi.fn(), fail: vi.fn() },
      { domain: "b.ir", name: "B", set: vi.fn(), fail: vi.fn() },
    ];
    const r = await attachSeoInsights(
      deps,
      items,
      undefined,
      undefined,
      {},
      { manualParts: { onPage: true, technical: true }, analysisExecution: undefined },
    );
    expect(r.ok).toBe(2);
    expect(items[0].set).toHaveBeenCalled();
    const rep = items[0].set.mock.calls[0][0];
    expect(rep.onPageProviders?.safe_fetch?.state).toBe("completed");
    expect(rep.onPageProviders?.cheerio_parse?.state).toBe("completed");
    expect(rep.onPageScoreDetail?.score).not.toBeNull();
  });
});