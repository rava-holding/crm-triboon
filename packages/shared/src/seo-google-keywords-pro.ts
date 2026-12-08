/* کلمات هدفمند برای visibility — بدون جست‌وجوی عمومی تکراری */

import { extractCommercialKeywords } from "./seo-analysis";

const GENERIC = new Set([
  "خرید", "فروش", "قیمت", "بهترین", "ارزان", "تهران", "ایران", "نمایندگی", "شرکت", "مجموعه",
]);

export interface ProfessionalKeywordInput {
  name: string;
  domain: string;
  title?: string | null;
  siteText?: string | null;
  h1?: string[];
  /** عبارت‌های صریح از نیاز کشف */
  needPhrases?: string[];
  /** محصولات/خدمات ثبت‌شده */
  productLabels?: string[];
}

export interface ProfessionalKeywordPlan {
  keywords: string[];
  skippedGeneric: string[];
  sources: { need: number; catalog: number; site: number; brand: number };
}

function normalizePhrase(s: string): string {
  return s.replace(/\s+/g, " ").trim().slice(0, 80);
}

/** تا ۵ عبارت غیرتکراری و غیربیش‌ازحد عمومی */
export function buildProfessionalGoogleKeywords(input: ProfessionalKeywordInput): ProfessionalKeywordPlan {
  const fromSite = extractCommercialKeywords({
    name: input.name,
    domain: input.domain,
    title: input.title,
    siteText: input.siteText,
    h1: input.h1,
  });
  const out: string[] = [];
  const skippedGeneric: string[] = [];
  const sources = { need: 0, catalog: 0, site: 0, brand: 0 };

  const push = (raw: string, source: keyof typeof sources) => {
    const k = normalizePhrase(raw);
    if (k.length < 3) return;
    const low = k.toLowerCase();
    if (GENERIC.has(low) || out.some((x) => x.toLowerCase() === low)) {
      if (GENERIC.has(low)) skippedGeneric.push(k);
      return;
    }
    out.push(k);
    sources[source]++;
  };

  for (const p of (input.needPhrases ?? []).slice(0, 4)) push(p, "need");
  for (const p of (input.productLabels ?? []).slice(0, 4)) push(p, "catalog");
  for (const p of fromSite) push(p, p === input.domain.split(".")[0] ? "brand" : "site");

  return { keywords: out.slice(0, 5), skippedGeneric: [...new Set(skippedGeneric)], sources };
}