import { describe, expect, it, vi, beforeEach } from "vitest";
import { analyzeSeoInsights, attachSeoInsights, clearSeoInsightsCache } from "../scoring/seo-insights";
import * as orchestrator from "./onpage-orchestrator";

vi.mock("../lib/render", () => ({
  renderEnabled: () => false,
  renderHtml: vi.fn(),
}));

vi.mock("../lib/safe-fetch", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../lib/safe-fetch")>();
  const home = `<html><head><title>Batch A</title><meta name="description" content="desc a long enough"></head><body><h1>A</h1></body></html>`;
  return {
    ...orig,
    safeFetch: vi.fn(async (url: string) => {
      if (url.includes("robots.txt")) {
        return { status: 404, url, contentType: "text/plain", text: "", location: null };
      }
      return { status: 200, url, contentType: "text/html", text: home.replace("Batch A", url.includes("b.ir") ? "Batch B" : "Batch A"), location: null };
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

describe("on-page orchestrator via attachSeoInsights", () => {
  beforeEach(() => {
    clearSeoInsightsCache();
    vi.clearAllMocks();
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