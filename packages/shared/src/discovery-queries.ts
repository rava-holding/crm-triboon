import { normalizeFa, squashKey } from "./normalize";

export const DISCOVERY_MAX_QUERIES = 50;
export const DISCOVERY_DEFAULT_QUERY_COUNT = 7;

export type QueryDimension = "product" | "manufacturer" | "wholesale" | "organizational" | "service" | "supplier" | "general";

const MFG = /تولیدکننده|کارخانه|سازنده|تولید\s|ساخت\s|factory/i;
const WHOLE = /عمده|پخش|توزیع|b2b|عمده‌فروش|توزیع‌کننده/i;
const ORG = /سازمان|سازمانی|شرکت‌ها|قراردادی/i;
const SVC = /خدمات|نصب|تعمیر|راه‌اندازی|پیمانکار|اجرا|پشتیبانی/i;
const SUP = /تأمین|تامین|تامین‌کننده|تأمین‌کننده/i;
const SHOP = /فروشگاه|فروش\s|نمایندگی|retail/i;

export function classifyQueryDimension(q: string): QueryDimension {
  const t = normalizeFa(q);
  if (MFG.test(t)) return "manufacturer";
  if (WHOLE.test(t)) return "wholesale";
  if (SVC.test(t)) return "service";
  if (ORG.test(t)) return "organizational";
  if (SHOP.test(t) || SUP.test(t)) return "supplier";
  return "product";
}

/** کانال کشف برای چرخش عبارت‌های تکمیلی (تولید / عمده / سازمانی / فروشگاه) */
export type QueryDiscoveryChannel = "manufacturer" | "wholesale" | "organizational" | "shop";

const QUERY_CHANNELS: QueryDiscoveryChannel[] = ["manufacturer", "wholesale", "organizational", "shop"];

export function queryDiscoveryChannel(q: string): QueryDiscoveryChannel | null {
  const d = classifyQueryDimension(q);
  if (d === "manufacturer") return "manufacturer";
  if (d === "wholesale") return "wholesale";
  if (d === "organizational") return "organizational";
  if (d === "supplier") return "shop";
  return null;
}

/** کم‌نماینده‌ترین کانال در فهرست موجود — برای «ساخت با AI» یک عبارت از همان دسته ساخته می‌شود. */
export function pickNextQueryChannel(existing: readonly string[], attempt = 0): QueryDiscoveryChannel {
  const counts = new Map<QueryDiscoveryChannel, number>(QUERY_CHANNELS.map((c) => [c, 0]));
  for (const q of existing) {
    const ch = queryDiscoveryChannel(q);
    if (ch) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let best: QueryDiscoveryChannel = "wholesale";
  let min = Infinity;
  for (const ch of QUERY_CHANNELS) {
    const n = counts.get(ch) ?? 0;
    if (n < min) {
      min = n;
      best = ch;
    }
  }
  const baseIdx = Math.max(0, QUERY_CHANNELS.indexOf(best));
  const shift = ((attempt % QUERY_CHANNELS.length) + QUERY_CHANNELS.length) % QUERY_CHANNELS.length;
  return QUERY_CHANNELS[(baseIdx + shift) % QUERY_CHANNELS.length]!;
}

export const QUERY_CHANNEL_APPEND_HINT: Record<QueryDiscoveryChannel, string> = {
  manufacturer: "This phrase MUST target manufacturers, factories, or brand owners (تولیدکننده، کارخانه، سازنده) — not shops only.",
  wholesale: "This phrase MUST target wholesale, distribution, or bulk B2B (عمده، پخش، توزیع، عمده‌فروش).",
  organizational: "This phrase MUST target organisational or corporate procurement (خرید سازمانی، تأمین شرکت‌ها، پروژه ساختمانی، قرارداد سازمانی).",
  shop: "This phrase MUST target specialised shops, dealers, or retailers (فروشگاه تخصصی، نمایندگی فروش، فروشگاه اینترنتی تخصصی) — independent sellers, not generic marketplaces.",
};

export const QUERY_PHRASE_DIMENSION_MIX =
  "Across the full phrase list, balance discovery channels: manufacturers/factories, wholesalers/distributors (عمده/پخش), organisational B2B (سازمانی), and specialised shops or dealers (فروشگاه/فروش). Do NOT make every phrase manufacturer-only unless the need explicitly targets factories alone.";

export const dimensionLabelFa: Record<QueryDimension, string> = {
  product: "محصول",
  manufacturer: "تولیدکننده",
  wholesale: "عمده‌فروش",
  organizational: "سازمانی",
  service: "خدمات",
  supplier: "تأمین",
  general: "عمومی",
};

function words(q: string): Set<string> {
  return new Set(normalizeFa(q).split(" ").filter((w) => w.length > 1));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / new Set([...a, ...b]).size;
}

export function isNearDuplicatePhrase(a: string, b: string): boolean {
  const ka = squashKey(a);
  const kb = squashKey(b);
  if (ka === kb) return true;
  // A single digit can identify a different capacity, size or product model.
  if (ka.match(/\d+/g)?.join(",") !== kb.match(/\d+/g)?.join(",")) return false;
  const min = Math.min(ka.length, kb.length);
  const max = Math.max(ka.length, kb.length);
  if (classifyQueryDimension(a) !== classifyQueryDimension(b)) return false;
  if (min > 3 && (ka.includes(kb) || kb.includes(ka)) && min / max >= 0.82) return true;
  return jaccard(words(a), words(b)) >= 0.82;
}

export function cleanDiscoveryQueries(list: readonly string[], max = DISCOVERY_MAX_QUERIES): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const q = normalizeFa(String(raw)).slice(0, 120);
    if (q.length < 2) continue;
    if (out.some((x) => squashKey(x) === squashKey(q))) continue;
    if (out.some((x) => isNearDuplicatePhrase(q, x))) continue;
    out.push(q);
    if (out.length >= max) break;
  }
  return out;
}