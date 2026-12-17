import { normalizeFa, squashKey } from "@triboon/shared";
import type { RequestForQuery } from "./queries";
import { inferNeedSearchProfile, type NeedSearchProfile } from "./need-strategy";
import {
  classifyQueryDimension,
  dimensionLabelFa,
  isNearDuplicatePhrase,
  type QueryDimension,
} from "@triboon/shared";

export type { QueryDimension };
export { classifyQueryDimension, dimensionLabelFa, isNearDuplicatePhrase };

const DIM_ORDER: QueryDimension[] = ["product", "manufacturer", "wholesale", "organizational", "service", "supplier", "general"];

function productScore(q: string, req: Pick<RequestForQuery, "title" | "product">): number {
  const t = squashKey(q);
  const title = squashKey(req.title || "");
  const prod = squashKey(req.product || "");
  let s = classifyQueryDimension(q) === "product" ? 10 : 0;
  if (prod && t.includes(prod)) s += 8;
  if (title && (t.includes(title) || title.includes(t))) s += 5;
  if (q.length >= 4 && q.length <= 45) s += 2;
  if (/تولیدکننده|عمده|خدمات|کارخانه/.test(q)) s -= 4;
  return s;
}

export interface QueryUsagePlan {
  total: number;
  torob: number;
  emalls: number;
  google: number;
  reach: number;
  ai: number;
  torobPhrases: string[];
  emallsPhrases: string[];
  aiPhrases: string[];
  googlePhrases: number;
  reachPhrases: number;
}

export function pickMarketplaceQueries(queries: string[], req: Pick<RequestForQuery, "title" | "product">, cap = 2): string[] {
  if (!queries.length) return [];
  // Shopping engines search product names. Don't spend their limited slots on
  // commercial variations when the bare product is already in the plan.
  const title = squashKey(req.title);
  const hasTitle = title && queries.some(q => squashKey(q) === title);
  const names = queries.filter(q => {
      const key = squashKey(q);
      if (!hasTitle || key === title) return true;
      const stripped = normalizeFa(q).replace(/^(خرید عمده|خرید|تامین کننده سازمانی|تامین کننده|تامین عمده|فروشگاه تخصصی|فروش شرکتی|واردکننده|پخش عمده|عمده فروشی|تولیدکننده|کارخانه|قیمت)\s+/, "").replace(/ برای شرکت ها$/, "");
      return squashKey(stripped) !== title;
    });
  if (cap > 1 && names.length === 1 && queries.length > 1 && req.product && hasTitle && squashKey(req.product) !== title) {
    names.unshift(req.product);
  }
  const ranked = names
    .map((q, i) => ({ q, i, s: productScore(q, req) }))
    .sort((a, b) => b.s - a.s || a.i - b.i);
  const out: string[] = [];
  const seenDim = new Set<string>();
  for (const { q } of ranked) {
    if (out.length >= cap) break;
    const dim = classifyQueryDimension(q);
    const key = squashKey(q);
    if (out.some((x) => squashKey(x) === key)) continue;
    if (dim !== "product" && seenDim.has(dim) && out.length < cap) continue;
    out.push(q);
    seenDim.add(dim);
  }
  for (const { q } of ranked) {
    if (out.length >= cap) break;
    if (!out.some((x) => squashKey(x) === squashKey(q))) out.push(q);
  }
  return out.slice(0, cap);
}

