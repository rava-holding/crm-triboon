import { normalizeFa, squashKey } from "@triboon/shared";
import type { RequestForQuery } from "./queries";

/** نمای فوق‌العاده برای تنظیم پرامپت و عبارات مکمل؛ بدون تغییر امتیازدهی. */
export type NeedSearchProfile =
  | "goods"
  | "service"
  | "organizational"
  | "wholesale"
  | "manufacturer"
  | "specialized"
  | "general";

const SERVICE = /خدمات?|نصب|تعمیر|پشتیبانی|مشاور|آموزش|طراحی|اجرا|پیمانکاری|سرویس/u;
const WHOLESALE = /عمده|توزیع|بالک|b2b|پخش\s|عمده‌فروش|توزیع‌کننده/u;
const ORG = /سازمان|سازمانی|اداری|دفتری|شرکت|سازمان‌|B2B/u;
const MFG = /تولید|کارخانه|سازنده|تولیدکننده|ساخت/u;
const SPECIAL = /گواهینامه|استاندارد|فنی|تخصصی|پزشکی|صنعتی|خاص/u;

function corpus(req: RequestForQuery, purpose?: string | null): string {
  const bits = [
    req.title, req.description, req.product, req.category, purpose,
    ...(req.brief?.map((b) => `${b.question} ${b.answer}`) ?? []),
    ...(req.products ?? []).flatMap((p) => [p.name, ...p.keywords.slice(0, 4)]),
  ].filter((x): x is string => typeof x === "string" && !!x.trim());
  return normalizeFa(bits.join(" ")).toLowerCase();
}

/** نوع نیاز را از متن و brief حدس می‌زند (قاعده‌محور، بدون مدل). */
export function inferNeedSearchProfile(req: RequestForQuery, purpose?: string | null): NeedSearchProfile {
  const t = corpus(req, purpose);
  if (/گیفت?[ ‌]*کارت/u.test(req.title) && req.kind !== "service") return "goods";
  if (purpose === "service" || req.kind === "service" || /^(?:شرکت\s+|خدمات\s+)?(?:نصب|تعمیر|تعمیرات|پشتیبانی|مشاوره|طراحی|اجرای?|سرویس)\s/u.test(req.title.trim())) return "service";
  if (WHOLESALE.test(t) || ORG.test(t)) return /سازمان|سازمانی|اداری|شرکت/u.test(t) ? "organizational" : "wholesale";
  if (MFG.test(t) && !/فروشگاه|فروش\s/u.test(t)) return "manufacturer";
  if (req.kind !== "goods" && SERVICE.test(t)) return "service";
  if (SPECIAL.test(t) || (req.title.length > 45 && /\d/u.test(req.title))) return "specialized";
  if (req.product || (req.products?.length ?? 0) > 0) return "goods";
  return "general";
}

/** راهنمای کوتاه برای system prompt (انگلیسی تا مدل پایدار بماند). */
export function strategyHintForPrompt(profile: NeedSearchProfile): string {
  switch (profile) {
    case "manufacturer": return "Prioritize manufacturers or brand owners with their own site; wholesale-only marketplaces are out.";
    case "wholesale": return "Prefer wholesalers, distributors, or B2B suppliers that can fulfil volume orders.";
    case "organizational": return "Prefer vendors used to organisational or corporate orders (invoice, volume, repeat supply).";
    case "service": return "Find service providers or installers with a clear service scope matching the need (not product shops).";
    case "specialized": return "Match technical specs, brand, model, and constraints from the title and brief exactly.";
    case "goods": return "Find independent sellers of the concrete product; keep exact product meaning; balance phrases across manufacturers, wholesalers, organisational B2B, and specialised shops/dealers when plausible; do not drift to adjacent product families.";
    default: return "Find independent Iranian-facing suppliers; preserve exact need semantics; pick channels that fit, not a fixed template.";
  }
}

/** عبارات مکمل بدون دست‌کاری عبارت‌های کاربر (فقط افزودن در انتها). */
export function augmentQueriesForProfile(req: RequestForQuery, queries: string[], profile: NeedSearchProfile): string[] {
  if (!queries.length) return queries;
  const have = new Set(queries.map(squashKey));
  const extras: string[] = [];
  const add = (q: string) => {
    const k = squashKey(q);
    if (k.length < 2 || have.has(k)) return;
    have.add(k);
    extras.push(q.slice(0, 120));
  };
  const base = req.title.trim() || req.product?.trim();
  switch (profile) {
    case "manufacturer":
      if (base) {
        add(`تولیدکننده ${base}`);
        add(`عمده ${base}`);
        add(`${base} سازمانی`);
        add(`فروشگاه ${base}`);
      }
      break;
    case "wholesale":
      if (base) add(`عمده ${base}`);
      break;
    case "organizational":
      if (base) add(`${base} سازمانی`);
      break;
    case "service":
      if (base) add(`${base} خدمات`);
      break;
    case "goods":
    case "specialized":
      if (base) {
        add(`خرید عمده ${base}`);
        if (profile === "goods" && /^\S+ و \S+$/.test(base)) {
          add(`ست ${base}`);
          add(`قیمت ${base}`);
        } else {
          add(`واردکننده ${base}`);
          add(`تأمین‌کننده سازمانی ${base}`);
        }
        add(`فروشگاه تخصصی ${base}`);
        add(`${base} خرید سازمانی`);
      }
      break;
    default:
      break;
  }
  if (!extras.length) return queries;
  return [...queries, ...extras];
}