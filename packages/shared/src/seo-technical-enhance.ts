/* تحلیل تکنیکال تکمیلی — فقط HTML/متن/متاداده؛ بدون شبکه */

import type { SeoDataKind, SeoField } from "./seo-analysis";

/** همان شناسهٔ User-Agent در safeFetch */
export const TRIBOON_CRAWLER_UA = "Mozilla/5.0 (compatible; TriboonBarter/1.0)";
export const TRIBOON_CRAWLER_PRODUCT = "TriboonBarter";

export type RobotsFetchStatus = "available" | "missing" | "fetch_failed";
export type RedirectEvidenceStatus = "documented" | "unavailable";

export interface SeoTechnicalIssue {
  id: string;
  severity: "info" | "warn";
  message: string;
  source: "http" | "html" | "robots" | "sitemap";
}

export interface RedirectHopRecord {
  url: string;
  status: number;
}

export type SeoTechnicalEnhanceField = SeoField<SeoTechnicalEnhancePayload>;

export interface SeoTechnicalEnhancePayload {
  observedAt: string;
  requestedUrl: string;
  finalUrl: string;
  redirectHops: RedirectHopRecord[];
  redirectCount: number;
  redirectEvidence: RedirectEvidenceStatus;
  finalHttps: boolean | null;
  redirectLoop: boolean;
  redirectChainLong: boolean;
  robotsStatus: RobotsFetchStatus;
  canonicalDetail: SeoField<{
    hrefs: string[];
    crossDomain: boolean;
    invalidHrefs: string[];
    multiple: boolean;
  } | null>;
  robotsDetail: SeoField<{
    triboonAllowed: boolean;
    homePathAllowed: boolean;
    disallowRoot: boolean;
    sitemapUrls: string[];
    matchedUserAgents: string[];
    crawlerProduct: string;
    checkedPath: string;
  } | null>;
  sitemapDetail: SeoField<{
    probedUrl: string | null;
    httpSuccess: boolean;
    xmlLooksValid: boolean;
    hasUrlset: boolean;
    hasSitemapIndex: boolean;
    declaredOnly: boolean;
  } | null>;
  jsonLdDetail: SeoField<{
    blockCount: number;
    validCount: number;
    invalidCount: number;
    types: string[];
  } | null>;
  issues: SeoTechnicalIssue[];
}

const field = <T>(value: T, kind: SeoDataKind = "documented", note?: string): SeoField<T> => ({ value, kind, note });

const LONG_CHAIN_THRESHOLD = 3;

interface RobotsGroup {
  agents: string[];
  allow: string[];
  disallow: string[];
}

/** تطابق خط User-agent با محصول خزنده (RFC 9309 — بدون حروف بزرگ/کوچک) */
export function robotUserAgentMatches(agentLine: string, productToken: string): boolean {
  const agent = agentLine.trim().toLowerCase();
  if (!agent) return false;
  if (agent === "*") return true;
  const product = productToken.toLowerCase();
  const base = product.split("/")[0];
  return product === agent || product.startsWith(`${agent}/`) || agent === base;
}

/** طول نمادین UA برای انتخاب گروه (RFC: خاص‌ترین؛ * = کمترین اولویت) */
function userAgentSpecificity(agentLine: string): number {
  const t = agentLine.trim();
  if (!t || t === "*") return 0;
  return t.length;
}

export function pickRobotsGroup(groups: RobotsGroup[], productToken: string): RobotsGroup | null {
  const matching = groups.filter((g) => g.agents.some((a) => robotUserAgentMatches(a, productToken)));
  if (!matching.length) return null;
  const maxSpec = Math.max(...matching.flatMap((g) => g.agents.filter((a) => robotUserAgentMatches(a, productToken)).map(userAgentSpecificity)));
  const top = matching.filter((g) => g.agents.some((a) => robotUserAgentMatches(a, productToken) && userAgentSpecificity(a) === maxSpec));
  return mergeRobotsGroups(top);
}

/** ادغام قواعد همهٔ گروه‌های منطبق با همین سطح UA */
export function mergeRobotsGroups(groups: RobotsGroup[]): RobotsGroup {
  return {
    agents: [...new Set(groups.flatMap((g) => g.agents))],
    allow: groups.flatMap((g) => g.allow),
    disallow: groups.flatMap((g) => g.disallow),
  };
}

