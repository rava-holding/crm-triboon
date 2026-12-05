import { normalizeFa, squashKey } from "./normalize";

export const DISCOVERY_MAX_QUERIES = 50;
export const DISCOVERY_DEFAULT_QUERY_COUNT = 7;

export type QueryDimension = "product" | "manufacturer" | "wholesale" | "organizational" | "service" | "supplier" | "general";

const MFG = /تولیدکننده|کارخانه|سازنده|تولید\s|ساخت\s|factory/i;
const WHOLE = /عمده|پخش|توزیع|b2b|عمده‌فروش|توزیع‌کننده/i;
const ORG = /سازمان|سازمانی|شرکت‌ها|قراردادی/i;
const SVC = /خدمات|نصب|تعمیر|راه‌اندازی|پیمانکار|اجرا|پشتیبانی/i;
const SUP = /تأمین|تامین|تامین‌کننده|تأمین‌کننده/i;

export function classifyQueryDimension(q: string): QueryDimension {
  const t = normalizeFa(q);
  if (MFG.test(t)) return "manufacturer";
  if (WHOLE.test(t)) return "wholesale";
  if (SVC.test(t)) return "service";
  if (ORG.test(t)) return "organizational";
  if (SUP.test(t)) return "supplier";
  return "product";
}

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