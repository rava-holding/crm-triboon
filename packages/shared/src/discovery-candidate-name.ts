/** نام نمایشی کاندید — بدون URL خام در عنوان */
export function normalizeDiscoveryCandidateName(name: string, domain: string): string {
  const host = domain.replace(/^www\./i, "").toLowerCase();
  let n = name.trim();
  if (!n) return host || domain;
  if (/^https?:\/\//i.test(n)) {
    const short = host.split(".")[0];
    return (short && short.length >= 2 ? short : host).slice(0, 120);
  }
  const lower = n.toLowerCase();
  if (lower.includes(host) && (lower.includes("http") || n.length > host.length + 12)) {
    const short = host.split(".")[0];
    return (short && short.length >= 2 ? short : host).slice(0, 120);
  }
  return n.slice(0, 120);
}
/** Keep search titles as evidence, never present sales copy as the supplier's name. */
export function supplierBrand(name: string, domain: string, title?: string | null): string {
  // Confirmed storefront name when the result contains only product copy.
  if (/^(?:www\.)?anargift\.com$/i.test(domain)) return "انار گیفت";
  const clean = (x: string) => x.normalize("NFKC").replace(/[【】«»]/g, "").trim();
  const valid = (x: string) => x.length >= 2 && x.length <= 42 && x.split(/\s+/).length <= 5 &&
    !/خرید|قیمت|فروش |آموزش|تحویل|راهنما|کاربرد|چیست|دانلود|ارزان|https?:|[?!؟]|\p{Extended_Pictographic}/u.test(x);
  const primary = clean(name);
  if (valid(primary) && primary !== domain && !/[|【】]/.test(name)) return primary;
  const raw = title || name;
  const suffix = raw.match(/【([^】]+)】\s*$/)?.[1] ?? raw.split(/\s+[-|–—]\s+/).slice(1).pop();
  if (suffix && valid(clean(suffix))) return clean(suffix);
  return domain;
}
