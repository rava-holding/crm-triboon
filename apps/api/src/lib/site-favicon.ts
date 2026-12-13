import { normalizeDomain } from "@triboon/shared";
import { load } from "cheerio";
import { parsePublicUrl, safeFetch } from "./safe-fetch";

const TTL_MS = 7 * 86_400_000;
const MISS_TTL_MS = 10 * 60_000;
const MAX_BYTES = 64_000;

type CacheHit = { body: Buffer; contentType: string; at: number };
const cache = new Map<string, CacheHit>();
const misses = new Map<string, number>();

function remember<T>(entries: Map<string, T>, key: string, value: T) {
  entries.set(key, value);
  if (entries.size > 2000) entries.delete(entries.keys().next().value!);
}

export function peekSiteFaviconCache(domain: string): CacheHit | null {
  const hit = cache.get(domain);
  if (!hit) return null;
  if (Date.now() - hit.at > TTL_MS) {
    cache.delete(domain);
    return null;
  }
  return hit;
}

// Some sites reply to every unknown path with a 200 HTML page, even for favicon.ico.
function imageType(body: Buffer): string | null {
  if (body.length < 12 || body.length > MAX_BYTES) return null;
  const header = body.subarray(0, 12).toString("hex");
  if (header.startsWith("00000100") && body.readUInt16LE(4) > 0) return "image/x-icon";
  if (header.startsWith("89504e470d0a1a0a")) return "image/png";
  if (header.startsWith("ffd8ff")) return "image/jpeg";
  if (header.startsWith("47494638")) return "image/gif";
  if (header.startsWith("52494646") && header.endsWith("57454250")) return "image/webp";
  if (/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(body.subarray(0, 1024).toString())) return "image/svg+xml";
  return null;
}

function declaredIcons(html: string, pageUrl: string) {
  const $ = load(html);
  const icons = new Set<string>();
  const touch = new Set<string>();
  let base = pageUrl;
  const href = $("base[href]").first().attr("href");
  if (href) {
    try { base = parsePublicUrl(new URL(href, pageUrl).href).href; } catch { /* use page URL */ }
  }
  for (const link of $("link[rel][href]").toArray()) {
    const rel = ($(link).attr("rel") ?? "").toLowerCase().split(/\s+/);
    const target = rel.includes("icon") ? icons : rel.some((r) => /^apple-touch-icon(-precomposed)?$/.test(r)) ? touch : null;
    const url = $(link).attr("href")?.trim();
    if (!target || !url || url.length > 2048) continue;
    try {
      const parsed = parsePublicUrl(new URL(url, base).href);
      parsed.hash = "";
      target.add(parsed.href);
    } catch { /* ignore unsupported or non-public links */ }
  }
  return [...icons, ...touch];
}

export async function fetchSiteFavicon(domainRaw: string, signal?: AbortSignal): Promise<CacheHit | null> {
  const domain = normalizeDomain(domainRaw);
  if (!domain || signal?.aborted) return null;
  const cached = peekSiteFaviconCache(domain);
  if (cached) return cached;
  if ((misses.get(domain) ?? 0) > Date.now()) return null;

  const timeout = AbortSignal.timeout(10_000);
  const options = { timeoutMs: 3000, signal: signal ? AbortSignal.any([signal, timeout]) : timeout, maxRedirects: 3 };
  const tried = new Set<string>();
  const readIcon = async (url: string) => {
    if (options.signal.aborted || tried.has(url) || tried.size >= 5) return null;
    tried.add(url);
    try {
      const res = await safeFetch(url, { ...options, maxBytes: MAX_BYTES + 1, accept: "image/*", asBuffer: true });
      if (res.status !== 200 || !res.body) return null;
      const contentType = imageType(res.body);
      if (!contentType) return null;
      const hit = { body: res.body, contentType, at: Date.now() };
      remember(cache, domain, hit);
      return hit;
    } catch { return null; }
  };

  let root = `https://${domain}`;
  const standard = await readIcon(root + "/favicon.ico");
  if (standard) return standard;

  let declared: string[] = [];
  for (const host of [domain, "www." + domain]) {
    if (options.signal.aborted) break;
    try {
      const page = await safeFetch(`https://${host}/`, { ...options, maxBytes: 128_000, accept: "text/html" });
      if (page.status !== 200) continue;
      root = new URL(page.url).origin;
      declared = declaredIcons(page.text, page.url);
      break;
    } catch { /* try www or conventional paths */ }
  }
  const candidates = new Set([...declared, root + "/favicon.ico", root + "/favicon.png", root + "/apple-touch-icon.png"]);
  for (const url of candidates) {
    if (options.signal.aborted || tried.size >= 5) break;
    const hit = await readIcon(url);
    if (hit) return hit;
  }
  if (!signal?.aborted) remember(misses, domain, Date.now() + MISS_TTL_MS);
  return null;
}
