import { htmlToPlainText, safeFetch } from "../lib/safe-fetch";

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

/** متن صفحهٔ اصلی یک سایت (برای معیارهای «نشانه در سایت» و کلیدواژه). */
export async function fetchSiteText(domain: string, opts: { timeoutMs?: number } = {}): Promise<string | null> {
  const page = await fetchHtml(`https://${domain}/`, opts);
  return page ? htmlToText(page.html).slice(0, 8000) : null;
}

/** چند سایت را با هم‌زمانی کم می‌خواند؛ نتیجه Map دامنه → متن. */
export async function fetchSites(domains: string[], concurrency = 4): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < domains.length; i += concurrency) {
    await Promise.all(domains.slice(i, i + concurrency).map(async (d) => { const t = await fetchSiteText(d); if (t) out.set(d, t); }));
  }
  return out;
}