export function normalizeRobotsPath(urlPath: string): string {
  let p = (urlPath || "/").split("?")[0].split("#")[0];
  try { p = decodeURIComponent(p); } catch { /* نگه‌داشتن خام */ }
  if (!p.startsWith("/")) p = `/${p}`;
  return p;
}

function rulePathLength(rule: string): number {
  if (!rule) return 0;
  return rule.endsWith("$") ? Math.max(0, rule.length - 1) : rule.length;
}

/** تطابق مسیر با قاعدهٔ Allow/Disallow شامل * و پایان $ */
export function robotsPathRuleMatches(urlPath: string, rule: string): boolean {
  const path = normalizeRobotsPath(urlPath);
  if (rule === "") return true;
  let raw = rule;
  let endAnchor = false;
  if (raw.endsWith("$")) {
    endAnchor = true;
    raw = raw.slice(0, -1);
  }
  let re = "";
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === "*") re += ".*";
    else if (/[.+?^${}()|[\]\\]/.test(c)) re += `\\${c}`;
    else re += c;
  }
  const expr = endAnchor ? `^${re}$` : `^${re}`;
  return new RegExp(expr).test(path);
}

/** طولانی‌ترین تطابق؛ در تساوی Allow بر Disallow ارجح است (RFC 9309) */
export function isRobotsPathAllowed(urlPath: string, group: RobotsGroup | null): boolean {
  if (!group) return true;
  type Hit = { kind: "allow" | "disallow"; len: number };
  const hits: Hit[] = [];
  const norm = normalizeRobotsPath(urlPath);
  for (const r of group.disallow) {
    if (robotsPathRuleMatches(norm, r)) hits.push({ kind: "disallow", len: rulePathLength(r) });
  }
  for (const r of group.allow) {
    if (robotsPathRuleMatches(norm, r)) hits.push({ kind: "allow", len: rulePathLength(r) });
  }
  if (!hits.length) return true;
  const maxLen = Math.max(...hits.map((h) => h.len));
  const top = hits.filter((h) => h.len === maxLen);
  if (top.some((h) => h.kind === "allow")) return true;
  return !top.some((h) => h.kind === "disallow");
}

export function parseRobotsGroups(text: string): { groups: RobotsGroup[]; sitemapUrls: string[] } {
  const sitemapUrls: string[] = [];
  const groups: RobotsGroup[] = [];
  let cur: RobotsGroup = { agents: [], allow: [], disallow: [] };

  const flush = () => {
    if (cur.agents.length) groups.push(cur);
    cur = { agents: [], allow: [], disallow: [] };
  };

  for (const line of text.split(/\r?\n/)) {
    const l = line.replace(/#.*$/, "").trim();
    if (!l) continue;
    const m = l.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (cur.agents.length && (cur.allow.length || cur.disallow.length)) flush();
      cur.agents.push(val);
    } else if (key === "allow") cur.allow.push(val);
    else if (key === "disallow") cur.disallow.push(val);
    else if (key === "sitemap" && val.startsWith("http")) sitemapUrls.push(val.slice(0, 500));
  }
  if (cur.agents.length) flush();
  return { groups, sitemapUrls: sitemapUrls.slice(0, 5) };
}

export interface TriboonRobotsEvaluation {
  allowsAll: boolean;
  disallowRoot: boolean;
  sitemapUrls: string[];
  triboonAllowed: boolean;
  homePathAllowed: boolean;
  matchedUserAgents: string[];
  crawlerProduct: string;
  group: RobotsGroup | null;
  pathAllowed(path: string): boolean;
}

export function evaluateRobotsForCrawler(text: string, productToken = TRIBOON_CRAWLER_PRODUCT): TriboonRobotsEvaluation {
  const { groups, sitemapUrls } = parseRobotsGroups(text);
  const group = pickRobotsGroup(groups, productToken);
  const matchedUserAgents = group?.agents.filter((a) => robotUserAgentMatches(a, productToken)) ?? [];
  const homePathAllowed = isRobotsPathAllowed("/", group);
  const disallowRoot = group ? group.disallow.some((r) => robotsPathRuleMatches("/", r) && r === "/") && !group.allow.some((r) => robotsPathRuleMatches("/", r)) : false;
  return {
    allowsAll: homePathAllowed,
    disallowRoot: !homePathAllowed && disallowRoot,
    sitemapUrls,
    triboonAllowed: homePathAllowed,
    homePathAllowed,
    matchedUserAgents: [...new Set(matchedUserAgents)].slice(0, 8),
    crawlerProduct: productToken,
    group,
    pathAllowed: (path) => isRobotsPathAllowed(normalizeRobotsPath(path || "/"), group),
  };
}

