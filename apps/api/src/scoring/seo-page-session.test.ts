import { describe, expect, it, vi, beforeEach } from "vitest";
import { clearSeoPageSession, countSessionFetches, fetchSeoSessionPage, seedSeoSessionPage } from "./seo-page-session";
import * as site from "./site";

describe("seo-page-session", () => {
  beforeEach(() => {
    clearSeoPageSession();
  });

  it("dedupes parallel fetch", async () => {
    clearSeoPageSession();
    let calls = 0;
    vi.spyOn(site, "fetchHtml").mockImplementation(async () => {
      calls++;
      return { url: "https://d.ir/p", html: "<html></html>" };
    });
    const [a, b] = await Promise.all([
      fetchSeoSessionPage("d.ir", "https://d.ir/p"),
      fetchSeoSessionPage("d.ir", "https://d.ir/p"),
    ]);
    expect(a?.html).toBe("<html></html>");
    expect(b?.html).toBe("<html></html>");
    expect(calls).toBe(1);
    expect(countSessionFetches("d.ir")).toBe(1);
    vi.restoreAllMocks();
  });

  it("returns seeded crawl page without network fetch", async () => {
    vi.spyOn(site, "fetchHtml").mockResolvedValue({ url: "https://a.ir/refetched", html: "<html>refetched</html>" });
    seedSeoSessionPage("a.ir", {
      url: "https://a.ir/about",
      html: "<html><head><title>Seeded</title></head><body></body></html>",
      httpStatus: 200,
      fetchMs: 3,
      source: "crawl",
    });
    const page = await fetchSeoSessionPage("a.ir", "https://a.ir/about", { allowNetwork: true });
    expect(page?.html).toContain("Seeded");
    expect(countSessionFetches("a.ir")).toBe(1);
    expect(site.fetchHtml).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});