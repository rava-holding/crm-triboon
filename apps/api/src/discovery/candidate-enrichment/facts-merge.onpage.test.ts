import { describe, expect, it } from "vitest";
import {
  buildTechnicalSection,
  emptyGoogleSection,
  parseInternalSeo,
  type SeoAnalysisReport,
} from "@triboon/shared";
import { mergeSeoAnalysisForSections as merge } from "./facts-merge";

const baseReport = (): SeoAnalysisReport => ({
  status: "ok",
  analyzedAt: "2026-01-01T00:00:00Z",
  internal: parseInternalSeo("<html><head><title>Old</title></head><body><h1>O</h1></body></html>", "https://old.ir/"),
  technical: buildTechnicalSection({
    httpStatus: 200,
    htmlFetchMs: 50,
    robots: { allowsAll: true, disallowRoot: false, sitemapUrls: [] },
    sitemapReachable: true,
    sitemapUrl: "https://old.ir/sitemap.xml",
    canonical: "https://old.ir/",
    schemaTypes: ["Organization"],
    mobileViewport: true,
    pageSpeedEnabledSetting: false,
  }),
  google: emptyGoogleSection(),
  external: {
    referringHosts: { value: 3, kind: "documented" },
    reportageHosts: { value: 1, kind: "documented" },
    followedHosts: { value: 2, kind: "documented" },
    documented: [],
    inferred: [],
    brandMention: { value: null, kind: "unavailable" },
  },
  technologies: { value: [{ name: "WordPress", category: "cms", kind: "documented" }], kind: "documented" },
});

describe("mergeSeoAnalysisForSections on-page only", () => {
  it("does not replace technical or external when only on_page_seo runs", () => {
    const prev = baseReport();
    const next: SeoAnalysisReport = {
      ...baseReport(),
      analyzedAt: "2026-02-01T00:00:00Z",
      internal: parseInternalSeo("<html><head><title>New</title></head><body><h1>N</h1></body></html>", "https://new.ir/"),
      technical: buildTechnicalSection({
        httpStatus: 500,
        htmlFetchMs: 999,
        robots: null,
        sitemapReachable: false,
        sitemapUrl: null,
        canonical: null,
        schemaTypes: [],
        mobileViewport: false,
        pageSpeedEnabledSetting: false,
      }),
      external: {
        referringHosts: { value: 0, kind: "documented" },
        reportageHosts: { value: 0, kind: "documented" },
        followedHosts: { value: 0, kind: "documented" },
        documented: [],
        inferred: [],
        brandMention: { value: null, kind: "unavailable" },
      },
      onPageProviders: { cheerio_parse: { state: "completed", at: "2026-02-01T00:00:00Z" } },
    };
    const merged = merge(prev, next, ["on_page_seo"]);
    expect(merged.internal.title.value).toBe("New");
    expect(merged.onPageProviders?.cheerio_parse?.state).toBe("completed");
    expect(merged.technical.httpStatus.value).toBe(200);
    expect(merged.external.referringHosts.value).toBe(3);
  });
});