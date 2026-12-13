import * as cheerio from "cheerio";
import { parsePublicUrl, safeFetch, UnsafeUrlError } from "../lib/safe-fetch";

export type SafeBoundedCrawlResult = {
  startUrl: string;
  fetched: number;
  urls: string[];
  error?: string;
};

/** خزش محدود هم‌دامنه فقط با safeFetch (بدون Crawlee SDK) — هر URL از همان گیت SSRF رد می‌شود. */
export async function safeBoundedCrawl(
  startUrl: string,
  opts: { maxPages: number; signal?: AbortSignal },
): Promise<SafeBoundedCrawlResult> {
  const max = Math.max(1, Math.min(20, Math.floor(opts.maxPages)));
  let origin: URL;
  try {
    origin = parsePublicUrl(startUrl);
  } catch (e) {
    const msg = e instanceof UnsafeUrlError ? e.message : "آدرس نامعتبر";
    return { startUrl, fetched: 0, urls: [], error: msg };
  }
  const seen = new Set<string>();
  const queue: string[] = [origin.href];
  const out: string[] = [];

  while (queue.length && out.length < max) {
    if (opts.signal?.aborted) break;
    const next = queue.shift()!;
    let u: URL;
    try {
      u = parsePublicUrl(next);
    } catch {
      continue;
    }
    if (u.origin !== origin.origin) continue;
    const norm = u.href.split("#")[0]!;
    if (seen.has(norm)) continue;
    seen.add(norm);
    const res = await safeFetch(norm, { signal: opts.signal });
    if (res.status < 200 || res.status >= 400 || !res.text) continue;
    out.push(norm);
    const $ = cheerio.load(res.text);
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href")?.trim();
      if (!href || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("javascript:")) return;
      try {
        const abs = new URL(href, norm);
        if (abs.origin !== origin.origin) return;
        const target = abs.href.split("#")[0]!;
        if (!seen.has(target)) queue.push(target);
      } catch {
        /* ignore bad href */
      }
    });
  }

  return { startUrl: origin.href, fetched: out.length, urls: out };
}