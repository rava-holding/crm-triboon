import { tehranIsoDate } from "./jalali";
/* ---------- قالب‌بندی عدد، پول و تاریخ برای نمایش ---------- */
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export const faNum = (v: number | string) =>
  String(v).replace(/[0-9]/g, (d) => FA_DIGITS[+d]);
export const toEnDigits = (s: string) =>
  s
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));

/** مبالغ همه‌جا تومان‌اند. */
export const fmtMoney = (n: number) =>
  faNum(Math.round(n).toLocaleString("en-US")).replace(/,/g, "٬");
export const fmtToman = (n: number) => `${fmtMoney(n)} تومان`;
export const fmtShort = (n: number) => {
  if (n >= 1_000_000_000)
    return `${faNum((n / 1_000_000_000).toLocaleString("en-US", { maximumFractionDigits: 2 })).replace(/,/g, "٬")} میلیارد تومان`;
  if (n >= 1_000_000)
    return `${faNum(Math.round(n / 1_000_000).toLocaleString("en-US")).replace(/,/g, "٬")} میلیون تومان`;
  return fmtToman(n);
};
/** فرمت زنده ورودی مبلغ: فقط رقم + جداکننده هزارگان فارسی */
export const fmtInput = (s: string) =>
  faNum(
    toEnDigits(s).replace(/[^0-9]/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  ).replace(/,/g, "٬");
/**
 * پیشنهاد مبلغ حین تایپ (الگوی دیوار): صفرهای آخر عدد تایپ‌شده کنار می‌رود و رقم‌های بامعنی در ۱۰^k ضرب می‌شود؛
 * پس «۱۵» و «۱۵۰۰۰۰۰» پیشنهاد یکسان دارند. فقط از ۱ هزار تا ۴۰۰ میلیارد تومان (چون ارزش نیاز کوچک‌تر از آن معنی ندارد).
 */
export const suggestAmounts = (n: number): number[] => {
  if (!Number.isFinite(n) || n <= 0) return [];
  const sig = Number(String(Math.round(n)).replace(/0+$/, "") || "0");
  if (!sig) return [];
  const out: number[] = [];
  for (let v = sig; v <= 400_000_000_000; v *= 10) if (v >= 1_000) out.push(v);
  return out;
};
/** مبلغ به حروف کوتاه با حداکثر دو رقم اعشار: ۱٫۲ میلیون تومان، ۲۵ هزار تومان. */
export const fmtAmountWords = (n: number): string => {
  const units: [number, string][] = [[1e9, "میلیارد"], [1e6, "میلیون"], [1e3, "هزار"]];
  for (const [u, w] of units) {
    if (n >= u) return `${faNum((Math.round((n / u) * 100) / 100).toString().replace(".", "٫"))} ${w} تومان`;
  }
  return fmtToman(n);
};
/** خواندن مبلغ تایپ‌شده (فارسی یا لاتین، با جداکننده) به عدد تومان. */
export const parseToman = (s: string) => {
  const digits = toEnDigits(s).replace(/[^0-9]/g, "");
  return digits ? Number(digits) : 0;
};

export const fmtDate = (d: Date) =>
  new Intl.DateTimeFormat("fa-IR", { day: "numeric", month: "long", timeZone: "Asia/Tehran" }).format(d);
export const fmtDateFull = (d: Date) => {
  const parts = new Intl.DateTimeFormat("fa-IR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Tehran" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")} ${get("year")}`;
};
export const fmtTime = (d: Date) =>
  new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" }).format(d);

/** اختلاف روز تقویمی (به وقت تهران) تا امروز؛ مستقل از منطقهٔ زمانی مرورگر. */
const dayDiff = (d: Date, now = new Date()) =>
  Math.round((Date.parse(`${tehranIsoDate(d)}T00:00:00Z`) - Date.parse(`${tehranIsoDate(now)}T00:00:00Z`)) / 86_400_000);

export const relDay = (d: Date | null) => {
  if (!d) return null;
  const diff = dayDiff(d);
  if (diff === 0) return "امروز";
  if (diff === 1) return "فردا";
  if (diff === -1) return "دیروز";
  if (diff < 0) return `${faNum(-diff)} روز عقب‌افتاده`;
  if (diff < 7) return `${faNum(diff)} روز دیگر`;
  return fmtDate(d);
};
/** زمان رویداد گذشته (تماس، پیام، فعالیت): «همین حالا»، «۵ دقیقه پیش»، «۳ ساعت پیش»، «دیروز»، «۴ روز پیش»، «۲ ماه پیش».
 *  برخلاف relDay هرگز «عقب‌افتاده» نمی‌گوید؛ آن فقط برای موعد پیگیری است. */
export const fmtAgo = (d: Date | string | null | undefined, now = new Date()): string | null => {
  if (!d) return null;
  // تاریخ بدون ساعت (مثل occurredOn) ظهر همان روز تهران فرض می‌شود و فقط با روز تقویمی سنجیده می‌شود
  const dateOnly = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const date = typeof d === "string" ? new Date(dateOnly ? `${d}T08:30:00Z` : d) : d;
  if (Number.isNaN(date.getTime())) return null;
  const days = -dayDiff(date, now);
  if (dateOnly) {
    if (days < 0) return relDay(date);
    if (days === 0) return "امروز";
  } else {
    const mins = Math.floor((now.getTime() - date.getTime()) / 60_000);
    if (mins < -1) return relDay(date);
    if (mins < 1) return "همین حالا";
    if (mins < 60) return `${faNum(mins)} دقیقه پیش`;
    if (days <= 0) return `${faNum(Math.floor(mins / 60))} ساعت پیش`;
  }
  if (days === 1) return "دیروز";
  if (days < 30) return `${faNum(days)} روز پیش`;
  if (days < 365) return `${faNum(Math.round(days / 30))} ماه پیش`;
  return `${faNum(Math.round(days / 365))} سال پیش`;
};
export const followUpTone = (d: Date | null): "overdue" | "today" | "later" | "none" => {
  if (!d) return "none";
  const diff = dayDiff(d);
  if (diff < 0) return "overdue";
  if (diff === 0) return "today";
  return "later";
};

/** موعد پیگیری با ساعت: «۲۰ دقیقهٔ دیگر»، «امروز ۱۴:۳۰»، «فردا»، «۳ ساعت عقب‌افتاده». ساعت پیش‌فرض ۱۰ صبح در روزهای بعد نمایش داده نمی‌شود. */
export const fmtFollowUp = (d: Date | null, now = new Date()): string | null => {
  if (!d) return null;
  const mins = Math.round((d.getTime() - now.getTime()) / 60_000);
  const day = dayDiff(d);
  const hhmm = fmtTime(d);
  if (day === 0) {
    if (mins <= -60) return `${faNum(Math.round(-mins / 60))} ساعت عقب‌افتاده`;
    if (mins < -1) return `${faNum(-mins)} دقیقه عقب‌افتاده`;
    if (mins <= 1) return "همین حالا";
    if (mins < 60) return `${faNum(mins)} دقیقهٔ دیگر`;
    return `امروز ${hhmm}`;
  }
  const base = relDay(d);
  return day > 0 && hhmm !== fmtTime(new Date(`${tehranIsoDate(d)}T06:30:00Z`)) ? `${base} ${hhmm}` : base;
};
