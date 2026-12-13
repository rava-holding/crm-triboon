import { normalizeDomain } from "@triboon/shared";
import { safeFetch, UnsafeUrlError } from "./safe-fetch";

const TTL_MS = 7 * 86_400_000;
const MAX_BYTES = 64_000;

type CacheHit = { body: Buffer; contentType: string; at: number };
const cache = new Map<string, CacheHit>();

const ICON_PATHS = ["/favicon.ico", "/favicon.png", "/apple-touch-icon.png"];

export function peekSiteFaviconCache(domain: string): CacheHit | null {
  const hit = cache.get(domain);
  if (!hit) return null;
  if (Date.now() - hit.at > TTL_MS) {
    cache.delete(domain);
    return null;
  }
  return hit;
}

export async function fetchSiteFavicon(domainRaw: string, signal?: AbortSignal): Promise<CacheHit | null> {
  const domain = normalizeDomain(domainRaw);
  if (!domain) return null;
  const cached = peekSiteFaviconCache(domain);
  if (cached) return cached;

  for (const path of ICON_PATHS) {
    const url = `https://${domain}${path}`;
    try {
      const res = await safeFetch(url, {
        timeoutMs: 6000,
        maxBytes: MAX_BYTES,
        accept: "image/*,*/*;q=0.8",
        signal,
        maxRedirects: 3,
        asBuffer: true,
      });
      const body = res.body;
      if (res.status >= 400 || !body?.length) continue;
      const ct = res.contentType?.split(";")[0]?.trim() ?? "image/x-icon";
      if (!/^image\//i.test(ct) && ct !== "image/x-icon" && !ct.includes("octet")) continue;
      const hit: CacheHit = { body, contentType: ct.startsWith("image/") ? ct : "image/x-icon", at: Date.now() };
      cache.set(domain, hit);
      if (cache.size > 2000) cache.delete(cache.keys().next().value!);
      return hit;
    } catch (e) {
      if (e instanceof UnsafeUrlError) return null;
    }
  }
  return null;
}