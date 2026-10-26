import { assertPublicUrl } from "../integrations/reach";

const strip = (html: string) =>
  html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>/gi, " $1 ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** متن صفحهٔ اصلی یک سایت (برای معیارهای «نشانه در سایت» و کلیدواژه). با محافظ SSRF؛ شکست = null. */
export async function fetchSiteText(domain: string, opts: { timeoutMs?: number } = {}): Promise<string | null> {
  try {
    let cur = await assertPublicUrl(`https://${domain}/`);
    for (let hop = 0; hop < 3; hop++) {
      const res = await fetch(cur, { redirect: "manual", signal: AbortSignal.timeout(opts.timeoutMs ?? 8000), headers: { "user-agent": "Mozilla/5.0 (compatible; TriboonBarter/1.0)", accept: "text/html" } });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { cur = await assertPublicUrl(new URL(res.headers.get("location")!, cur).toString()); continue; }
      if (!res.ok || !/html|text/.test(res.headers.get("content-type") ?? "")) return null;
      const buf = Buffer.from(await res.arrayBuffer()).subarray(0, 1.5 * 1024 * 1024).toString("utf8");
      return strip(buf).slice(0, 8000);
    }
  } catch { /* سایت در دسترس نیست یا آدرس مجاز نیست */ }
  return null;
}

/** چند سایت را با هم‌زمانی کم می‌خواند؛ نتیجه Map دامنه → متن. */
export async function fetchSites(domains: string[], concurrency = 4): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < domains.length; i += concurrency) {
    await Promise.all(domains.slice(i, i + concurrency).map(async (d) => { const t = await fetchSiteText(d); if (t) out.set(d, t); }));
  }
  return out;
}
