import { faNum } from "./format";

/* ---------- نرمال‌سازی دادهٔ ورودی (ETL و جست‌وجو) ---------- */

const AR_TO_FA: Record<string, string> = { "ي": "ی", "ك": "ک", "ۀ": "ه", "ة": "ه", "أ": "ا", "إ": "ا" };

/** یکسان‌سازی حروف عربی/فارسی، ارقام، نیم‌فاصله و فاصله‌های تکراری. */
export function normalizeFa(s: string): string {
  return s
    .replace(/[يكۀةأإ]/g, (c) => AR_TO_FA[c] ?? c)
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[‌‏‎]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** کلید مقایسهٔ نام: بدون فاصله و نیم‌فاصله، تا «اسپرسو ساز» با «اسپرسوساز» یکی شود. */
export const squashKey = (s: string) => normalizeFa(s).replace(/\s+/g, "").toLowerCase();

/** دامنهٔ یکتا از URL یا متن؛ اگر شبیه دامنه نباشد (مثلاً «روغن لادن») null. */
export function normalizeDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s || s === "-") return null;
  const host = s.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#\s]/)[0].replace(/\.$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host) ? host : null;
}

export type PhoneChannel = "tel" | "whatsapp" | "meet";

export interface NormalizedPhone {
  /** شمارهٔ نرمال (۰۹…، ۰۲۱…) یا null */
  phone: string | null;
  /** متن اصلی برای نمایش/بازبینی وقتی شماره نامعتبر است */
  raw: string | null;
  channel: PhoneChannel;
}

/**
 * شمارهٔ اکسل معمولاً float بدون صفر اول است (۹۱۲۷۵۳۶۹۲۷.۰).
 * ۱۰ رقمی (۹… موبایل، ۲۱… و سایر پیش‌شماره‌ها) → با ۰ کامل می‌شود. بقیه (۶، ۷، ۸ رقمی…) بدون پیش‌شمارهٔ معتبر
 * نامعتبر می‌مانند و متن اصلی برای بازبینی نگه داشته می‌شود.
 */
export function normalizePhone(value: unknown): NormalizedPhone {
  if (value === null || value === undefined) return { phone: null, raw: null, channel: "tel" };
  if (typeof value === "string") {
    const t = normalizeFa(value);
    if (!t || t === "-") return { phone: null, raw: null, channel: "tel" };
    if (/واتس/.test(t)) return { phone: null, raw: t, channel: "whatsapp" };
    if (/میت|meet/i.test(t)) return { phone: null, raw: t, channel: "meet" };
    const digits = t.replace(/\D/g, "");
    return digitsToPhone(digits, t);
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return digitsToPhone(String(Math.round(value)), String(Math.round(value)));
  }
  return { phone: null, raw: String(value), channel: "tel" };
}

