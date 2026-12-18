
import { normalizeDomain, normalizeFa, shouldRejectDiscoveryCandidate } from "@triboon/shared";
import { htmlLinks, htmlToPlainText, mainContentHtml, pageHeadings, safeFetch } from "../lib/safe-fetch";
import { isForeignDomain, isMarketplace, type FoundShop } from "./sources";
import { offerPageBrand } from "./storefront";
import { mapPool } from "./map-pool";
import { productSubject, isDirectoryHeading, isRelatedListing } from "./product-intent";

const unavailable = /فروخته شد|به فروش رسید|sold out|ناموجود|تمام شد|اتمام موجودی|موجود نیست|هیچ محصولی یافت نشد|out of stock/i;
const purchase = /افزودن به سبد|اضافه به سبد|خرید محصول|ثبت سفارش|سفارش آنلاین|موجود در انبار|استعلام قیمت|پرداخت درب منزل|add to cart|(?:تومان|ریال|﷼)\s*[0-9][0-9,.٬]{3,}|[0-9][0-9,.٬]{3,}\s*(?:تومان|ریال|﷼)/i;
const supplier = /تولید ?کننده|کارخانه|تولیدی |پخش عمده|توزیع کننده|وارد ?کننده|فروش عمده|سفارش ساخت/;
const inquiry = /درخواست پیش فاکتور|تماس با (?:بخش |واحد )?فروش|تماس بگیرید|سفارش|استعلام|۰۹[۰-۹]{9}|09\d{9}/;
const intermediary = /مقایسه قیمت (?:بین|در) فروشگاه|فروشگاه های گوناگون|ارزان ترین فروشنده|مشاهده فروشندگان|ثبت اگهی|ثبت آگهی|فروشگاه های عرضه کننده/;

// Bind price and availability to the same Product, including catalogue ItemLists.
function structuredOffer(need: string, html: string) {
  let unavailableMatch = false;
  for (const script of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const nodes = [JSON.parse(script[1]!)].flat().flatMap(n => n?.["@graph"] ?? n);
      for (const p of nodes.flatMap(n => n?.itemListElement ?? n).map(n => n?.item ?? n)) {
        if (p?.["@type"] !== "Product" || typeof p.name !== "string" || !isRelatedListing(need, p.name)) continue;
        for (const o of [p.offers].flat()) {
          if (/OutOfStock|SoldOut|Discontinued/i.test(o?.availability)) unavailableMatch = true;
          else if (Number(o?.price) > 0 || /InStock/i.test(o?.availability)) return true;
        }
      }
    } catch { /* malformed JSON-LD: continue with visible offers */ }
  }
  return unavailableMatch ? false : null;
}

export function offerProof(need: string, html: string, pageUrl?: string): string | null {
  const { heading, title } = pageHeadings(html);
  const main = mainContentHtml(html).replace(/<head\b[^>]*>[\s\S]*?<\/head>/i, "");
  const text = normalizeFa(htmlToPlainText(main, { max: 45000 }));
  if (intermediary.test(text)) return null;
  const header = heading || title || "";
  if (isDirectoryHeading(header)) return null;
  const related = isRelatedListing(need, header) || isRelatedListing(need, title ?? "");
  if (!related && /^(?:خرید |قیمت |فروش )?(?:پایه|روکش|محافظ|قاب|قطعات|لوازم جانبی)[ ‌]|راهنمای خرید|مقایسه|معرفی بهترین|تعمیر|لوازم جانبی|نقد و بررسی/.test(header)) return null;
  const structured = structuredOffer(need, html);
  if (structured === false || !text && !structured) return null;
  if (structured) return "پیشنهاد فروش در دادهٔ محصول";
  const parts = productSubject(need).split(" و ");
  const pair = parts.length === 2 && parts.every(p => p.length >= 2 && !/^\d/.test(p));
  const offered = new Set<string>();
  if (related && !unavailable.test(text.slice(0, 650)) && supplier.test((title ?? "") + " " + header + " " + text.slice(0, 650)) && inquiry.test(text))
    return "عرضه عمده یا تولید و مسیر استعلام";
  // A footer, generic shopping cart or an unrelated recommendation is not an offer.
  const blocks = main.split(/<\/(?:article|li|tr)>|<h[23]\b[^>]*>/i);
  for (const block of blocks.slice(0, 600)) {
    const row = normalizeFa(htmlToPlainText(block, { max: 8000 }));
    if (!row || !purchase.test(row)) continue;
    for (const m of row.matchAll(new RegExp(purchase.source, "ig"))) {
      const pos = m.index!;
      const near = row.slice(Math.max(0, pos - 150), pos + m[0].length + 30);
      if (unavailable.test(near)) continue;
      if (pair) {
        for (const part of parts) if (isRelatedListing(part, near)) offered.add(part);
        if (parts.every(p => offered.has(p))) return "برای هر دو کالا قیمت یا مسیر ثبت سفارش پیدا شد";
      }
      if (isRelatedListing(need, near)) return "محصول همراه قیمت یا مسیر ثبت سفارش";
    }
  }
  const catalogPage = !pageUrl || /^\/(?:home|shop|store|products|home\/shop)?\/?$/i.test(new URL(pageUrl).pathname);
  if (pair && (catalogPage || related) && !isDirectoryHeading(title ?? "") && !unavailable.test(text.slice(0, 400))) {
    // Manufacturers often have separate, unpriced catalogue links for each product.
    const labels = [...htmlLinks(main)].filter(l => {
      if (!/^(?:https?:|\/)/i.test(l.href) || /blog|news|article|magazine|tips|guide/i.test(l.href)) return false;
      try { return !pageUrl || normalizeDomain(new URL(l.href, pageUrl).href) === normalizeDomain(pageUrl); }
      catch { return false; }
    }).map(l => normalizeFa(htmlToPlainText(l.label)))
      .filter(l => l.length < 85 && !/چیست|راهنما|چگونه|بهترین|معرفی|نکات|تفاوت|مقایسه/.test(l));
    if (parts.every(p => labels.some(l => isRelatedListing(p, l))) &&
        /تولیدی|تولید ?کننده|طراحی و تولید|فروشگاه|فروش عمده|کارخانه/.test(text + " " + title) &&
        (inquiry.test(text) || purchase.test(text))) return "هر دو کالا در کاتالوگ با امکان سفارش یا استعلام";
  }
  return null;
}