/** سازگاری با نسخهٔ قبلی */
export function parseRobotsTxtForTriboon(text: string) {
  const e = evaluateRobotsForCrawler(text);
  return {
    allowsAll: e.allowsAll,
    disallowRoot: e.disallowRoot,
    sitemapUrls: e.sitemapUrls,
    triboonAllowed: e.triboonAllowed,
    matchedUserAgents: e.matchedUserAgents,
    homePathAllowed: e.homePathAllowed,
    pathAllowed: e.pathAllowed,
  };
}

const SENSITIVE_QUERY = /^(token|key|secret|password|passwd|auth|session|sid|sessionid|api[_-]?key|access[_-]?token|refresh[_-]?token|credential|code|sig|signature|jwt)$/i;

export function sanitizeEvidenceUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.username = "";
    u.password = "";
    for (const key of [...u.searchParams.keys()]) {
      if (SENSITIVE_QUERY.test(key)) u.searchParams.set(key, "[حذف‌شده]");
    }
    return u.toString().slice(0, 500);
  } catch {
    return raw.replace(/([?&])(token|key|secret|password|auth)=[^&]*/gi, "$1$2=[حذف‌شده]").slice(0, 500);
  }
}

export function classifySitemapXml(text: string): { hasUrlset: boolean; hasSitemapIndex: boolean; basicValid: boolean } {
  const head = text.slice(0, 8000);
  const hasUrlset = /<urlset\b/i.test(head);
  const hasSitemapIndex = /<sitemapindex\b/i.test(head);
  const basicValid = (hasUrlset || hasSitemapIndex) && (/<\?xml/i.test(head) || /xmlns/i.test(head));
  return { hasUrlset, hasSitemapIndex, basicValid };
}

export function extractCanonicalHrefs(html: string): string[] {
  const chunk = html.slice(0, 120_000);
  const hrefs: string[] = [];
  const re = /<link[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(chunk)) && hrefs.length < 10) {
    const tag = m[0];
    if (!/rel\s*=\s*["'][^"']*canonical/i.test(tag)) continue;
    const href = tag.match(/href\s*=\s*["']([^"']+)["']/i)?.[1]?.trim();
    if (href) hrefs.push(href.slice(0, 500));
  }
  return hrefs;
}

type CanonicalDetail = {
  hrefs: string[];
  crossDomain: boolean;
  invalidHrefs: string[];
  multiple: boolean;
};

export function analyzeCanonicalTags(html: string, pageUrl: string): SeoField<CanonicalDetail | null> {
  const hrefs = extractCanonicalHrefs(html);
  if (!hrefs.length) {
    return field<CanonicalDetail | null>(null, "documented", "برچسب canonical در HTML یافت نشد (بررسی انجام شد)");
  }
  let pageHost = "";
  try { pageHost = new URL(pageUrl).hostname.replace(/^www\./, ""); } catch { /* */ }
  const invalidHrefs: string[] = [];
  let crossDomain = false;
  for (const h of hrefs) {
    try {
      const u = new URL(h, pageUrl);
      const hst = u.hostname.replace(/^www\./, "");
      if (pageHost && hst && hst !== pageHost && !pageHost.endsWith(`.${hst}`) && !hst.endsWith(`.${pageHost}`)) crossDomain = true;
    } catch {
      invalidHrefs.push(h);
    }
  }
  const note = crossDomain
    ? "canonical بین‌دامنه‌ای دیده شد؛ لزوماً خطا نیست و نیاز به بررسی دستی دارد"
    : hrefs.length > 1
      ? "چند برچسب canonical در صفحه"
      : undefined;
  return field({ hrefs, crossDomain, invalidHrefs, multiple: hrefs.length > 1 }, "documented", note);
}

export function analyzeJsonLdBlocks(html: string): SeoField<{
  blockCount: number;
  validCount: number;
  invalidCount: number;
  types: string[];
}> {
  const chunk = html.slice(0, 400_000);
  const lower = chunk.toLowerCase();
  const types = new Set<string>();
  let blockCount = 0;
  let validCount = 0;
  let invalidCount = 0;
  let i = 0;
  while (blockCount < 20) {
    const at = lower.indexOf('type="application/ld+json"', i);
    if (at === -1) break;
    const gt = chunk.indexOf(">", at);
    if (gt === -1) break;
    const close = lower.indexOf("</script", gt);
    if (close === -1) break;
    const inner = chunk.slice(gt + 1, close).trim();
    i = close + 9;
    blockCount++;
    if (!inner) { invalidCount++; continue; }
    try {
      const data = JSON.parse(inner) as unknown;
      validCount++;
      const collect = (node: unknown) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) { node.forEach(collect); return; }
        const o = node as Record<string, unknown>;
        if (typeof o["@type"] === "string") types.add(o["@type"]);
        else if (Array.isArray(o["@type"])) o["@type"].filter((x): x is string => typeof x === "string").forEach((t) => types.add(t));
        for (const v of Object.values(o)) if (v && typeof v === "object") collect(v);
      };
      collect(data);
    } catch {
      invalidCount++;
    }
  }
  return field(
    { blockCount, validCount, invalidCount, types: [...types].slice(0, 20) },
    "documented",
    blockCount ? undefined : "دادهٔ ساختاریافتهٔ JSON-LD در HTML دیده نشد",
  );
}

