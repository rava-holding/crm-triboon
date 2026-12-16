/* تحلیل تکمیلی سئو (فاز ۱) — منطق خالص HTML/متن؛ بدون شبکه */

export type SeoDataKind = "documented" | "inferred" | "unavailable";

export interface SeoField<T> {
  value: T;
  kind: SeoDataKind;
  /** توضیح فارسی برای کاربر (محدودیت داده، منبع، …) */
  note?: string;
}

export interface SeoAnalysisHeadings {
  h1: string[];
  h2: string[];
  h3Count: number;
  /** فقط h1 نبود */
  missingH1: boolean;
  /** چند h1 */
  multipleH1: boolean;
}

export interface SeoAnalysisInternal {
  title: SeoField<string | null>;
  metaDescription: SeoField<string | null>;
  headings: SeoField<SeoAnalysisHeadings | null>;
  /** تعداد کلمات متن اصلی (تخمین از HTML) */
  wordCount: SeoField<number | null>;
  internalLinks: SeoField<number | null>;
  externalLinks: SeoField<number | null>;
  /** مسیرهای صفحات تجاری/محصول/خدمات از لینک‌های داخلی */
  commercialPaths: SeoField<string[]>;
  productPaths: SeoField<string[]>;
  servicePaths: SeoField<string[]>;
}

export interface SeoAnalysisTechnical {
  httpStatus: SeoField<number | null>;
  /** زمان دریافت HTML صفحهٔ اصلی (میلی‌ثانیه) — سرعت واقعی یا Core Web Vitals نیست */
  htmlFetchMs: SeoField<number | null>;
  robotsTxt: SeoField<{ allowsAll: boolean; disallowRoot: boolean; sitemapUrls: string[] } | null>;
  sitemap: SeoField<{ reachable: boolean; url: string | null } | null>;
  canonical: SeoField<string | null>;
  schemaTypes: SeoField<string[]>;
  mobileViewport: SeoField<boolean | null>;
  /** اتصال اختیاری PageSpeed در فاز بعد — فعلاً فقط آمادگی */
  pageSpeedReady: SeoField<boolean>;
  /** فاز ۱A — فقط وقتی پرچم «تحلیل تکنیکال تکمیلی» روشن است */
  technicalEnhance?: import("./seo-technical-enhance").SeoTechnicalEnhanceField;
  /** فاز ۱B — فقط وقتی پرچم «بررسی لینک خراب» روشن است */
  brokenLinkCheck?: import("./seo-broken-links").SeoBrokenLinkCheckField;
}

/** ranked = در SERP دیده شد؛ not_in_serp = جست‌وجو OK ولی در ۱۰ نتیجهٔ اول نبود؛ unchecked = جست‌وجو انجام نشد */
export type SeoKeywordOutcome = "ranked" | "not_in_serp" | "unchecked";

export interface SeoAnalysisGoogleKeyword {
  keyword: string;
  /** موقعیت مشاهده‌شده در همان جست‌وجو (۱ = اول)؛ null همراه not_in_serp یعنی نتیجهٔ منفی مستند */
  observedPosition: number | null;
  kind: "documented" | "unavailable";
  outcome: SeoKeywordOutcome;
  note: string;
}

export interface SeoAnalysisGoogle {
  keywords: SeoAnalysisGoogleKeyword[];
  organicTraffic: SeoField<null>;
}

export interface SeoAnalysisExternalItem {
  label: string;
  url?: string;
  kind: "documented" | "inferred";
}

export interface SeoAnalysisExternal {
  referringHosts: SeoField<number | null>;
  reportageHosts: SeoField<number | null>;
  followedHosts: SeoField<number | null>;
  documented: SeoAnalysisExternalItem[];
  inferred: SeoAnalysisExternalItem[];
  brandMention: SeoField<{ checked: boolean; note: string } | null>;
}

export interface SeoAnalysisTechnology {
  name: string;
  category: "analytics" | "ads" | "tag_manager" | "cms" | "other";
  kind: "documented" | "inferred";
}