// Follow at most one matching product link, never a cart action or a different host.
function productLink(need: string, html: string, base: string, domain: string) {
  for (const link of htmlLinks(mainContentHtml(html))) {
    try {
      const url = new URL(link.href, base);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
          normalizeDomain(url.href) !== domain || !/\/(?:products?|shop\/product)\/[^/]+/i.test(url.pathname) ||
          /cart|checkout|remove|delete|logout/i.test(url.href)) continue;
      url.hash = "";
      if (url.href === base || shouldRejectDiscoveryCandidate(domain, url.href)) continue;
      const label = htmlToPlainText(link.label).trim() || link.label.match(/alt=["']([^"']+)/i)?.[1] || "";
      if (isRelatedListing(need, label)) return url.href;
    } catch { /* malformed catalogue link */ }
  }
}

export function createOfferVerifier(need: string, signal: AbortSignal) {
  const waiting: (() => void)[] = [];
  let active = 0;
  async function limited(url: string, domain: string) {
    if (active >= 12) await new Promise<void>(resolve => waiting.push(resolve));
    else active++;
    try { if (!signal.aborted) return await inspect(url, domain); }
    finally {
      const wake = waiting.shift();
      if (wake) wake();
      else active--;
    }
  }
  const attempted = new Map<string, Set<string>>();
  const followed = new Map<string, string>();
  async function inspect(url: string, domain: string) {
    const r = await safeFetch(url, {
      timeoutMs: 7500, signal: AbortSignal.any([signal, AbortSignal.timeout(9500)]), maxBytes: 1_800_000,
    });
    if (r.status !== 200 || normalizeDomain(r.url) !== domain || shouldRejectDiscoveryCandidate(domain, r.url)) return;
    const proof = offerProof(need, r.text, r.url);
    const {heading, title} = pageHeadings(r.text);
    const brand = proof ? offerPageBrand(r.text, domain) : undefined;
    return { proof, brand, url:r.url, label:heading || title, next:proof ? undefined : productLink(need, r.text, r.url, domain) };
  }
  const cache = new Map<string, ReturnType<typeof inspect>>();
  function read(url: string, domain: string) {
    if (!cache.has(url)) cache.set(url, limited(url, domain).catch(() => undefined));
    return cache.get(url)!;
  }
  return async (shops: FoundShop[], onVerified?: (shop: FoundShop) => void) => {
    const accepted = new WeakSet<FoundShop>();
    const byDomain = new Map<string, FoundShop[]>();
    for (const shop of shops) {
      if (accepted.has(shop) || isMarketplace(shop.domain) || isForeignDomain(shop.domain) ||
          shouldRejectDiscoveryCandidate(shop.domain, shop.evidence)) continue;
      if (shop.source === "torob" || shop.source === "emalls") {
        if (isRelatedListing(need, shop.evidence)) accepted.add(shop);
        continue;
      }
      const group = byDomain.get(shop.domain) ?? [];
      group.push(shop);
      byDomain.set(shop.domain, group);
    }
    await mapPool(12, [...byDomain.values()], async group => {
      const domain = group[0]!.domain;
      const tried = attempted.get(domain) ?? new Set<string>();
      attempted.set(domain, tried);
      let candidate: FoundShop | undefined;
      const accept = (shop: FoundShop, result: Awaited<ReturnType<typeof inspect>>) => {
        if (!result?.proof) return false;
        shop.pageUrl = result.url;
        if (result.brand) shop.name = result.brand;
        const original = shop.evidence.replace(/«[^»]+»: */g, "").split(" · شاهد:")[0];
        const label = result.label && isRelatedListing(need, result.label) ? result.label : original || result.label || shop.domain;
        // Include the verified product in the evidence sent to the relevance gate.
        // A generic homepage title alone can lose both catalogue matches.
        shop.evidence = `${label.slice(0, 140)} · شاهد: ${productSubject(need)} · ${result.proof}`;
        accepted.add(shop);
        onVerified?.(shop);
        return true;
      };
      for (const shop of group) {
        if (signal.aborted) return;
        const url = shop.pageUrl || `https://${domain}/`;
        if ((!tried.has(url) && tried.size >= 2 && followed.get(domain) !== url) ||
            normalizeDomain(url) !== domain || shouldRejectDiscoveryCandidate(domain, url)) continue;
        tried.add(url);
        const result = await read(url, domain);
        if (accept(shop, result)) return;
        if (result?.next && !followed.has(domain)) followed.set(domain, result.next);
        if (result?.next && result.next === followed.get(domain)) candidate ??= shop;
      }
      const next = followed.get(domain);
      if (candidate && next && !signal.aborted) accept(candidate, await read(next, domain));
    });
    return shops.filter(s => accepted.has(s));
  };
}