export interface BuildEnhanceInput {
  requestedUrl: string;
  finalUrl: string;
  finalStatus: number;
  redirectHops: RedirectHopRecord[];
  redirectLoop: boolean;
  redirectChainLong: boolean;
  redirectEvidence: RedirectEvidenceStatus;
  robotsText: string | null;
  robotsStatus: RobotsFetchStatus;
  robotsEval: TriboonRobotsEvaluation | null;
  sitemapProbedUrl: string | null;
  sitemapHttpSuccess: boolean;
  sitemapXmlLooksValid: boolean;
  sitemapHasUrlset: boolean;
  sitemapHasSitemapIndex: boolean;
  sitemapSkipped: boolean;
  html: string;
  /** ریدایرکت به مسیری که robots اجازه نمی‌دهد */
  redirectToDisallowedPath?: boolean;
}

export function buildSeoTechnicalEnhance(input: BuildEnhanceInput): SeoTechnicalEnhanceField {
  const issues: SeoTechnicalIssue[] = [];
  const observedAt = new Date().toISOString();
  let finalHttps: boolean | null = null;
  try { finalHttps = new URL(input.finalUrl).protocol === "https:"; } catch { finalHttps = null; }

  const redirectEvidence = input.redirectEvidence;
  const hops = input.redirectHops.map((h) => ({ url: sanitizeEvidenceUrl(h.url), status: h.status }));

  if (input.redirectToDisallowedPath) {
    issues.push({
      id: "redirect_robots_bypass",
      severity: "info",
      message: "پس از ریدایرکت، مسیر نهایی طبق robots.txt برای خزندهٔ تریبون مجاز نیست",
      source: "robots",
    });
  }

  if (redirectEvidence === "documented") {
    if (input.redirectLoop) {
      issues.push({ id: "redirect_loop", severity: "warn", message: "حلقهٔ ریدایرکت بین آدرس‌ها دیده شد", source: "http" });
    }
    if (input.redirectChainLong) {
      issues.push({ id: "redirect_long", severity: "info", message: `زنجیرهٔ ریدایرکت طولانی (${hops.length} پرش)`, source: "http" });
    }
    if (finalHttps === false) {
      issues.push({ id: "final_not_https", severity: "warn", message: "آدرس نهایی با HTTPS تمام نشد", source: "http" });
    }
  }

  const canonicalDetail = analyzeCanonicalTags(input.html, input.finalUrl);
  const cd = canonicalDetail.value;
  if (cd?.invalidHrefs.length) {
    issues.push({ id: "canonical_invalid", severity: "warn", message: "حداقل یک آدرس canonical نامعتبر است", source: "html" });
  }
  if (cd?.multiple) {
    issues.push({ id: "canonical_multiple", severity: "warn", message: "چند برچسب canonical هم‌زمان در صفحه", source: "html" });
  }
  if (cd?.crossDomain) {
    issues.push({ id: "canonical_cross", severity: "info", message: "canonical به دامنهٔ دیگری اشاره می‌کند (لزوماً خطا نیست)", source: "html" });
  }

  let robotsDetail: SeoTechnicalEnhancePayload["robotsDetail"] = field(null, "unavailable", "robots.txt بررسی نشد");
  if (input.robotsStatus === "fetch_failed") {
    robotsDetail = field(null, "unavailable", "خطای شبکه هنگام خواندن robots.txt؛ ممنوعیت خزیدن فرض نشده");
  } else if (input.robotsStatus === "missing") {
    robotsDetail = field(null, "documented", "فایل robots.txt نیست؛ طبق استاندارد همهٔ مسیرها مجاز فرض می‌شود");
  } else if (input.robotsEval) {
    const r = input.robotsEval;
    robotsDetail = field({
      triboonAllowed: r.homePathAllowed,
      homePathAllowed: r.homePathAllowed,
      disallowRoot: r.disallowRoot,
      sitemapUrls: r.sitemapUrls,
      matchedUserAgents: r.matchedUserAgents,
      crawlerProduct: r.crawlerProduct,
      checkedPath: "/",
    });
    if (!r.homePathAllowed) {
      issues.push({
        id: "robots_disallow_home",
        severity: "info",
        message: "طبق robots.txt خزندهٔ تریبون اجازهٔ دریافت صفحهٔ اصلی (/) را ندارد",
        source: "robots",
      });
    }
  }

  let sitemapDetail: SeoTechnicalEnhancePayload["sitemapDetail"];
  if (input.sitemapSkipped) {
    sitemapDetail = field(null, "unavailable", "به‌دلیل robots.txt درخواست بررسی نقشهٔ سایت انجام نشد");
  } else if (input.sitemapProbedUrl == null) {
    sitemapDetail = field(null, "unavailable", "مسیر نقشهٔ سایت مشخص نشد");
  } else {
    sitemapDetail = field({
      probedUrl: sanitizeEvidenceUrl(input.sitemapProbedUrl),
      httpSuccess: input.sitemapHttpSuccess,
      xmlLooksValid: input.sitemapXmlLooksValid,
      hasUrlset: input.sitemapHasUrlset,
      hasSitemapIndex: input.sitemapHasSitemapIndex,
      declaredOnly: false,
    });
    if (input.sitemapHttpSuccess && !input.sitemapXmlLooksValid) {
      issues.push({
        id: "sitemap_structure",
        severity: "info",
        message: "پاسخ HTTP موفق بود ولی ساختار نقشهٔ سایت شبیه urlset یا sitemapindex استاندارد نبود",
        source: "sitemap",
      });
    }
    if (!input.sitemapHttpSuccess && !input.sitemapSkipped) {
      issues.push({
        id: "sitemap_unreachable",
        severity: "info",
        message: "هیچ مسیر مجاز نقشهٔ سایت پاسخ موفق نداد (نتیجهٔ منفی مستند)",
        source: "sitemap",
      });
    }
  }

  const jsonLdDetail = analyzeJsonLdBlocks(input.html);
  const jl = jsonLdDetail.value;
  if (jl && jl.invalidCount > 0 && jl.blockCount > 0) {
    issues.push({
      id: "jsonld_invalid",
      severity: "warn",
      message: `${jl.invalidCount} بلوک دادهٔ ساختاریافته خراب است (قابل خواندن نبود)`,
      source: "html",
    });
  }

  const redirectCount = redirectEvidence === "documented" ? Math.max(0, hops.length - 1) : 0;

  return field({
    observedAt,
    requestedUrl: sanitizeEvidenceUrl(input.requestedUrl),
    finalUrl: sanitizeEvidenceUrl(input.finalUrl),
    redirectHops: hops.slice(0, 12),
    redirectCount,
    redirectEvidence,
    finalHttps,
    redirectLoop: redirectEvidence === "documented" ? input.redirectLoop : false,
    redirectChainLong: redirectEvidence === "documented" ? input.redirectChainLong : false,
    robotsStatus: input.robotsStatus,
    canonicalDetail,
    robotsDetail,
    sitemapDetail,
    jsonLdDetail,
    issues,
  });
}

export function redirectChainFlags(hops: RedirectHopRecord[]): { loop: boolean; long: boolean } {
  const seen = new Set<string>();
  let loop = false;
  for (const h of hops) {
    const key = h.url.replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) { loop = true; break; }
    seen.add(key);
  }
  const long = hops.length > LONG_CHAIN_THRESHOLD;
  return { loop, long };
}