/* انتخاب صفحات مهم برای On-page حرفه‌ای — بدون شبکه */

import type { ParsedLinkStats } from "./seo-analysis";

const PRODUCT_PATH = /(?:^|\/)(product|products|shop|store|mag|catalog|category|cat|محصول|فروشگاه|فروشگاه-آنلاین|دسته)/i;
const SERVICE_PATH = /(?:^|\/)(service|services|solution|خدمات|خدمت|راهکار)/i;
const COMMERCIAL_PATH = /(?:^|\/)(pricing|price|buy|checkout|cart|خرید|قیمت|سفارش|تماس-با-ما|contact|about|درباره)/i;

function classifyInternalPath(pathname: string): "commercial" | "product" | "service" | null {
  const p = decodeURIComponent(pathname);
  if (PRODUCT_PATH.test(p)) return "product";
  if (SERVICE_PATH.test(p)) return "service";
  if (COMMERCIAL_PATH.test(p)) return "commercial";
  return null;
}

export interface SeoPagePickInput {
  homeUrl: string;
  /** مسیرهای نسبی یا مطلق از sitemap (اختیاری) */
  sitemapUrls?: string[];
  /** عبارت/نیاز کشف برای اولویت‌دهی */
  needTerms?: string[];
  maxPages?: number;
}

export interface SeoPagePick {
  url: string;
  path: string;
  role: "home" | "product" | "service" | "category" | "commercial" | "about" | "contact" | "other";
  score: number;
  source: "home" | "internal_link" | "sitemap";
}

const ABOUT = /(?:^|\/)(about|about-us|درباره|درباره-ما)/i;
const CONTACT = /(?:^|\/)(contact|contact-us|تماس|تماس-با-ما)/i;

function normPath(pathname: string): string {
  const p = pathname.replace(/\/+$/, "") || "/";
  return p.length > 200 ? p.slice(0, 200) : p;
}

/** URL قابل fetch برای pathname یونیکد (بدون URI malformed) */
export function absolutePageUrl(origin: string, path: string): string {
  try {
    if (path === "/") return new URL("/", origin).href;
    const segments = path.split("/").filter(Boolean).map((seg) => {
      try {
        return encodeURIComponent(decodeURIComponent(seg));
      } catch {
        return encodeURIComponent(seg);
      }
    });
    return new URL(`/${segments.join("/")}`, origin).href;
  } catch {
    return origin.endsWith("/") ? `${origin}${path.replace(/^\//, "")}` : `${origin}${path.startsWith("/") ? path : `/${path}`}`;
  }
}

function roleForPath(path: string): SeoPagePick["role"] {
  if (path === "/" ) return "home";
  if (CONTACT.test(path)) return "contact";
  if (ABOUT.test(path)) return "about";
  const kind = classifyInternalPath(path);
  if (kind === "product") return "product";
  if (kind === "service") return "service";
  if (kind === "commercial") return "commercial";
  if (/(category|cat|دسته|mag)/i.test(path)) return "category";
  return "other";
}

function needBoost(path: string, titleHint: string, terms: string[]): number {
  if (!terms.length) return 0;
  const hay = `${path} ${titleHint}`.toLowerCase();
  let s = 0;
  for (const t of terms) {
    const q = t.trim().toLowerCase();
    if (q.length >= 3 && hay.includes(q)) s += 2;
  }
  return s;
}

/** تا maxPages (۵–۸ پیشنهادی) URL یکتا برای ممیزی On-page */
export function pickImportantPages(
  homeUrl: string,
  internalPaths: string[],
  input: Omit<SeoPagePickInput, "homeUrl"> = {},
): SeoPagePick[] {
  const maxPages = Math.min(8, Math.max(1, input.maxPages ?? 8));
  const terms = (input.needTerms ?? []).slice(0, 12);
  let host = "";
  try { host = new URL(homeUrl).hostname.replace(/^www\./, ""); } catch { return []; }

  const scored: SeoPagePick[] = [];
  const seen = new Set<string>();

  const add = (raw: string, source: SeoPagePick["source"], titleHint = "") => {
    let u: URL;
    try { u = new URL(raw, homeUrl); } catch { return; }
    if (u.hostname.replace(/^www\./, "") !== host) return;
    const path = normPath(u.pathname);
    const key = path;
    if (seen.has(key)) return;
    seen.add(key);
    const role = roleForPath(path);
    let score = role === "home" ? 100 : role === "product" || role === "service" ? 70 : role === "category" ? 55 : role === "contact" || role === "about" ? 45 : 30;
    if (source === "sitemap") score += 8;
    score += needBoost(path, titleHint, terms);
    scored.push({ url: absolutePageUrl(u.origin, path), path, role, score, source });
  };

  add(homeUrl, "home");
  for (const p of internalPaths) add(p, "internal_link");
  for (const s of (input.sitemapUrls ?? []).slice(0, 40)) add(s, "sitemap");

  scored.sort((a, b) => b.score - a.score);
  const out = scored.slice(0, maxPages);
  if (!out.some((x) => x.role === "home")) {
    out.unshift({ url: homeUrl, path: "/", role: "home", score: 100, source: "home" });
  }
  return out.slice(0, maxPages);
}

export function internalPathsFromLinkStats(stats: ParsedLinkStats): string[] {
  return [...stats.commercialPaths, ...stats.productPaths, ...stats.servicePaths].slice(0, 24);
}