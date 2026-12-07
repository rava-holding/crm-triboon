/* بررسی سبک لینک داخلی خراب — منطق خالص بدون شبکه */

import type { SeoDataKind, SeoField } from "./seo-analysis";
import { registrableDomain } from "./seo";
import { sanitizeEvidenceUrl } from "./seo-technical-enhance";

export type BrokenLinkOutcome =
  | "healthy"
  | "broken"
  | "redirected"
  | "temporary_failure"
  | "restricted"
  | "unknown";

export interface BrokenLinkProbe {
  url: string;
  outcome: BrokenLinkOutcome;
  httpStatus: number | null;
  observedAt: string;
  note?: string;
}

export interface SeoBrokenLinkCheckPayload {
  sampledAt: string;
  checkedCount: number;
  confirmedBrokenCount: number;
  probes: BrokenLinkProbe[];
  /** فقط وضعیت broken قطعی — برای نمایش مشکل */
  confirmedBroken: BrokenLinkProbe[];
  sampleNote: string;
}

export type SeoBrokenLinkCheckField = SeoField<SeoBrokenLinkCheckPayload | null>;

export const BROKEN_LINK_MAX_PER_DOMAIN = 5;
export const BROKEN_LINK_CONCURRENCY = 2;
export const BROKEN_LINK_BUDGET_MS = 10_000;
export const BROKEN_LINK_CACHE_MS = 7 * 86_400_000;
export const BROKEN_LINK_MAX_BYTES = 32_768;
/** سقف کل درخواست HTTP شامل hopهای ریدایرکت در یک اجرای probe */
export const BROKEN_LINK_MAX_HTTP_OPS = 12;

const PRODUCT_PATH = /(?:^|\/)(product|products|shop|store|mag|catalog|category|cat|محصول|فروشگاه|فروشگاه-آنلاین|دسته)/i;
const SERVICE_PATH = /(?:^|\/)(service|services|solution|خدمات|خدمت|راهکار)/i;
const COMMERCIAL_PATH = /(?:^|\/)(pricing|price|buy|checkout|cart|خرید|قیمت|سفارش|تماس-با-ما|contact|about|درباره)/i;
const CONTACT_PATH = /(?:^|\/)(contact|contact-us|تماس|تماس-با-ما)/i;

const SKIP_PATH = /(?:^|\/)(logout|log-?out|sign-?out|login|sign-?in|register|signup|account|my-?account|profile|user|cart|checkout|payment|pay|wallet|admin|wp-admin|panel)(?:\/|$)/i;

const SENSITIVE_QUERY = /^(token|key|secret|password|passwd|auth|session|sid|sessionid|api[_-]?key|access[_-]?token|refresh[_-]?token|credential|code|sig|signature|jwt|oauth|reset)$/i;

