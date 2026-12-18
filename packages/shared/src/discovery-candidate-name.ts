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
  if (/^(?:www\.)?subgame\.ir$/i.test(domain) && name === domain) return "ساب‌گیم";
  const subject = title?.match(/·\s*شاهد:\s*([^·]+)/u)?.[1]?.trim();
  title = title?.split(/·\s*شاهد:/u)[0];
  const clean = (x: string) => x.normalize("NFKC").replace(/[【】«»]/g, "").trim();
  const valid = (x: string) =>
    !/^(?:مقایسه و انتخاب آسان|(?:تولید کننده )?یخچال(?: صنعتی| فروشگاهی)?|(?:فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند) [۰-۹0-9]{4})$/.test(x.replace(/[‌\s]+/g, " ")) && x.length >= 2 && x.length <= 42 && x.split(/\s+/).length <= 5 &&
    !/خرید|قیمت|فروش |آموزش|تحویل|راهنما|کاربرد|چیست|دانلود|ارزان|https?:|[?!؟]|\p{Extended_Pictographic}/u.test(x);
  const host = domain.replace(/^www\./i, "");
  const queries = new Set(
    [...(title ?? "").matchAll(/«([^»]+)»/g)].map((m) => clean(m[1]).replace(/:\s*$/u, "").toLowerCase()),
  );
  const usable = (raw: string) => {
    const text = clean(raw).replace(/:\s*$/u, "").trim();
    if (/^(?:صفحه اصلی|خانه|فروشگاه|فروشگاه اینترنتی|نام فروشگاه نامشخص)$/.test(text) ||
        (subject && text.replace(/[\s‌]/g, "") === subject.replace(/[\s‌]/g, ""))) return null;
    if (!text || text.toLowerCase() === host.toLowerCase() || text.toLowerCase() === domain.toLowerCase()) return null;
    if (/[«»]/.test(raw) || /:\s*$/u.test(raw.trim())) return null;
    if (queries.has(text.toLowerCase())) return null;
    if (!valid(text) || /[|【】]/.test(raw)) return null;
    return text;
  };
  const own = usable(name.replace(/\s*[:|–—-]\s*صفحه اصلی\s*$/u, ""));
  if (own) return own;
  const marked = (name.match(/【([^】]+)】\s*$/u) ?? (title ?? "").match(/【([^】]+)】\s*$/u))?.[1];
  if (marked) {
    const brand = usable(marked);
    if (brand) return brand;
  }
  for (const part of (title ?? "").split(/\s+[-|–—]\s+/).reverse()) {
    const brand = usable(part);
    if (brand) return brand;
  }
  return domain;
}

/** Only demote explicit editorial or comparison results. Never infer a seller from price alone. */
export function discoverySourceRole(name: string, evidence?: string | null) {
  const title = (name + " " + (evidence ?? "")).replace(/[‌\s]+/g, " ").replace(/ي/g, "ی");
  if (/افزودن به سبد|ثبت سفارش|فروش مستقیم|فروشگاه اینترنتی|تولید کننده|وارد کننده|پخش عمده/.test(title)) return "supplier";
  if (/مقایسه قیمت|مقایسه و انتخاب|لیست فروشندگان|فهرست فروشندگان|فروشندگان و قیمت|دایرکتوری/.test(title)) return "directory";
  if (/نقد و بررسی|بررسی ارزش خرید|آخرین اخبار|پایگاه خبری|خبرگزاری|راهنمای خرید|تحریریه/.test(title)) return "editorial";
  return "unknown";
}
