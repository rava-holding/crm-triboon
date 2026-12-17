import { expect, it, vi } from "vitest";
import { publisherLeads } from "./publisher-leads";

vi.mock("./seo-open-page-score-service", () => ({
  loadOpenPageScoreFields: async () => new Map([["shop.ir", { value: { referringDomains: {
    samples: ["shop.ir", "news.ir", "www.news.ir", "press.ir", "third.ir"].map(domain => ({ domain })),
  } } }]]),
}));

it("uses up to two distinct external publishers only as query suggestions", async () => {
  expect(await publisherLeads({} as never, "shop.ir")).toEqual(["site:news.ir shop.ir", "site:press.ir shop.ir"]);
});
