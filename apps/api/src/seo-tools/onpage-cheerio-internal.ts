import * as cheerio from "cheerio";
import type { SeoAnalysisHeadings, SeoAnalysisInternal } from "@triboon/shared";
import { parseInternalSeo } from "@triboon/shared";

export type CheerioInternalSlice = {
  title: string | null;
  metaDescription: string | null;
  headings: SeoAnalysisHeadings | null;
};

/** استخراج On-page با Cheerio — برای ادغام با موتور regex */
export function parseInternalSeoWithCheerio(html: string, _pageUrl?: string): CheerioInternalSlice {
  const $ = cheerio.load(html);
  const title = $("title").first().text().replace(/\s+/g, " ").trim().slice(0, 300) || null;
  const metaDescription =
    $('meta[name="description"]').attr("content")?.trim().slice(0, 500)
    ?? $('meta[property="og:description"]').attr("content")?.trim().slice(0, 500)
    ?? null;
  const h1 = $("h1").toArray().map((el) => $(el).text().replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean);
  const h2 = $("h2").toArray().map((el) => $(el).text().replace(/\s+/g, " ").trim().slice(0, 200)).filter((t) => t).slice(0, 8);
  const h3Count = $("h3").length;
  const headings: SeoAnalysisHeadings = {
    h1,
    h2,
    h3Count: Math.min(h3Count, 99),
    missingH1: h1.length === 0,
    multipleH1: h1.length > 1,
  };
  return { title, metaDescription, headings };
}

export function domSignalsFromCheerio(html: string, _renderedUsed?: boolean, _staticBytes?: number): {
  elementCount: number;
  scriptCount: number;
  linkCount: number;
  imgCount: number;
  hasMainLandmark: boolean;
} {
  const $ = cheerio.load(html);
  return {
    elementCount: $("*").length,
    scriptCount: $("script").length,
    linkCount: $("a[href]").length,
    imgCount: $("img").length,
    hasMainLandmark: $("main").length > 0 || $("[role=main]").length > 0,
  };
}

/** ادغام خروجی regex و Cheerio — محتوای غنی‌تر و سازگارتر */
export function mergeOnPageInternal(
  html: string,
  pageUrl: string,
  cheerioSlice: CheerioInternalSlice | null,
): SeoAnalysisInternal {
  const base = parseInternalSeo(html, pageUrl);
  if (!cheerioSlice) return base;
  const field = <T>(value: T, kind: typeof base.title.kind, note?: string) => ({ value, kind, note });
  const pickTitle = cheerioSlice.title && (!base.title.value || cheerioSlice.title.length >= (base.title.value?.length ?? 0))
    ? cheerioSlice.title
    : base.title.value;
  const pickMeta = cheerioSlice.metaDescription && (!base.metaDescription.value || cheerioSlice.metaDescription.length >= (base.metaDescription.value?.length ?? 0))
    ? cheerioSlice.metaDescription
    : base.metaDescription.value;
  const pickHeadings = cheerioSlice.headings && (!cheerioSlice.headings.missingH1 || !base.headings.value?.missingH1)
    ? cheerioSlice.headings
    : base.headings.value;
  return {
    ...base,
    title: field(pickTitle, "documented", pickTitle ? undefined : base.title.note),
    metaDescription: field(pickMeta, "documented", pickMeta ? undefined : base.metaDescription.note),
    headings: field(pickHeadings, "documented"),
    internalLinks: base.internalLinks,
    externalLinks: base.externalLinks,
    commercialPaths: base.commercialPaths,
    productPaths: base.productPaths,
    servicePaths: base.servicePaths,
    wordCount: base.wordCount,
  };
}