import { expect, it } from "vitest";
import { extractLinkEvidenceFromMain, reviewDirectoryEvidence } from "./seo-link-evidence";
import { offpageSummary } from "./offpage-progress";
import { offpageSeoUiState } from "./offpage-seo-ui";
import { supplierBrand } from "./discovery-candidate-name";
import type { SeoFacts } from "./scoring";

const read = (path: string) => extractLinkEvidenceFromMain({
  pageUrl: "https://publisher.ir/" + path, targetDomain: "shop.ir", mainHtml: "",
  links: [{ href: "https://shop.ir", label: "فروشگاه", rel: "sponsored" }],
});
it("keeps sponsored directory links without inferring an advertorial", () => {
  expect(read("websites/shop.ir")).toMatchObject({ backlink: true, advertorialKind: "none" });
  expect(read("articles/shop")).toMatchObject({ reportage: false, advertorialKind: "probable" });
  expect(read("promoted/shop")).toMatchObject({ reportage: true });
  const result = reviewDirectoryEvidence({reportageHosts: 1, samples: [
    { host: "irangaah.ir", url: "https://irangaah.ir/websites/shop.ir", type: "reportage" },
  ]});
  expect(result).toMatchObject({ reportageHosts: 0, samples: [{type: "link", mediaType: "directory"}] });
});
it("distinguishes incomplete tools, failed search and pending authority from zero links", () => {
  const seoFacts: SeoFacts = { scan: { status: "done", deep: true }, referringHosts: 0,
    offpageProviders: { serper_search: {state: "completed"}, ahrefs_dr: {state: "partial"} } };
  expect(offpageSeoUiState(seoFacts).operation).toBe("partial");
  expect(offpageSummary([{ id:1, seoFacts }]).issues).toEqual([1]);
  expect(offpageSummary([{ id:1, seoFacts: {...seoFacts, authorityPending:true} }]).pending).toEqual([1]);
  expect(offpageSeoUiState({...seoFacts, offpageProviders:{serper_search:{state:"failed"}}}).operation).toBe("failed");
});
it.each(["شهریور ۱۴۰۵","یخچال فروشگاهی","تولید کننده یخچال صنعتی","مقایسه و انتخاب آسان"])("rejects generic title %s", name => {
  expect(supplierBrand(name,"shop.ir")).toBe("shop.ir");
});
