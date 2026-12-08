/* ممیزی On-page چندصفحه‌ای — HTML از قبل fetch شده */

import type { SeoDataKind, SeoField } from "./seo-analysis";
import { parseCanonical, parseInternalSeo, parseSchemaTypes, type SeoAnalysisInternal } from "./seo-analysis";
import type { SeoPagePick } from "./seo-page-picker";

export interface SeoImageAltRow {
  src: string;
  alt: string | null;
  missingAlt: boolean;
}

export interface SeoPageSample {
  url: string;
  role: SeoPagePick["role"];
  fetchedAt: string;
  source: SeoPagePick["source"];
  httpStatus: number | null;
  fetchMs: number | null;
  internal: SeoAnalysisInternal;
  canonical: string | null;
  schemaTypes: string[];
  images: SeoImageAltRow[];
  inaccessible: boolean;
  contentSignals: SeoPageContentSignals;
}

export interface SeoPageContentSignals {
  /** نشانه‌های ضعف محتوا — نه فقط تعداد کلمات */
  thinContent: boolean;
  duplicateTitleRisk: boolean;
  missingMetaDescription: boolean;
  missingH1: boolean;
  notes: string[];
}

export interface SeoMultiPageAudit {
  limits: { maxPages: number; sampled: number };
  pages: SeoPageSample[];
  duplicateTitles: string[];
  aggregate: {
    pagesWithMissingH1: number;
    pagesWithThinContent: number;
    pagesInaccessible: number;
    imagesMissingAlt: number;
  };
}

const field = <T>(value: T, kind: SeoDataKind = "documented", note?: string): SeoField<T> => ({ value, kind, note });

export function parseImageAlts(html: string, pageUrl: string, limit = 40): SeoImageAltRow[] {
  const lower = html.toLowerCase();
  const out: SeoImageAltRow[] = [];
  let i = 0;
  while (out.length < limit) {
    const at = lower.indexOf("<img", i);
    if (at === -1) break;
    const gt = lower.indexOf(">", at);
    if (gt === -1 || gt - at > 2500) { i = at + 4; continue; }
    const tag = html.slice(at, gt + 1);
    i = gt + 1;
    const src = tag.match(/\ssrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!src || /^data:/i.test(src)) continue;
    const altRaw = tag.match(/\salt\s*=\s*["']([^"']*)["']/i)?.[1];
    const alt = altRaw != null ? altRaw.trim().slice(0, 200) : null;
    let abs = src;
    try { abs = new URL(src, pageUrl).href; } catch { /* keep */ }
    out.push({ src: abs.slice(0, 500), alt: alt || null, missingAlt: !alt });
  }
  return out;
}

export function assessContentSignals(internal: SeoAnalysisInternal, html: string): SeoPageContentSignals {
  const notes: string[] = [];
  const wc = internal.wordCount.value ?? 0;
  const h1Missing = internal.headings.value?.missingH1 ?? false;
  const title = internal.title.value;
  const metaMissing = !internal.metaDescription.value;
  const productLike = /product|service|shop|mag|محصول|خدمات/i.test(html.slice(0, 5000));
  const thin = wc > 0 && wc < 120 && productLike;
  if (thin) notes.push("متن صفحهٔ محصول/خدمات کوتاه است (نه تنها معیار کیفیت)");
  if (metaMissing) notes.push("meta description خالی است");
  if (h1Missing) notes.push("H1 دیده نشد");
  if (!title) notes.push("عنوان HTML خالی است");
  return {
    thinContent: thin,
    duplicateTitleRisk: false,
    missingMetaDescription: metaMissing,
    missingH1: h1Missing,
    notes,
  };
}

export function buildMultiPageAudit(
  _picks: SeoPagePick[],
  pagesHtml: { pick: SeoPagePick; html: string; url: string; httpStatus: number | null; fetchMs: number | null; inaccessible?: boolean }[],
  maxPages: number,
): SeoMultiPageAudit {
  const now = new Date().toISOString();
  const samples: SeoPageSample[] = pagesHtml.map(({ pick, html, url, httpStatus, fetchMs, inaccessible }) => {
    const internal = parseInternalSeo(html, url) as SeoAnalysisInternal;
    return {
      url,
      role: pick.role,
      fetchedAt: now,
      source: pick.source,
      httpStatus,
      fetchMs,
      internal,
      canonical: parseCanonical(html),
      schemaTypes: parseSchemaTypes(html),
      images: parseImageAlts(html, url),
      inaccessible: !!inaccessible || (httpStatus != null && httpStatus >= 400),
      contentSignals: assessContentSignals(internal, html),
    };
  });

  const titleMap = new Map<string, string[]>();
  for (const s of samples) {
    const t = s.internal.title.value?.trim().toLowerCase();
    if (!t) continue;
    const arr = titleMap.get(t) ?? [];
    arr.push(s.url);
    titleMap.set(t, arr);
  }
  const duplicateTitles = [...titleMap.entries()].filter(([, urls]) => urls.length > 1).map(([t]) => t);

  for (const s of samples) {
    const t = s.internal.title.value?.trim().toLowerCase();
    if (t && duplicateTitles.includes(t)) s.contentSignals.duplicateTitleRisk = true;
  }

  return {
    limits: { maxPages, sampled: samples.length },
    pages: samples,
    duplicateTitles,
    aggregate: {
      pagesWithMissingH1: samples.filter((p) => p.contentSignals.missingH1).length,
      pagesWithThinContent: samples.filter((p) => p.contentSignals.thinContent).length,
      pagesInaccessible: samples.filter((p) => p.inaccessible).length,
      imagesMissingAlt: samples.reduce((n, p) => n + p.images.filter((i) => i.missingAlt).length, 0),
    },
  };
}

export const emptyMultiPageField = (): SeoField<SeoMultiPageAudit | null> =>
  field(null, "unavailable", "ممیزی چندصفحه‌ای انجام نشده است");