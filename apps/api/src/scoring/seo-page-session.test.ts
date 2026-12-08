import { describe, expect, it, vi } from "vitest";
import { clearSeoPageSession, countSessionFetches, fetchSeoSessionPage } from "./seo-page-session";
import * as site from "./site";

describe("seo-page-session", () => {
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
});