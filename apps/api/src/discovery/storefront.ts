import { load } from "cheerio";
import { supplierBrand } from "@triboon/shared";
import { safeFetch } from "../lib/safe-fetch";

const persian = /[آ-غف-هویپچژگک]/u;
function brand(value: string, domain: string) {
  const name = value.normalize("NFKC").replace(/\s+/g, " ").trim()
    .replace(/^(?:لوگو(?:ی)? |درباره[‌ ]+(?:ما(?:$|[ :–-]+))?|معرفی )/u, "")
    .replace(/\s*[:|–—-]\s*صفحه اصلی$/u, "")
    .replace(/^فروشگاه (?:اینترنتی |آنلاین |تخصصی )?/, "").trim();
  if (!persian.test(name) || /^(ما|درباره|تماس با ما|صفحه اصلی|فروشگاه|سایت|خانه|لوگو)$|درباره|[.:|،@/]/u.test(name)) return;
  if (name !== domain && supplierBrand(name, domain) === name) return name;
}

function extractBrand($: ReturnType<typeof load>, domain: string) {
  const names = [$('meta[property="og:site_name"]').attr("content")];
  const titleParts = $("title").first().text().split(/\s*[|–—:]\s*|\s+-\s+/).map(t => t.trim());
  // Split a tagline only when the page title independently identifies the same brand.
  const short = names[0]?.split(/\s*[،|–—:]\s*|\s+-\s+/)[0]?.trim();
  if (short && short !== names[0] && titleParts.includes(short)) {
    names.unshift(short);
  }
  // A brand beside the site's own tagline is stronger than the tagline itself.
  const siteName = names[0] ?? "";
  if (titleParts.length === 2) {
    const [first, last] = titleParts;
    if (last === siteName && /^(?:تولید[‌ ]?کننده|مرجع |فروش عمده|عرضه[‌ ]?کننده)/u.test(last)) {
      const explicit = brand(first, domain);
      if (explicit) return explicit;
    }
    if (/^شرکت\s+./u.test(last) && siteName.endsWith(" " + last.slice(5))) names.unshift(last);
  }
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    try {
      const data = JSON.parse($(script).text());
      for (const node of [data].flat().flatMap(x => x?.["@graph"] ?? x)) {
        if (!["Organization", "WebSite", "Store", "OnlineStore"].includes(node?.["@type"]) || typeof node.name !== "string") continue;
        if (node.url && !ownPage(node.url, domain)) continue;
        if (titleParts.includes(node.name) && node.url) names.unshift(node.name);
        else names.push(node.name);
      }
    } catch { /* malformed structured data */ }
  }
  for (const image of $('header img[alt*="لوگو"], img[class*="logo"], img[src*="logo"][alt]').toArray().slice(0, 5)) {
    const src = $(image).attr("src");
    if (src && !ownPage(src, domain)) continue;
    const href = $(image).closest("a").attr("href");
    if (href) {
      const link = ownPage(href, domain);
      if (!link || link.search || !/^\/(?:home\/?|fa\/?)?$/i.test(link.pathname)) continue;
    }
    const alt = $(image).attr("alt");
    if (alt && titleParts.includes(alt)) names.unshift(alt);
    else if (href || $(image).closest("header").length) names.push(alt);
  }
  for (const text of [$("h1").first().text(), $("title").first().text()]) {
    if (/درباره/.test(text)) names.push(...text.split(/\s*[|–—:]+\s*|\s+-\s+/));
  }
  for (const value of names) {
    const found = value && brand(value, domain);
    if (found) return found;
  }
}

export function aboutBrand(html: string, domain: string) {
  return extractBrand(load(html), domain);
}

// Avoid parsing an entire product catalogue twice. Some stores put the logo
// below large inline styles, so inspect its tag only when the head has no name.
export function offerPageBrand(html: string, domain: string) {
  const head = html.slice(0, 64_000);
  const primary = /og:site_name|application\/ld\+json|<img[^>]{0,500}logo/i.test(head) && aboutBrand(head, domain);
  if (primary) return primary;
  const logo = html.slice(head.length, 500_000).match(/<a\s[^>]{0,600}>\s*<img\b[^>]{0,500}\bsrc=["'][^"']{0,300}\/logo[-_.0-9][^>]{0,800}>/i);
  if (logo) return aboutBrand(logo[0], domain);
}

function ownPage(href: string, domain: string, base = "https://" + domain + "/") {
  try {
    const url = new URL(href, base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
        url.hostname.replace(/^www\./, "") !== domain.replace(/^www\./, "")) return;
    return url;
  } catch { return; }
}

function aboutUrl($: ReturnType<typeof load>, home: URL, domain: string) {
  for (const link of $("a[href]").toArray()) {
    const url = ownPage($(link).attr("href")!, domain, home.href);
    if (!url || url.search || url.pathname === home.pathname) continue;
    try {
      const path = decodeURIComponent(url.pathname);
      if (/cart|checkout|remove|delete|logout|login/i.test(path)) continue;
      if (/\/(?:about(?:[-_]us)?|درباره(?:[-‌ ]?ما)?)\/?$/iu.test(path) ||
          /^درباره[‌ ]*ما$/u.test($(link).text().trim())) return url.href;
    } catch { /* malformed URL */ }
  }
}

const verified = new Map<string, { name: string; until: number }>();

// Optional background lookup. Cache only names read from a verified host.
async function lookup(domain: string, parent: AbortSignal) {
  const cached = verified.get(domain);
  if (cached && cached.until > Date.now()) return cached.name;
  const signal = AbortSignal.any([parent, AbortSignal.timeout(10_000)]);
  let next = "https://" + domain + "/";
  for (let n = 0; n < 2 && !signal.aborted; n++) {
    const page = await safeFetch(next, {
      signal, timeoutMs: n ? 3500 : 7500, maxBytes: 300_000, accept: "text/html", maxRedirects: 2,
    });
    const url = ownPage(page.url, domain);
    if (page.status !== 200 || signal.aborted || !url || !/html/i.test(page.contentType)) return;
    const $ = load(page.text);
    const name = extractBrand($, domain);
    if (name) {
      if (verified.size >= 1000) verified.delete(verified.keys().next().value!);
      verified.set(domain, { name, until: Date.now() + 86_400_000 });
      return name;
    }
    if (!n) next = aboutUrl($, url, domain) ?? new URL("/about-us/", url).href;
  }
}

export async function resolveStorefrontNames(rows: { domain: string; name: string }[], signal: AbortSignal) {
  const pending = rows.values();
  await Promise.all(Array.from({ length: Math.min(5, rows.length) }, async () => {
    for (const row of pending) {
      if (signal.aborted) return;
      if (row.name !== row.domain || !/^[a-z0-9.-]+$/i.test(row.domain)) continue;
      try {
        const name = await lookup(row.domain, signal);
        if (name && !signal.aborted) row.name = name;
      } catch { /* Optional metadata must not interrupt discovery. */ }
    }
  }));
}
