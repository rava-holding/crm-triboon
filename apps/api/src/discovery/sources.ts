import { normalizeDomain } from "@triboon/shared";

export interface FoundShop { name: string; city: string | null; domain: string; source: string; evidence: string }

const UA = "Mozilla/5.0 (compatible; TriboonBarter/1.0)";
const get = (url: string, ms = 15_000) => fetch(url, { headers: { "user-agent": UA, accept: "application/json,text/html" }, signal: AbortSignal.timeout(ms) });

/** اولین آدرس فروشگاه را از صفحهٔ «انتقال به سایت فروشگاه» ترب بیرون می‌کشد. */
export function shopDomainFromRedirectPage(html: string): string | null {
  const urls = html.match(/https?:\/\/[^\s"'<>\\]+/g) ?? [];
  for (const u of urls) {
    if (/torob\.com|w3\.org|google|gstatic|fonts|static/i.test(u)) continue;
    const d = normalizeDomain(u);
    if (d) return d;
  }
  return null;
}

interface TorobProduct { name1: string; more_info_url: string; is_adv?: boolean }
interface TorobShop { shop_name: string; shop_name2?: string; shop_id: number; page_url: string }

export async function searchTorob(query: string, opts: { products: number; shopsPerProduct: number }, log: (m: string) => void): Promise<FoundShop[]> {
  const res = await get(`https://api.torob.com/v4/base-product/search/?q=${encodeURIComponent(query)}&page=0&size=24`);
  if (!res.ok) throw new Error(`ترب پاسخ ${res.status} داد`);
  const search = (await res.json()) as { results?: TorobProduct[] };
  const products = (search.results ?? []).filter((p) => !p.is_adv && p.more_info_url).slice(0, opts.products);
  log(`ترب: ${products.length} محصول برای «${query}»`);
  const out: FoundShop[] = [];
  const seenShop = new Set<number>();
  for (const p of products) {
    const dr = await get(p.more_info_url).catch(() => null);
    if (!dr?.ok) continue;
    const details = (await dr.json()) as { products_info?: { result?: TorobShop[] } };
    const shops = (details.products_info?.result ?? []).filter((s) => !seenShop.has(s.shop_id)).slice(0, opts.shopsPerProduct);
    // تبدیل لینک ترب به دامنهٔ فروشگاه؛ هم‌زمانی کم و مؤدبانه
    for (let i = 0; i < shops.length; i += 4) {
      await Promise.all(shops.slice(i, i + 4).map(async (s) => {
        seenShop.add(s.shop_id);
        const page = await get(s.page_url, 10_000).then((r) => (r.ok ? r.text() : "")).catch(() => "");
        const domain = shopDomainFromRedirectPage(page);
        if (domain) out.push({ name: s.shop_name, city: s.shop_name2 ?? null, domain, source: "torob", evidence: p.name1 });
      }));
    }
  }
  return out;
}

/** منبع عمومی: صفحهٔ نتایج هر وب‌سایت (مثل ایمالز) را می‌گیرد و دامنه‌های بیرونی لینک‌ها را برمی‌گرداند. */
export async function searchGenericPage(urlTemplate: string, query: string, source: string, log: (m: string) => void): Promise<FoundShop[]> {
  const url = urlTemplate.replace("{q}", encodeURIComponent(query));
  const own = normalizeDomain(url);
  const res = await get(url);
  if (!res.ok) throw new Error(`${source} پاسخ ${res.status} داد`);
  const html = await res.text();
  const found = new Map<string, FoundShop>();
  for (const m of html.matchAll(/href=["'](https?:\/\/[^"']+)["']/gi)) {
    const d = normalizeDomain(m[1]);
    if (d && d !== own && !/google|instagram|telegram|aparat|twitter|facebook|youtube|linkedin|whatsapp|wa\.me/.test(d)) {
      if (!found.has(d)) found.set(d, { name: d, city: null, domain: d, source, evidence: query });
    }
  }
  log(`${source}: ${found.size} دامنه از صفحهٔ نتایج`);
  return [...found.values()].slice(0, 40);
}