const SENSITIVE_METHOD_HINT = /\bmethod\s*=\s*["']?post/i;

export function brokenLinkCacheFresh(sampledAt: string | undefined, now = Date.now()): boolean {
  if (!sampledAt) return false;
  const t = Date.parse(sampledAt);
  return Number.isFinite(t) && now - t < BROKEN_LINK_CACHE_MS;
}

/**
 * مسیر دستی مستقل آینده باید TTL ۷روزه را با `brokenLinkCacheFresh` بسنجد،
 * نه با early-return گزارش ۳۰روزهٔ `analyzeSeoInsights`.
 */
export function shouldRunStandaloneBrokenLinkRefresh(sampledAt: string | undefined, now = Date.now()): boolean {
  return !brokenLinkCacheFresh(sampledAt, now);
}

export function shouldSkipBrokenLinkTarget(rawHref: string, pageUrl: string): boolean {
  let u: URL;
  try { u = new URL(rawHref, pageUrl); } catch { return true; }
  if (!/^https?:$/.test(u.protocol)) return true;
  if (SKIP_PATH.test(decodeURIComponent(u.pathname))) return true;
  for (const k of u.searchParams.keys()) {
    if (SENSITIVE_QUERY.test(k)) return true;
  }
  if ([...u.searchParams.keys()].length > 8) return true;
  return false;
}

function linkPriority(pathname: string): number {
  const p = decodeURIComponent(pathname);
  if (PRODUCT_PATH.test(p)) return 40;
  if (SERVICE_PATH.test(p)) return 30;
  if (COMMERCIAL_PATH.test(p)) return 20;
  if (CONTACT_PATH.test(p)) return 25;
  return 10;
}

function normalizeInternalKey(u: URL): string {
  const path = u.pathname.replace(/\/+$/, "") || "/";
  return `${u.protocol}//${u.host.toLowerCase()}${path}`;
}

/** استخراج لینک داخلی از HTML صفحهٔ اصلی با اولویت‌بندی */
export function pickBrokenLinkCandidates(html: string, pageUrl: string, siteHost: string, max = BROKEN_LINK_MAX_PER_DOMAIN): string[] {
  const host = siteHost.replace(/^www\./, "").toLowerCase();
  const seen = new Set<string>();
  const scored: { url: string; score: number; order: number }[] = [];
  const lower = html.toLowerCase();
  let i = 0, n = 0, order = 0;
  while (n < 1500) {
    const at = lower.indexOf("<a", i);
    if (at === -1) break;
    const gt = lower.indexOf(">", at);
    if (gt === -1 || gt - at > 2000) { i = at + 2; continue; }
    const tag = html.slice(at, gt);
    if (SENSITIVE_METHOD_HINT.test(tag)) { i = gt + 1; n++; continue; }
    const href = tag.match(/href\s*=\s*["']([^"']{1,500})["']/i)?.[1];
    i = gt + 1; n++; order++;
    if (!href || /^(mailto|tel|javascript|#)/i.test(href.trim())) continue;
    if (shouldSkipBrokenLinkTarget(href, pageUrl)) continue;
    let u: URL;
    try { u = new URL(href, pageUrl); } catch { continue; }
    const h = u.hostname.replace(/^www\./, "").toLowerCase();
    if (h !== host) continue;
    const key = normalizeInternalKey(u);
    if (seen.has(key)) continue;
    seen.add(key);
    if (u.pathname === "/" || u.pathname === "") continue;
    const abs = u.toString();
    scored.push({ url: abs, score: linkPriority(u.pathname), order });
  }
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, max).map((s) => s.url);
}

export function classifyBrokenLinkHttp(input: {
  status: number;
  followedRedirect: boolean;
  redirectStopped: boolean;
  unsafeUrl: boolean;
  robotsBlocked: boolean;
  timedOut: boolean;
  networkError: boolean;
}): BrokenLinkOutcome {
  if (input.unsafeUrl) return "unknown";
  if (input.robotsBlocked) return "restricted";
  if (input.timedOut || input.networkError) return "temporary_failure";
  const s = input.status;
  if (s === 404 || s === 410) return "broken";
  if (s === 401 || s === 403) return "restricted";
  if (s === 429) return "temporary_failure";
  if (s >= 500 && s < 600) return "temporary_failure";
  if (s >= 200 && s < 300) {
    return input.followedRedirect ? "redirected" : "healthy";
  }
  if (input.redirectStopped && s >= 300 && s < 400) return "restricted";
  if (s >= 300 && s < 400) return "unknown";
  if (s <= 0) return "temporary_failure";
  return "unknown";
}

export function buildBrokenLinkCheckField(probes: BrokenLinkProbe[]): SeoBrokenLinkCheckField {
  const confirmedBroken = probes.filter((p) => p.outcome === "broken");
  const checkedCount = probes.length;
  const payload: SeoBrokenLinkCheckPayload = {
    sampledAt: new Date().toISOString(),
    checkedCount,
    confirmedBrokenCount: confirmedBroken.length,
    probes,
    confirmedBroken,
    sampleNote:
      "فقط حداکثر ۵ لینک داخلی از صفحهٔ اصلی (با اولویت محصول/خدمت/تماس) بررسی شد؛ صفر لینک خراب به‌معنی سالم بودن کل سایت نیست.",
  };
  const kind: SeoDataKind = checkedCount ? "documented" : "unavailable";
  return {
    value: payload,
    kind,
    note: checkedCount ? payload.sampleNote : "نمونهٔ لینکی برای بررسی یافت نشد یا بودجه/robots اجازه نداد",
  };
}

export function sanitizeBrokenLinkProbeUrl(raw: string): string {
  return sanitizeEvidenceUrl(raw);
}

/** نتیجهٔ قابل کش ۷روزه: حداقل یک پاسخ قطعی (غیر صرفاً موقت/نامشخص) */
export function brokenLinkResultPersistable(probes: BrokenLinkProbe[]): boolean {
  if (!probes.length) return false;
  return probes.some((p) => p.outcome === "healthy" || p.outcome === "broken" || p.outcome === "redirected" || p.outcome === "restricted");
}

export const BROKEN_LINK_MANUAL_MIN_INTERVAL_MS = 60_000;

export function normalizeBrokenLinkDomain(raw: string): string | null {
  const t = raw.trim().toLowerCase().replace(/^www\./, "");
  if (!t) return null;
  return registrableDomain(t) || null;
}

export function payloadToBrokenLinkCheckField(
  payload: SeoBrokenLinkCheckPayload | null,
  opts: { fromCache?: boolean; note?: string } = {},
): SeoBrokenLinkCheckField {
  if (!payload) {
    return { value: null, kind: "unavailable", note: opts.note ?? "هنوز بررسی نشده" };
  }
  const kind: SeoDataKind = payload.checkedCount ? "documented" : "unavailable";
  let note = opts.note;
  if (!note && opts.fromCache && brokenLinkCacheFresh(payload.sampledAt)) {
    note = "از کش معتبر (۷ روزه) — درخواست خارجی انجام نشد";
  }
  return { value: payload, kind, note };
}