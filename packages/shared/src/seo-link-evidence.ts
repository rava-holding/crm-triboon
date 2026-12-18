/* شواهد تکمیلی لینک از HTML صفحهٔ لینک‌دهنده — بدون شبکه */

import { inferMediaType, isNonEditorialHost, classifyRel, hasReportageSignal, registrableDomain, type LinkKind } from "./seo";

export type SeoPublicationDateSource =
  | "article:published_time"
  | "og:published_time"
  | "meta_date"
  | "time_datetime"
  | "json_ld_datePublished";

export type SeoAdvertorialKind = "confirmed" | "probable" | "none";

export interface SeoLinkEvidenceExtract {
  linked: boolean;
  rel: LinkKind;
  reportage: boolean;
  backlink: boolean;
  advertorialKind: SeoAdvertorialKind;
  targetUrl: string | null;
  anchorText: string | null;
  articleTitle: string | null;
  publicationDate: string | null;
  publicationDateSource: SeoPublicationDateSource | null;
}

const REL_RANK = { followed: 0, ugc: 1, nofollow: 2, sponsored: 3 } as const;

const stripTags = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

export function parsePublicationDateFromHtml(html: string): { date: string | null; source: SeoPublicationDateSource | null } {
  const head = html.slice(0, 120_000);
  const tryIso = (raw: string | undefined | null, source: SeoPublicationDateSource): { date: string | null; source: SeoPublicationDateSource | null } => {
    if (!raw) return { date: null, source: null };
    const t = raw.trim().slice(0, 40);
    const d = new Date(t);
    if (!Number.isFinite(d.getTime())) return { date: null, source: null };
    const y = d.getUTCFullYear();
    if (y < 1990 || y > 2100) return { date: null, source: null };
    return { date: d.toISOString().slice(0, 10), source };
  };
  const meta =
    head.match(/<meta[^>]+property\s*=\s*["']article:published_time["'][^>]+content\s*=\s*["']([^"']+)["']/i)
    ?? head.match(/<meta[^>]+content\s*=\s*["']([^"']+)["'][^>]+property\s*=\s*["']article:published_time["']/i);
  if (meta) {
    const r = tryIso(meta[1], "article:published_time");
    if (r.date) return r;
  }
  const og =
    head.match(/<meta[^>]+property\s*=\s*["']og:published_time["'][^>]+content\s*=\s*["']([^"']+)["']/i)
    ?? head.match(/<meta[^>]+content\s*=\s*["']([^"']+)["'][^>]+property\s*=\s*["']og:published_time["']/i);
  if (og) {
    const r = tryIso(og[1], "og:published_time");
    if (r.date) return r;
  }
  const named =
    head.match(/<meta[^>]+name\s*=\s*["'](?:date|pubdate|publish[_-]?date)["'][^>]+content\s*=\s*["']([^"']+)["']/i)
    ?? head.match(/<meta[^>]+content\s*=\s*["']([^"']+)["'][^>]+name\s*=\s*["'](?:date|pubdate|publish[_-]?date)["']/i);
  if (named) {
    const r = tryIso(named[1], "meta_date");
    if (r.date) return r;
  }
  const time = head.match(/<time[^>]+datetime\s*=\s*["']([^"']+)["']/i);
  if (time) {
    const r = tryIso(time[1], "time_datetime");
    if (r.date) return r;
  }
  const ld = head.match(/<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]{0,8000}?)<\/script>/i);
  if (ld) {
    try {
      const j = JSON.parse(ld[1]!) as { datePublished?: string; ["@graph"]?: { datePublished?: string }[] };
      const cand = j.datePublished ?? j["@graph"]?.find((g) => g?.datePublished)?.datePublished;
      const r = tryIso(cand, "json_ld_datePublished");
      if (r.date) return r;
    } catch { /* نادیده */ }
  }
  return { date: null, source: null };
}

export interface HtmlLinkLike { href: string; label: string; rel: string | null }

/** Only external publishers count, including after following an HTTP redirect. */
export function editorialHost(raw: string, domain: string): string | null {
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    const host = registrableDomain(url.hostname);
    if (!host.includes(".") || host === registrableDomain(domain) || isNonEditorialHost(host)) return null;
    return host;
  } catch { return null; }
}

export function extractLinkEvidenceFromMain(opts: {
  mainHtml: string;
  pageUrl: string;
  targetDomain: string;
  pageTitle?: string | null;
  pageHeading?: string | null;
  serpTitle?: string;
  strictPageSignals?: boolean;
  articleText?: string;
  links: HtmlLinkLike[];
}): SeoLinkEvidenceExtract {
  const domain = registrableDomain(opts.targetDomain.toLowerCase().replace(/^www\./, ""));
  let bestRel: LinkKind | null = null;
  let bestHref: string | null = null;
  let bestAnchor: string | null = null;
  for (const l of editorialHost(opts.pageUrl, domain) ? opts.links : []) {
    let url: URL;
    try { url = new URL(l.href, opts.pageUrl); } catch { continue; }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || registrableDomain(url.hostname) !== domain) continue;
    const kind = classifyRel(l.rel);
    if (kind === "sponsored") { bestRel = "sponsored"; bestHref = l.href; bestAnchor = stripTags(l.label).slice(0, 200) || null; break; }
    if (bestRel === null || REL_RANK[kind] < REL_RANK[bestRel]) {
      bestRel = kind;
      bestHref = l.href;
      bestAnchor = stripTags(l.label).slice(0, 200) || null;
    }
  }
  if (!bestRel || !bestHref) {
    return {
      linked: false, rel: "followed", reportage: false, backlink: false, advertorialKind: "none",
      targetUrl: null, anchorText: null, articleTitle: opts.pageTitle ?? null,
      publicationDate: null, publicationDateSource: null,
    };
  }
  let targetUrl: string | null = null;
  try { targetUrl = new URL(bestHref, opts.pageUrl).href; } catch { targetUrl = bestHref; }
  const title = opts.pageTitle ?? null;
  const heading = opts.pageHeading ?? null;
  const pub = parsePublicationDateFromHtml(opts.mainHtml);
  const nonEditorial = ["directory", "social"].includes(inferMediaType(opts.pageUrl, title ?? ""));
  let path = "";
  try { path = decodeURIComponent(new URL(opts.pageUrl).pathname).toLowerCase(); } catch { path = ""; }
  const reportage = !nonEditorial && ((bestRel === "sponsored" && /^\/(?:reportage|advertorial|promoted)\//.test(path)) || hasReportageSignal({
    title,
    heading,
    articleText: opts.articleText ?? "",
  }));
  let advertorialKind: SeoAdvertorialKind = reportage ? "confirmed" : "none";
  if (!reportage && !nonEditorial) {
    if (bestRel === "sponsored" || /\/(pr|press-release|brand-content|partner-content|promoted|reportage|advertorial|sponsored|رپورتاژ|آگهی)(?:\/|$)/i.test(path) || (!opts.strictPageSignals && hasReportageSignal({ title: opts.serpTitle }))) advertorialKind = "probable";
  }
  return {
    linked: true,
    rel: bestRel,
    reportage,
    backlink: !reportage,
    advertorialKind,
    targetUrl,
    anchorText: bestAnchor,
    articleTitle: title ?? heading,
    publicationDate: pub.date,
    publicationDateSource: pub.source,
  };
}
/** Reinterpret legacy directory samples without rewriting archived source data. */
export function reviewDirectoryEvidence(facts?: import("./scoring").SeoFacts | null) {
  if (!facts?.samples?.length) return facts ?? null;
  let corrected = false;
  const samples = facts.samples.map(s => {
    const mediaType = s.mediaType === "social" || s.mediaType === "directory" ? s.mediaType : inferMediaType(s.url);
    if (mediaType !== "directory" && mediaType !== "social") return s;
    corrected ||= s.type === "reportage";
    return { ...s, mediaType, type: "link", activity: "backlink", advertorialKind: "none" } as const;
  });
  const reportageHosts = corrected ? new Set(samples.filter(s => s.type === "reportage").map(s => s.host)).size : facts.reportageHosts;
  return { ...facts, samples, reportageHosts };
}