export function pickAiSearchQueries(input: string[], cap = 8): string[] {
  const seen = new Set<string>();
  const queries = input.map((q) => q.trim()).filter((q) => {
    const key = squashKey(q);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (queries.length <= cap) return queries;
  const buckets = new Map<QueryDimension, string[]>();
  for (const q of queries) {
    const d = classifyQueryDimension(q);
    (buckets.get(d) ?? buckets.set(d, []).get(d)!).push(q);
  }
  const out: string[] = [];
  const used = new Set<string>();
  let round = 0;
  while (out.length < cap && round < cap * 2) {
    let added = false;
    for (const d of DIM_ORDER) {
      const list = buckets.get(d);
      if (!list?.length) continue;
      const q = list.shift()!;
      const k = squashKey(q);
      if (used.has(k)) continue;
      used.add(k);
      out.push(q);
      added = true;
      if (out.length >= cap) break;
    }
    if (!added) break;
    round++;
  }
  for (const q of queries) {
    if (out.length >= cap) break;
    const k = squashKey(q);
    if (!used.has(k)) { used.add(k); out.push(q); }
  }
  return out;
}

export function formatGoogleSearchPhrase(phrase: string, profile: NeedSearchProfile): string {
  const dim = classifyQueryDimension(phrase);
  if (dim === "manufacturer" || dim === "wholesale" || dim === "service" || dim === "supplier") return phrase;
  if (dim === "organizational") return phrase;
  if (dim === "product" && (profile === "goods" || profile === "general" || profile === "specialized")) {
    if (/^(?:خرید|قیمت|فروش|فروشگاه|نمایندگی|سفارش|استعلام|واردکننده|پخش|عرضه|فروشنده|لیست قیمت|بازرگانی|توزیع|مرکز|کارگاه)\s/u.test(phrase.trim())) return phrase;
    return `خرید ${phrase}`;
  }
  return phrase;
}

export function uniqueWebQueries(phrases: string[], profile: NeedSearchProfile): string[] {
  const seen = new Set<string>();
  return phrases.filter(q => {
    const key = squashKey(formatGoogleSearchPhrase(q, profile));
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function reachSearchPhrases(phrase: string, profile: NeedSearchProfile): string[] {
  const dim = classifyQueryDimension(phrase);
  const base = phrase.trim();
  const out: string[] = [];
  const add = (q: string) => {
    const t = normalizeFa(q).slice(0, 120);
    if (t.length < 2) return;
    if (!out.some((x) => squashKey(x) === squashKey(t))) out.push(t);
  };
  switch (dim) {
    case "manufacturer":
      add(/تولید|کارخانه|سازنده/i.test(base) ? base : `تولیدکننده ${base}`);
      break;
    case "wholesale":
      add(/عمده|پخش|توزیع/i.test(base) ? base : `عمده ${base}`);
      break;
    case "service":
      add(/خدمات|نصب|پیمانکار/i.test(base) ? base : `${base} خدمات`);
      if (profile === "service") add(`پیمانکار ${base}`);
      break;
    case "organizational":
      add(base);
      add(`${base} B2B`);
      break;
    default:
      add(base);
      if (profile === "goods" || profile === "general") add(`فروشگاه ${base}`);
      break;
  }
  return out.slice(0, 2);
}

export function flattenReachSearches(queries: string[], profile: NeedSearchProfile): string[] {
  const flat: string[] = [];
  for (const q of queries) for (const r of reachSearchPhrases(q, profile)) {
    if (!flat.some((x) => squashKey(x) === squashKey(r))) flat.push(r);
  }
  return flat;
}

export function buildQueryUsagePlan(queries: string[], webQueries: string[], req: Pick<RequestForQuery, "title" | "product" | "purpose">, flags: {
  torob?: boolean; emalls?: boolean; google?: boolean; reach?: boolean; ai?: boolean;
}): QueryUsagePlan {
  const profile = inferNeedSearchProfile(req as RequestForQuery, req.purpose);
  const mp = pickMarketplaceQueries(queries, req);
  const ai = pickAiSearchQueries(queries);
  const distinct = uniqueWebQueries(webQueries, profile);
  const reachList = flattenReachSearches(distinct, profile);
  return {
    total: queries.length,
    torob: flags.torob ? mp.length : 0,
    emalls: flags.emalls ? mp.length : 0,
    google: flags.google ? distinct.length : 0,
    reach: flags.reach ? reachList.length : 0,
    ai: flags.ai ? ai.length : 0,
    torobPhrases: flags.torob ? mp : [],
    emallsPhrases: flags.emalls ? mp : [],
    aiPhrases: flags.ai ? ai : [],
    googlePhrases: flags.google ? distinct.length : 0,
    reachPhrases: flags.reach ? reachList.length : 0,
  };
}