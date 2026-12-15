import { load } from "cheerio";
import { supplierBrand } from "@triboon/shared";
import { safeFetch } from "../lib/safe-fetch";

const persian = /[آ-غف-هویپچژگک]/u;
function brand(value: string, domain: string) {
  const name = value.normalize("NFKC").replace(/\s+/g, " ").trim()
    .replace(/^(?:لوگو(?:ی)? |درباره[‌ ]+(?:ما(?:$|[ :–-]+))?|معرفی )/u, "")
    .replace(/^فروشگاه (?:اینترنتی |آنلاین )?/, "").trim();
  if (!persian.test(name) || /^(ما|درباره|تماس با ما|صفحه اصلی|فروشگاه|سایت|خانه|لوگو)$|درباره|[.:|،@/]/u.test(name)) return;
  if (name !== domain && supplierBrand(name, domain) === name) return name;
}

export function aboutBrand(html: string, domain: string) {
  const $ = load(html);
  const names = [$('meta[property="og:site_name"]').attr("content")];
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    try {
      const data = JSON.parse($(script).text());
      for (const node of [data].flat().flatMap(x => x?.["@graph"] ?? x)) {
        if (["Organization", "WebSite", "Store", "OnlineStore"].includes(node?.["@type"]) && typeof node.name === "string") names.push(node.name);
      }
    } catch { /* malformed structured data */ }
  }
  names.push($('header img[alt*="لوگو"], img[class*="logo"]').first().attr("alt"));
  for (const text of [$("h1").first().text(), $("title").first().text()]) {
    if (/درباره/.test(text)) names.push(...text.split(/\s*[|–—:]+\s*|\s+-\s+/));
  }
  for (const value of names) {
    const found = value && brand(value, domain);
    if (found) return found;
  }
}

// One optional document per unknown host. Never create a company profile or follow links.
export async function resolveStorefrontNames(rows: { domain: string; name: string }[], signal: AbortSignal) {
  const pending = rows.values();
  await Promise.all(Array.from({ length: Math.min(5, rows.length) }, async () => {
    for (const row of pending) {
      if (signal.aborted) return;
      if (brand(row.name, row.domain) || !/^[a-z0-9.-]+$/i.test(row.domain)) continue;
      try {
        const page = await safeFetch(`https://${row.domain}/about-us/`, {
          signal, timeoutMs: 3000, maxBytes: 240_000, accept: "text/html", maxRedirects: 0,
        });
        if (page.status !== 200 || signal.aborted) continue;
        const name = aboutBrand(page.text, row.domain);
        if (name) row.name = name;
      } catch { /* Missing about pages must not interrupt discovery. */ }
    }
  }));
}
