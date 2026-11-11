/* ---------- منطق خالص بررسی بک‌لینک/رپورتاژ (بدون شبکه؛ تست‌پذیر) ---------- */

/**
 * میزبان‌هایی که لینک‌شان نشانهٔ بودجهٔ تبلیغاتی یا اعتبار نیست: تجمیع‌گر/مقایسهٔ قیمت (به همهٔ فروشگاه‌ها لینک می‌دهند)،
 * بازارچه‌ها، شبکه‌های اجتماعی، موتورهای جست‌وجو و ابزارهای سئو/مرجع. نه لینک‌دهنده حساب می‌شوند نه رپورتاژ.
 */
export const NON_EDITORIAL_HOSTS: readonly string[] = [
  "torob.com", "emalls.ir", "digikala.com", "basalam.com", "divar.ir", "sheypoor.com", "snapp.ir", "zarebin.ir",
  "google.com", "bing.com", "yahoo.com", "duckduckgo.com", "yandex.com", "baidu.com",
  "instagram.com", "facebook.com", "twitter.com", "x.com", "linkedin.com", "pinterest.com", "tiktok.com", "reddit.com",
  "t.me", "telegram.me", "wa.me", "whatsapp.com", "eitaa.com", "rubika.ir", "sapp.ir", "bale.ai", "gap.im",
  "aparat.com", "youtube.com", "youtu.be", "wikipedia.org", "wikimedia.org", "github.com", "archive.org", "web.archive.org",
  "ahrefs.com", "semrush.com", "similarweb.com", "moz.com", "majestic.com", "alexa.com", "whois.com", "who.is",
  "yellowpages.ir", "irantvto.ir", "enamad.ir", "samandehi.ir", "trustseal.enamad.ir", "cloudflare.com",
];

const SECOND_LEVEL = new Set(["co", "com", "org", "net", "ac", "gov", "sch", "edu", "id", "ltd"]);

/** دامنهٔ ثبت‌شده: `blog.x.ir` و `x.ir` هر دو `x.ir`؛ `a.b.co.ir` ← `b.co.ir`. */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const sl = parts[parts.length - 2];
  return SECOND_LEVEL.has(sl) && parts[parts.length - 1].length === 2 ? parts.slice(-3).join(".") : parts.slice(-2).join(".");
}

const NON_EDITORIAL_SET = new Set(NON_EDITORIAL_HOSTS.map(registrableDomain));
/** میزبانی که نباید لینک‌دهندهٔ معنادار حساب شود (خود میزبان یا زیردامنه‌اش در فهرست باشد). */
export const isNonEditorialHost = (host: string): boolean => NON_EDITORIAL_SET.has(registrableDomain(host)) || NON_EDITORIAL_HOSTS.includes(host.toLowerCase());

export type LinkKind = "followed" | "nofollow" | "sponsored" | "ugc";
/** دسته‌بندی لینک از روی rel؛ sponsored قوی‌ترین (پولی)، بعد ugc، بعد nofollow؛ بدون این‌ها «دنبال‌شونده». */
export function classifyRel(rel: string | null | undefined): LinkKind {
  const tokens = new Set(String(rel ?? "").toLowerCase().split(/\s+/).filter(Boolean));
  if (tokens.has("sponsored")) return "sponsored";
  if (tokens.has("ugc")) return "ugc";
  if (tokens.has("nofollow")) return "nofollow";
  return "followed";
}

/**
 * نشانهٔ قوی رپورتاژ/محتوای پولی در خود صفحهٔ لینک‌دهنده: عنوان، تیتر، مسیر URL یا ابتدای متن مقاله.
 * «اسپانسر» یا «حمایت شده» تنها کافی نیست (برچسب تبلیغ منو و بنر هم همین را دارد).
 */
const STRONG_REPORTAGE = /رپورتاژ|advertorial|sponsored[\s-]*(post|content)|guest[\s-]*post|paid[\s-]*(post|article)|پست\s*مهمان|(محتوا|مطلب|مقاله)ی?\s*(حمایت|اسپانسر)\s*شده|مقاله\s*تبلیغاتی/i;
export function hasReportageSignal(parts: { title?: string | null; heading?: string | null; url?: string | null; articleText?: string | null }): boolean {
  let path = "";
  try { path = parts.url ? decodeURIComponent(new URL(parts.url).pathname) : ""; } catch { path = parts.url ?? ""; }
  return [parts.title, parts.heading, path, (parts.articleText ?? "").slice(0, 3000)].some((s) => !!s && STRONG_REPORTAGE.test(s));
}