function digitsToPhone(digits: string, raw: string): NormalizedPhone {
  let d = digits;
  if (d.startsWith("0098")) d = d.slice(4);
  else if (d.startsWith("98") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  const ok = d.length === 10 && /^[1-9]/.test(d);
  return { phone: ok ? `0${d}` : null, raw: ok ? null : raw, channel: "tel" };
}

/** نمایش شمارهٔ نرمال با ارقام فارسی: ۰۹۱۲ ۷۵۳ ۶۹۲۷ */
export function formatPhone(phone: string): string {
  const fa = (x: string) => x.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
  let out: string;
  if (/^09\d{9}$/.test(phone)) out = fa(`${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}`);
  else if (/^0\d{10}$/.test(phone)) out = fa(`${phone.slice(0, 3)} ${phone.slice(3)}`);
  else out = fa(phone);
  // داخل متن راست‌به‌چپ (فهرست‌ها، برچسب‌ها) ارقام شماره جابه‌جا نمایش داده می‌شد؛ ایزولهٔ چپ‌به‌راست ترتیب را ثابت نگه می‌دارد
  return `\u2066${out}\u2069`;
}

/** داخلی خط ثابت: فقط رقم (۱–۶). اگر متن نامعتبر باشد invalid. */
export function normalizePhoneExtension(value: string | null | undefined): { extension: string | null; invalid?: boolean } {
  if (!value?.trim()) return { extension: null };
  const digits = normalizeFa(value).replace(/\D/g, "");
  if (!digits || digits.length > 6) return { extension: null, invalid: true };
  return { extension: digits };
}

/** «داخلی ۱۰۰» برای نمایش */
export function formatPhoneExtension(ext: string): string {
  return `داخلی ${faNum(ext)}`;
}

/** شمارهٔ نرمال + داخلی اختیاری */
export function formatContactPhoneDisplay(opts: { phone: string; phoneExtension?: string | null }): string {
  const base = formatPhone(opts.phone);
  if (!opts.phoneExtension) return base;
  return `${base} · ${formatPhoneExtension(opts.phoneExtension)}`;
}

/** برچسب یک‌خطی مخاطب در combobox و پیگیری */
export function formatContactPickerLabel(c: {
  name: string | null;
  role?: string | null;
  attnName?: string | null;
  phone: string | null;
  phoneDisplay?: string | null;
  phoneExtension?: string | null;
}): string {
  const phonePart = c.phone
    ? (c.phoneDisplay ?? formatContactPhoneDisplay({ phone: c.phone, phoneExtension: c.phoneExtension }))
    : null;
  const titleParts = [c.name, c.attnName, c.role].filter(Boolean);
  const left = titleParts.length ? titleParts.join(" · ") : null;
  return [left, phonePart].filter(Boolean).join(" — ") || "بدون نام";
}

/* ---------- نتیجهٔ تماس ---------- */
export const CALL_OUTCOMES = [
  "no_answer", "unreachable", "talked", "sent_offer", "interested", "refused", "no_need", "unknown",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const OUTCOME_LABELS: Record<CallOutcome, string> = {
  no_answer: "پاسخگو نبودند",
  unreachable: "خاموش / در دسترس نیست",
  talked: "صحبت شد — پیگیری",
  sent_offer: "لیست/آفر ارسال شد",
  interested: "علاقه‌مند — مرحلهٔ بعد",
  refused: "عدم تمایل به تهاتر",
  no_need: "نیازی به تبلیغات ندارند",
  unknown: "نامشخص",
};

/** نتایجی که یعنی مخاطب پاسخ نداده است (برای نرخ پاسخ). */
export const UNANSWERED: readonly CallOutcome[] = ["no_answer", "unreachable"];

const RULES: [CallOutcome, RegExp][] = [
  ["unreachable", /خاموش|در دسترس نیست|خارج از دسترس/],
  ["no_answer", /پاسخگو نبود|پاسخ نداد|جواب نداد|صدا نمیومد|رد تماس|قطع کرد|برنداشت/],
  ["refused", /تهاتر نمی|نمیتون(ه|ن)? تهاتر|تمایلی (به|ب)? ?(همکاری|تهاتر)? ?نداشت|مایل به تهاتر نبود|اوکی نبود|فقط نقد|نقدی کار/],
  ["no_need", /نیازی (به|نداره|ندارن|نداشت)|تبلیغات (نمیخ|به هیچ)|به هیچ دردی|کار نمیکن/],
  ["interested", /علاقه|کمپین(ش| ?رو| ?ش رو)? (میبنده|ببنده|بسته|بستیم|بست)|اوکی بود|موافق/],
  ["sent_offer", /فرستادم|بفرستم|براش .*(میفرستم|فرستاده)|ارسال کردم|ایمیل کردم|لیست رو (هم )?فرست|آفر/],
];

/** نتیجهٔ تماس را از یادداشت آزاد حدس می‌زند. یادداشت خالی → unknown. */
export function classifyNote(note: string | null | undefined): CallOutcome {
  const t = normalizeFa(note ?? "");
  if (!t || t === "-") return "unknown";
  for (const [outcome, re] of RULES) if (re.test(t)) return outcome;
  return "talked";
}

/** شمارهٔ بین‌المللی بدون + (۰۹۱۲… → ۹۸۹۱۲…) برای لینک واتساپ و تلگرام. */
export const phoneIntl = (phone: string) => `98${phone.replace(/\D/g, "").replace(/^0/, "")}`;
export const whatsappLink = (phone: string) => `https://wa.me/${phoneIntl(phone)}`;
/** لینک شمارهٔ تلگرام؛ اگر آن شماره در تلگرام ثبت باشد، اپ یا نسخهٔ وب مستقیم گفتگو را باز می‌کند. */
export const telegramLink = (phone: string) => `https://t.me/+${phoneIntl(phone)}`;

/** فقط موبایل (۰۹…) واتساپ و تلگرام دارد؛ شمارهٔ ثابت (۰۲۱…) فقط تماس تلفنی. */
export const isMobilePhone = (phone: string) => /^09\d{9}$/.test(phone);

export const catalogKey = (name: string) => squashKey(name.replace(/[ً-ٟ]/gu, ""));

export function requestChoices(title: string): string[] {
  switch (catalogKey(title.replace(/^(?:خرید|تهیه|سفارش|تأمین|تامین)\s+/u, ""))) {
    case "گیفکارت":
    case "گیفتکارت": return ["اپل", "گوگل پلی", "استیم", "پلی استیشن", "ایکس باکس"].map((x) => `گیفت کارت ${x}`);
    case "مبل":
    case "مبلمان": return ["مبلمان اداری", "مبلمان خانگی", "مبلمان فضای باز", "مبلمان رستورانی"];
    case "حسابکاربری":
    case "اکانت": return ["اکانت هوش مصنوعی", "اکانت بازی", "اکانت نرم‌افزار", "اکانت پخش موسیقی"];
    case "لپتاپ": return ["لپ تاپ اداری", "لپ تاپ گیمینگ", "لپ تاپ استوک"];
    case "جعبه": return ["جعبه پیتزا", "جعبه مقوایی", "جعبه شیرینی", "جعبه هدیه"];
    default: return [];
  }
}
