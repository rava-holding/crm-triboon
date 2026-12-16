import { getCachedHomeHtml } from "./site";
import { fetchHtml } from "./site";

export interface SeoSessionPage {
  url: string;
  html: string;
  httpStatus: number;
  fetchMs: number;
  source: "cache_home" | "fetch" | "crawl";
}

const subpages = new Map<string, { at: number; page: SeoSessionPage }>();
const inflight = new Map<string, Promise<SeoSessionPage | null>>();
const SUB_TTL = 6 * 3600_000;

function pageKey(domain: string, url: string): string {
  try {
    const u = new URL(url);
    return `${domain}|${u.pathname.replace(/\/+$/, "") || "/"}`;
  } catch {
    return `${domain}|${url}`;
  }
}

export const clearSeoPageSession = () => {
  subpages.clear();
  inflight.clear();
};

/** HTML از خزش محدود یا fetch قبلی — جلوی fetch تکراری در ممیزی چندصفحه */
export function seedSeoSessionPage(domain: string, page: SeoSessionPage): void {
  const key = pageKey(domain, page.url);
  subpages.set(key, { at: Date.now(), page });
  if (subpages.size > 400) subpages.delete(subpages.keys().next().value!);
}

export function getSeoSessionHome(domain: string): SeoSessionPage | null {
  const c = getCachedHomeHtml(domain);
  if (!c) return null;
  return { url: c.url, html: c.html, httpStatus: c.status, fetchMs: c.fetchMs, source: "cache_home" };
}

/** یک fetch برای هر URL در session؛ صفحهٔ اصلی از کش site */
export async function fetchSeoSessionPage(
  domain: string,
  url: string,
  opts: { allowNetwork?: boolean; timeoutMs?: number } = {},
): Promise<SeoSessionPage | null> {
  const home = getSeoSessionHome(domain);
  if (home && home.url === url) return home;

  const key = pageKey(domain, url);
  const hit = subpages.get(key);
  if (hit && Date.now() - hit.at < SUB_TTL) return hit.page;

  const pending = inflight.get(key);
  if (pending) return pending;

  if (opts.allowNetwork === false) return null;

  const p = (async () => {
    const t0 = Date.now();
    let safeUrl = url;
    try {
      safeUrl = new URL(url).href;
    } catch {
      return null;
    }
    const page = await fetchHtml(safeUrl, { timeoutMs: opts.timeoutMs ?? 8000 }).catch(() => null);
    if (!page) return null;
    const row: SeoSessionPage = {
      url: page.url,
      html: page.html,
      httpStatus: 200,
      fetchMs: Date.now() - t0,
      source: "fetch",
    };
    subpages.set(key, { at: Date.now(), page: row });
    if (subpages.size > 400) subpages.delete(subpages.keys().next().value!);
    return row;
  })();

  inflight.set(key, p);
  try {
    return await p;
  } finally {
    inflight.delete(key);
  }
}

export function countSessionFetches(domain: string): number {
  let n = 0;
  for (const k of subpages.keys()) if (k.startsWith(`${domain}|`)) n++;
  return n;
}