export interface SeoAnalysisReport {
  status: "ok" | "partial" | "error";
  analyzedAt: string;
  reason?: string;
  internal: SeoAnalysisInternal;
  technical: SeoAnalysisTechnical;
  google: SeoAnalysisGoogle;
  external: SeoAnalysisExternal;
  technologies: SeoField<SeoAnalysisTechnology[]>;
  /** ممیزی On-page چندصفحه‌ای (اختیاری؛ فاز حرفه‌ای) */
  multiPage?: SeoField<import("./seo-multipage-audit").SeoMultiPageAudit | null>;
  /** وضعیت اجرای ابزارهای On-page (اختیاری — قرارداد API سازگار) */
  onPageProviders?: import("./onpage-providers").OnPageProviderRuns;
  onPageEnhance?: import("./onpage-providers").OnPageEnhancePayload;
  onPageScoreDetail?: import("./onpage-providers").OnPageScoreDetail;
}

const grabMeta = (html: string, name: string) => {
  const re = new RegExp(`<meta[^>]+(?:name|property)\\s*=\\s*["']${name}["'][^>]*content\\s*=\\s*["']([^"']{0,500})["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content\\s*=\\s*["']([^"']{0,500})["'][^>]*(?:name|property)\\s*=\\s*["']${name}["']`, "i");
  return (html.slice(0, 120_000).match(re)?.[1] ?? html.slice(0, 120_000).match(re2)?.[1] ?? "").trim() || null;
};

const grabTitle = (html: string) => html.slice(0, 80_000).match(/<title[^>]*>([\s\S]{0,400}?)<\/title>/i)?.[1]?.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300) ?? null;

function* headingTags(html: string, tag: string): Generator<string> {
  const lower = html.toLowerCase();
  const open = `<${tag}`;
  const close = `</${tag}`;
  let i = 0, n = 0;
  while (n < 50) {
    const at = lower.indexOf(open, i);
    if (at === -1) return;
    const gt = lower.indexOf(">", at);
    if (gt === -1 || gt - at > 200) { i = at + 2; continue; }
    const end = lower.indexOf(close, gt);
    if (end === -1) return;
    const inner = html.slice(gt + 1, end).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    if (inner) { yield inner; n++; }
    i = end + close.length;
  }
}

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

export interface ParsedLinkStats {
  internal: number;
  external: number;
  commercialPaths: string[];
  productPaths: string[];
  servicePaths: string[];
}

