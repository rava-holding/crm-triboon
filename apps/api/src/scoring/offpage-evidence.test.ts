import { expect, it, vi } from "vitest";
import { checkSeoActivity } from "./seo";

vi.mock("../routes/settings", () => ({ readSetting: async () => "serper", readSecret: async () => "mock" }));
vi.mock("../seo-tools/gates", () => ({
  shouldRunSerperLinkSearch: () => true,
  shouldRunOpenPageRank: () => false,
}));
vi.mock("../seo-tools/offpage-enrich", () => ({ shouldRunOpsBulk: () => false }));
const urls = Array.from({ length: 24 }, (_, i) => "https://news.com/article/" + i);
let active = 0, peak = 0, reads = 0, searches = 0;
vi.mock("../discovery/websearch", () => ({
  rawWebSearch: async () => {
    searches++;
    return { hits: urls.map(link => ({ link, title: "Article" })) };
  },
}));
vi.mock("../lib/safe-fetch", async importOriginal => ({
  ...await importOriginal<object>(),
  safeFetch: async (url: string) => {
    reads++;
    peak = Math.max(peak, ++active);
    const i = urls.indexOf(url);
    await new Promise(resolve => setTimeout(resolve, i % 3 + 1));
    active--;
    const rel = i % 2 ? "nofollow" : "";
    return {
      url: (i === 23 ? urls[0] : url) + "?utm_source=test",
      status: 200, contentType: "text/html",
      text: `<html><body><article><p>Read more about <a rel="${rel}" href="https://shop.ir/">shop</a> today.</p></article></body></html>`,
    };
  },
}));

it("keeps evidence order and link attributes, deduplicating final URLs across concurrent reads", async () => {
  const { facts } = await checkSeoActivity({} as never, "shop.ir", "shop", undefined, true,
    { refresh: true, deep: true, deferAuthorityBatch: true, registry: {} as never });
  expect(peak).toBe(2);
  expect(reads).toBe(24);
  expect(searches).toBe(5);
  expect(facts?.referringHosts).toBe(1);
  expect(facts?.samples?.map(s => s.url)).toEqual(urls.slice(0, 23));
  facts?.samples?.forEach((sample, i) => {
    expect(sample).toMatchObject({
      rel: i % 2 ? "nofollow" : "followed", type: "link", liveBacklinkVerified: true, anchorText: "shop",
    });
  });
});
