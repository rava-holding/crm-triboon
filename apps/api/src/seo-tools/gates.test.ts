import { describe, expect, it } from "vitest";
import { parseSeoToolRegistry } from "@triboon/shared";
import { shouldRunAhrefsDr, shouldRunSerperLinkSearch } from "./gates";

describe("seo-tools gates", () => {
  it("legacy registry keeps serper on and ahrefs off", () => {
    const r = parseSeoToolRegistry({ customized: false });
    expect(shouldRunSerperLinkSearch(r)).toBe(true);
    expect(shouldRunAhrefsDr(r)).toBe(false);
  });

  it("customized can disable serper without enabling ahrefs", () => {
    const r = parseSeoToolRegistry({
      customized: true,
      categories: { on_page: true, off_page: true, technical: true },
      tools: {
        serper_search: { enabled: false, priority: 1 },
        ahrefs_dr: { enabled: true, priority: 2 },
        open_pagerank: { enabled: true, priority: 3 },
      },
    });
    expect(shouldRunSerperLinkSearch(r)).toBe(false);
    expect(shouldRunAhrefsDr(r)).toBe(true);
  });
});