/** شمارش لینک‌های داخلی/خارجی و مسیرهای صفحات تجاری از HTML (بدون شبکه). */
export function analyzeInternalLinks(html: string, pageUrl: string): ParsedLinkStats {
  let host = "";
  try { host = new URL(pageUrl).hostname.replace(/^www\./, ""); } catch { return { internal: 0, external: 0, commercialPaths: [], productPaths: [], servicePaths: [] }; }
  const lower = html.toLowerCase();
  let internal = 0, external = 0;
  const commercial = new Set<string>(), product = new Set<string>(), service = new Set<string>();
  let i = 0, n = 0;
  while (n < 1500) {
    const at = lower.indexOf("<a", i);
    if (at === -1) break;
    const gt = lower.indexOf(">", at);
    if (gt === -1 || gt - at > 2000) { i = at + 2; continue; }
    const href = html.slice(at, gt).match(/href\s*=\s*["']([^"']{1,500})["']/i)?.[1];
    i = gt + 1; n++;
    if (!href || /^(mailto|tel|javascript|#)/i.test(href.trim())) continue;
    let u: URL;
    try { u = new URL(href, pageUrl); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    const h = u.hostname.replace(/^www\./, "");
    if (h === host) {
      internal++;
      const kind = classifyInternalPath(u.pathname);
      let path = u.pathname.replace(/\/+$/, "") || "/";
      try { path = decodeURIComponent(path); } catch { /* نگه‌داشتن خام */ }
      if (kind === "commercial") commercial.add(path);
      else if (kind === "product") product.add(path);
      else if (kind === "service") service.add(path);
    } else external++;
  }
  return {
    internal, external,
    commercialPaths: [...commercial].slice(0, 12),
    productPaths: [...product].slice(0, 12),
    servicePaths: [...service].slice(0, 12),
  };
}

export function parseInternalSeo(html: string, pageUrl: string): Omit<SeoAnalysisInternal, never> {
  const title = grabTitle(html);
  const metaDescription = grabMeta(html, "description");
  const h1 = [...headingTags(html, "h1")];
  const h2 = [...headingTags(html, "h2")];
  let h3Count = 0;
  for (const _ of headingTags(html, "h3")) { h3Count++; if (h3Count > 99) break; }
  const headings: SeoAnalysisHeadings = { h1, h2: h2.slice(0, 8), h3Count, missingH1: h1.length === 0, multipleH1: h1.length > 1 };
  const plain = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const wordCount = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  const links = analyzeInternalLinks(html, pageUrl);
  const field = <T>(value: T, kind: SeoDataKind = "documented", note?: string): SeoField<T> => ({ value, kind, note });
  return {
    title: field(title, "documented", title ? undefined : "عنوان در HTML صفحه یافت نشد (بررسی انجام شد)"),
    metaDescription: field(metaDescription, "documented", metaDescription ? undefined : "meta description در HTML یافت نشد (بررسی انجام شد)"),
    headings: field(headings, "documented"),
    wordCount: field(wordCount || null, wordCount ? "documented" : "unavailable"),
    internalLinks: field(links.internal, "documented"),
    externalLinks: field(links.external, "documented"),
    commercialPaths: field(links.commercialPaths, links.commercialPaths.length ? "documented" : "inferred", links.commercialPaths.length ? undefined : "مسیر تجاری مشخصی در لینک‌های داخلی دیده نشد"),
    productPaths: field(links.productPaths, links.productPaths.length ? "documented" : "inferred"),
    servicePaths: field(links.servicePaths, links.servicePaths.length ? "documented" : "inferred"),
  };
}

export function parseCanonical(html: string): string | null {
  const m = html.slice(0, 100_000).match(/<link[^>]+rel\s*=\s*["']canonical["'][^>]*href\s*=\s*["']([^"']+)["']/i)
    ?? html.slice(0, 100_000).match(/<link[^>]+href\s*=\s*["']([^"']+)["'][^>]*rel\s*=\s*["']canonical["']/i);
  return m?.[1]?.trim().slice(0, 500) ?? null;
}

export function parseSchemaTypes(html: string): string[] {
  const types = new Set<string>();
  const chunk = html.slice(0, 300_000);
  for (const m of chunk.matchAll(/["']@type["']\s*:\s*["']([^"']+)["']/gi)) types.add(m[1]);
  for (const m of chunk.matchAll(/itemtype\s*=\s*["']https?:\/\/schema\.org\/([^"']+)["']/gi)) types.add(m[1]);
  return [...types].slice(0, 20);
}

export function parseMobileViewport(html: string): boolean | null {
  const m = html.slice(0, 50_000).match(/<meta[^>]+name\s*=\s*["']viewport["'][^>]*>/i);
  if (!m) return false;
  return /width\s*=\s*device-width/i.test(m[0]);
}

export interface RobotsParse {
  allowsAll: boolean;
  disallowRoot: boolean;
  sitemapUrls: string[];
}

/** تجزیهٔ ساده robots.txt */
export function parseRobotsTxt(text: string): RobotsParse {
  let applies = false;
  let disallowRoot = false;
  const sitemapUrls: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const l = line.replace(/#.*$/, "").trim();
    if (!l) continue;
    const m = l.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === "user-agent") applies = val === "*" || /triboon/i.test(val);
    else if (key === "disallow" && applies && val === "/") disallowRoot = true;
    else if (key === "sitemap" && val.startsWith("http")) sitemapUrls.push(val.slice(0, 500));
  }
  return { allowsAll: !disallowRoot, disallowRoot, sitemapUrls: sitemapUrls.slice(0, 5) };
}

const TECH_PATTERNS: { re: RegExp; name: string; category: SeoAnalysisTechnology["category"] }[] = [
  { re: /googletagmanager\.com|gtm\.js/i, name: "Google Tag Manager", category: "tag_manager" },
  { re: /google-analytics\.com|gtag\(|G-[A-Z0-9]{6,}/i, name: "Google Analytics", category: "analytics" },
  { re: /connect\.facebook\.net\/.*fbevents|fbq\(/i, name: "Meta Pixel", category: "ads" },
  { re: /yektanet\.com|yn_analytics/i, name: "یکتانت", category: "ads" },
  { re: /mediaad\.org|media\.ad/i, name: "مدیااد", category: "ads" },
  { re: /clarity\.ms/i, name: "Microsoft Clarity", category: "analytics" },
  { re: /hotjar\.com/i, name: "Hotjar", category: "analytics" },
  { re: /wordpress|wp-content/i, name: "WordPress", category: "cms" },
  { re: /woocommerce/i, name: "WooCommerce", category: "cms" },
];

export function detectTechnologies(html: string): SeoAnalysisTechnology[] {
  const found: SeoAnalysisTechnology[] = [];
  const seen = new Set<string>();
  for (const { re, name, category } of TECH_PATTERNS) {
    if (re.test(html) && !seen.has(name)) { seen.add(name); found.push({ name, category, kind: "documented" }); }
  }
  return found;
}

const STOP = new Set(["و", "در", "از", "به", "با", "برای", "یا", "که", "این", "آن", "شرکت", "فروشگاه", "سایت", "گروه", "کالا", "محصولات", "خدمات", "انلاین", "آنلاین", "تهران", "ایران", "ltd", "co", "com", "ir"]);

/** تا ۵ کلمهٔ تجاری از نام، عنوان و متن — بدون AI */
export function extractCommercialKeywords(input: {
  name: string; domain: string; title?: string | null; siteText?: string | null; h1?: string[];
}): string[] {
  const blob = [input.name, input.title, ...(input.h1 ?? []), input.siteText?.slice(0, 2000)].filter(Boolean).join(" ");
  const words = blob.replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 3 && w.length <= 30 && !STOP.has(w.toLowerCase()));
  const freq = new Map<string, number>();
  for (const w of words) freq.set(w, (freq.get(w) ?? 0) + 1);
  const domainLabel = input.domain.split(".")[0]?.replace(/[-_]/g, " ").trim();
  const out: string[] = [];
  if (domainLabel && domainLabel.length >= 3 && domainLabel !== input.domain) out.push(domainLabel);
  const sorted = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w);
  for (const w of sorted) {
    if (out.length >= 5) break;
    if (!out.some((x) => x.toLowerCase() === w.toLowerCase())) out.push(w);
  }
  return out.slice(0, 5);
}

export function emptyGoogleSection(): SeoAnalysisGoogle {
  return {
    keywords: [],
    organicTraffic: { value: null, kind: "unavailable", note: "بدون منبع معتبر (Search Console یا آنالیتیکس) قابل تخمین نیست" },
  };
}

export function buildTechnicalSection(opts: {
  httpStatus: number | null;
  htmlFetchMs: number | null;
  robots: RobotsParse | null;
  sitemapReachable: boolean | null;
  sitemapUrl: string | null;
  canonical: string | null;
  schemaTypes: string[];
  mobileViewport: boolean | null;
  pageSpeedEnabledSetting: boolean;
}): SeoAnalysisTechnical {
  const field = <T>(value: T, kind: SeoDataKind = "documented", note?: string): SeoField<T> => ({ value, kind, note });
  return {
    httpStatus: field(opts.httpStatus, opts.httpStatus != null ? "documented" : "unavailable"),
    htmlFetchMs: field(opts.htmlFetchMs, opts.htmlFetchMs != null ? "documented" : "unavailable", "زمان دریافت HTML صفحهٔ اصلی؛ معادل Core Web Vitals یا سرعت واقعی تجربهٔ کاربر نیست"),
    robotsTxt: field(opts.robots, opts.robots ? "documented" : "unavailable", opts.robots ? undefined : "robots.txt خوانده نشد یا در دسترس نبود"),
    sitemap: field(
      opts.sitemapUrl != null ? { reachable: !!opts.sitemapReachable, url: opts.sitemapUrl } : null,
      opts.sitemapReachable === null ? "unavailable" : (opts.sitemapReachable ? "documented" : "documented"),
      opts.sitemapReachable === false ? "مسیر sitemap بررسی شد؛ پاسخ موفق نبود (نتیجهٔ منفی مستند)" : opts.sitemapReachable === null ? "sitemap بررسی نشد" : undefined,
    ),
    canonical: field(opts.canonical, "documented", opts.canonical ? undefined : "برچسب canonical در HTML یافت نشد (بررسی انجام شد)"),
    schemaTypes: field(opts.schemaTypes, "documented", opts.schemaTypes.length ? undefined : "نوع schema در HTML دیده نشد (بررسی انجام شد)"),
    mobileViewport: field(opts.mobileViewport, opts.mobileViewport != null ? "documented" : "unavailable"),
    pageSpeedReady: field(opts.pageSpeedEnabledSetting, "inferred", opts.pageSpeedEnabledSetting ? "اتصال PageSpeed در تنظیمات آماده است (فاز بعد)" : "اتصال PageSpeed هنوز فعال نشده"),
  };
}