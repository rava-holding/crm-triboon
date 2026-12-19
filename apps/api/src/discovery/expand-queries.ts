import { squashKey } from "@triboon/shared";
import { isRelatedListing } from "./product-intent";
import { cleanQueries, type RequestForQuery } from "./queries";

const BUY_PREFIX = /^خرید\s+/u;

/** عبارت ذخیره‌شدهٔ تک‌گانه و خیلی کلی «خرید …» را با عبارات مکمل از عنوان/محصول غنی می‌کند (بدون دست‌کاری query_gen). */
export function maybeExpandSavedBuyQueries(saved: string[], req: RequestForQuery): string[] {
  if (saved.length !== 1) return saved;
  const only = saved[0].trim();
  if (!BUY_PREFIX.test(only)) return saved;
  const core = squashKey(only.replace(BUY_PREFIX, "").trim());
  const extras: string[] = [];
  const push = (q: string | null | undefined) => {
    const t = q?.trim();
    if (!t || t === only || squashKey(t) === core) return;
    if (req.kind !== "service" && !isRelatedListing(req.title, t)) return;
    extras.push(t.slice(0, 120));
  };
  push(req.title);
  push(req.product);
  for (const p of req.products ?? []) {
    push(p.name);
    for (const k of p.keywords.slice(0, 2)) push(k);
  }
  const expanded = cleanQueries([only, ...extras]);
  return expanded.length > saved.length ? expanded : saved;
}