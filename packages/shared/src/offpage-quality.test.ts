import { expect, it } from "vitest";
import { extractLinkEvidenceFromMain, reviewDirectoryEvidence } from "./seo-link-evidence";
import { offpageSummary } from "./offpage-progress";
import { offpageSeoUiState } from "./offpage-seo-ui";
import { needsOffpageRepair } from "./offpage-outcome";
import { discoverySourceRole, supplierBrand } from "./discovery-candidate-name";
import { discoveryDomainQualityReason } from "./discovery-domain-quality";
import { externalScoreCoverage, manualSeoGrades, scoreExternalCompositeFromSeoFacts } from "./seo-discovery-scores";
import { planSupplementalOffpageQueries } from "./seo-offpage-adaptive";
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


it("counts 23 reviewed sites even with only two complete reports", () => {
  const rows = Array.from({length: 27}, (_, id) => {
    const seoFacts: SeoFacts = {scan: {deep: false, status: id >= 23 ? "queued" : "done"},
      offpageProviders: id >= 23 ? undefined : {serper_search:{state:"completed"},
        openpagescore: id < 2 ? {state:"completed"} : {state:"partial", message:id === 2 ? "not_found" : "network"}}};
    return {id,seoFacts};
  });
  const result = offpageSummary(rows);
  expect(result).toMatchObject({processed:23, total:27, completed:2, limited:1, queued:4});
  expect(result.issues).toHaveLength(20);
  expect(needsOffpageRepair(rows[2].seoFacts)).toBe(false);
  expect(needsOffpageRepair(rows[3].seoFacts)).toBe(true);
});
it("distinguishes editorial results from sellers without hiding unknown sources", () => {
  expect(discoverySourceRole("آیفون", "بررسی ارزش خرید")).toBe("editorial");
  expect(discoverySourceRole("فروشندگان و قیمت گوشی")).toBe("directory");
  expect(discoverySourceRole("فروشگاه اینترنتی", "نقد و بررسی")).toBe("supplier");
  expect(discoverySourceRole("قیمت میز ناهار خوری")).toBe("unknown");
});

it("prevents a legacy 48 when search returned zero and authority was unavailable", () => {
  const facts: SeoFacts = { referringHosts: 0, reportageHosts: 0, offpageCompositeScore: 48,
    offpageProviders: { serper_search: { state: "completed" }, ahrefs_dr: { state: "retry_pending" },
      open_pagerank: { state: "partial", errorCode: "no_data" } } };
  expect(scoreExternalCompositeFromSeoFacts(facts)).toBeNull();
  expect(manualSeoGrades(null, facts).off_page).toBeNull();
  expect(externalScoreCoverage({ ...facts, ahrefsDr: 41 }).count).toBe(0);
  const measured: SeoFacts = { ...facts, referringHosts: 1, opsProfileScore: 0,
    offpageProviders: { serper_search: { state: "completed" }, openpagescore: { state: "completed" } } };
  expect(scoreExternalCompositeFromSeoFacts(measured)).toBeGreaterThan(0);
  expect(externalScoreCoverage(measured).confidence).toBe("limited");
  expect(scoreExternalCompositeFromSeoFacts({ ...measured, authorityPending: true })).toBeNull();
  expect(scoreExternalCompositeFromSeoFacts({ ...measured, offpageProviders: { serper_search: { state: "failed" } } })).toBeNull();
});

it("excludes social links from scoring and never interprets a directory listing as an ad", () => {
  for (const host of ["ble.ir", "www.instagram.com", "jobinja.ir", "salehabad.org"]) {
    const ev = extractLinkEvidenceFromMain({ mainHtml: "", pageUrl: "https://" + host + "/reportage/1",
      articleText: "رپورتاژ آگهی", targetDomain: "shop.ir", links: [{ href: "https://shop.ir", label: "فروشگاه", rel: "sponsored" }] });
    expect(ev).toMatchObject({ backlink: host === "jobinja.ir" || host === "salehabad.org", reportage: false, advertorialKind: "none" });
  }
  expect(reviewDirectoryEvidence({ reportageHosts: 1, samples: [
    { host: "ble.ir", url: "https://ble.ir/post", type: "reportage" },
  ] })).toMatchObject({ reportageHosts: 0, samples: [{ type: "link", mediaType: "social" }] });
  expect(discoveryDomainQualityReason("www.babaomdeh.com")).toBe("aggregator");
  expect(discoveryDomainQualityReason("salehabad.org")).toBe("aggregator");
});

it("keeps product evidence out of the name and uses it in bounded media queries", () => {
  expect(supplierBrand("a.ir", "a.ir", "قیمت صندلی - هایپر خانگی اسدی · شاهد: صندلی · قیمت")).toBe("هایپر خانگی اسدی");
  expect(supplierBrand("میز و صندلی", "a.ir", "میز و صندلی · شاهد: میز و صندلی · قیمت")).toBe("a.ir");
  const queries = planSupplementalOffpageQueries("a.ir", "فروشگاه اینترنتی بلج", "میز و صندلی");
  expect(queries).toHaveLength(4);
  expect(queries).toContain('"بلج" میز و صندلی -site:a.ir');
  expect(queries.every(q => q.endsWith("-site:a.ir"))).toBe(true);
});
