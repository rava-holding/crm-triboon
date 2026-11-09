import { htmlToPlainText, safeFetch } from "../lib/safe-fetch";
import { renderHtml } from "../lib/render";

/** HTML → متن (لینک‌ها نگه داشته می‌شوند تا نشانه‌هایی مثل اینماد/اینستاگرام دیده شوند). هزینهٔ خطی. */
export const htmlToText = (html: string) => htmlToPlainText(html, { keepLinks: true });

/** HTML یک صفحه با محافظ SSRF (بررسی IP هنگام اتصال)، ریدایرکت دستی و سقف حجم؛ شکست = null. */
export async function fetchHtml(raw: string, opts: { timeoutMs?: number } = {}): Promise<{ url: string; html: string } | null> {
  try {
    const res = await safeFetch(raw, { timeoutMs: opts.timeoutMs ?? 8000, maxBytes: 1_500_000, accept: "text/html", maxRedirects: 3 });
    if (res.status < 200 || res.status >= 300 || !/html|text/.test(res.contentType)) return null;
    return { url: res.url, html: res.text };
  } catch { return null; /* سایت در دسترس نیست یا آدرس مجاز نیست */ }
}

/** متنی کوتاه‌تر از این یعنی صفحه احتمالاً با JavaScript ساخته می‌شود و HTML ساده خالی بوده است. */
const THIN_TEXT = 400;
const CACHE_TTL = 24 * 3600_000;
const textCache = new Map<string, { at: number; text: string | null }>();

/** robots.txt: فقط «ممنوعیت کل سایت» برای همهٔ ربات‌ها (Disallow: /) رعایت می‌شود؛ هر خطایی یعنی مجاز. */
async function robotsAllows(domain: string): Promise<boolean> {
  try {
    const res = await safeFetch(`https://${domain}/robots.txt`, { timeoutMs: 4000, maxBytes: 100_000, accept: "text/plain", maxRedirects: 2 });
    if (res.status < 200 || res.status >= 300 || !/text\/plain/.test(res.contentType)) return true;
    let applies = false;
    for (const line of res.text.split(/\r?\n/)) {
      const l = line.replace(/#.*$/, "").trim();
      const m = l.match(/^([a-z-]+)\s*:\s*(.*)$/i);
      if (!m) continue;
      const key = m[1].toLowerCase(), val = m[2].trim();
      if (key === "user-agent") applies = val === "*" || /triboon/i.test(val);
      else if (applies && key === "disallow" && val === "/") return false;
    }
    return true;
  } catch { return true; }
}

/**
 * متن صفحهٔ اصلی یک سایت (برای معیارهای «نشانه در سایت» و کلیدواژه).
 * اول HTML ساده؛ اگر متن خیلی کم بود (سایت SPA)، با مرورگر بدون سر رندر می‌شود. نتیجه یک روز کش می‌شود.
 */
export async function fetchSiteText(domain: string, opts: { timeoutMs?: number } = {}): Promise<string | null> {
  const hit = textCache.get(domain);
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.text;
  let text: string | null = null;
  if (await robotsAllows(domain)) {
    const page = await fetchHtml(`https://${domain}/`, opts);
    text = page ? htmlToText(page.html).slice(0, 8000) : null;
    if (page && (text?.length ?? 0) < THIN_TEXT) {
      const rendered = await renderHtml(page.url);
      const rt = rendered ? htmlToText(rendered.html).slice(0, 8000) : null;
      if (rt && rt.length > (text?.length ?? 0)) text = rt;
    }
  }
  textCache.set(domain, { at: Date.now(), text });
  if (textCache.size > 500) textCache.delete(textCache.keys().next().value!);
  return text;
}

/** برای تست‌ها. */
export const clearSiteTextCache = () => textCache.clear();

/** چند سایت را با هم‌زمانی کم می‌خواند؛ نتیجه Map دامنه → متن. */
export async function fetchSites(domains: string[], concurrency = 4): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < domains.length; i += concurrency) {
    await Promise.all(domains.slice(i, i + concurrency).map(async (d) => { const t = await fetchSiteText(d); if (t) out.set(d, t); }));
  }
  return out;
}
