import { newDate } from "date-fns-jalali";

/* ---------- تقویم شمسی و منطقهٔ زمانی تهران ----------
 * تاریخ‌های «روزی» (مثل تاریخ توافق) به شکل رشتهٔ میلادی ISO `YYYY-MM-DD` ذخیره می‌شوند
 * و تبدیل شمسی↔میلادی برای آن‌ها مستقل از منطقهٔ زمانی است.
 * لحظه‌ها (مثل زمان تماس) Date/timestamptz هستند و روز و ماهشان به وقت تهران حساب می‌شود.
 */

export const TEHRAN_TZ = "Asia/Tehran";

export interface JalaliDate { jy: number; jm: number; jd: number }

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

const tehranParts = (d: Date, calendar: "persian" | "gregory") => {
  const parts = new Intl.DateTimeFormat(`en-US-u-ca-${calendar}-nu-latn`, {
    timeZone: TEHRAN_TZ, year: "numeric", month: "numeric", day: "numeric",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { y: get("year"), m: get("month"), d: get("day") };
};

/** تاریخ شمسی یک لحظه به وقت تهران. */
export function toJalali(d: Date): JalaliDate {
  const p = tehranParts(d, "persian");
  return { jy: p.y, jm: p.m, jd: p.d };
}

/** روز میلادی (ISO) یک لحظه به وقت تهران. */
export function tehranIsoDate(d: Date): string {
  const p = tehranParts(d, "gregory");
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function isValidJalali({ jy, jm, jd }: JalaliDate): boolean {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return false;
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1) return false;
  return jd <= jalaliMonthLength(jy, jm);
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  // اسفند: ۳۰ روز در سال کبیسه
  const next = jalaliToIso({ jy: jy + 1, jm: 1, jd: 1 });
  const last = jalaliToIso({ jy, jm: 12, jd: 30 });
  return last === next ? 29 : 30;
}

/** شمسی → روز میلادی ISO. */
export function jalaliToIso({ jy, jm, jd }: JalaliDate): string {
  const d = newDate(jy, jm - 1, jd);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** روز میلادی ISO → شمسی. */
export function isoToJalali(iso: string): JalaliDate {
  const [y, m, d] = iso.split("-").map(Number);
  // ظهر UTC تا در هیچ منطقهٔ زمانی روز عوض نشود
  const p = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
    timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric",
  }).formatToParts(new Date(Date.UTC(y, m - 1, d, 12)));
  const get = (t: string) => Number(p.find((x) => x.type === t)!.value);
  return { jy: get("year"), jm: get("month"), jd: get("day") };
}

export const formatJalali = ({ jy, jm, jd }: JalaliDate) => `${jy}/${pad(jm)}/${pad(jd)}`;

/**
 * خواندن رشتهٔ تاریخ شمسی. `ymd` برای `1405/05/09` (گزارش‌ها) و `mdy` برای `1/31/1405` (لاگ تماس).
 * ارقام فارسی و جداکننده‌های `/` `-` `.` پذیرفته می‌شوند. تاریخ نامعتبر → null.
 */
export function parseJalali(s: string, order: "ymd" | "mdy" = "ymd"): JalaliDate | null {
  const en = s.trim().replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)));
  const m = en.match(/^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})$/);
  if (!m) return null;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = order === "ymd" ? { jy: a, jm: b, jd: c } : { jy: c, jm: a, jd: b };
  return isValidJalali(date) ? date : null;
}

/* ---------- دورهٔ تسویه: ماه شمسی به شکل `1405-05` ---------- */
export type Period = string;

export const periodOf = ({ jy, jm }: JalaliDate): Period => `${jy}-${pad(jm)}`;
export const periodOfIso = (iso: string): Period => periodOf(isoToJalali(iso));
export const periodOfInstant = (d: Date): Period => periodOf(toJalali(d));

export function parsePeriod(p: Period): { jy: number; jm: number } | null {
  const m = p.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const jy = Number(m[1]), jm = Number(m[2]);
  return jm >= 1 && jm <= 12 ? { jy, jm } : null;
}

export function nextPeriod(p: Period): Period {
  const { jy, jm } = parsePeriod(p)!;
  return jm === 12 ? periodOf({ jy: jy + 1, jm: 1, jd: 1 }) : periodOf({ jy, jm: jm + 1, jd: 1 });
}

/** بازهٔ روزهای میلادی یک ماه شمسی: [start, endExclusive). */
export function periodRange(p: Period): { start: string; endExclusive: string } {
  const { jy, jm } = parsePeriod(p)!;
  const next = parsePeriod(nextPeriod(p))!;
  return {
    start: jalaliToIso({ jy, jm, jd: 1 }),
    endExclusive: jalaliToIso({ jy: next.jy, jm: next.jm, jd: 1 }),
  };
}

export const JALALI_MONTHS = [
  "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
];
export const periodLabel = (p: Period) => {
  const { jy, jm } = parsePeriod(p)!;
  return `${JALALI_MONTHS[jm - 1]} ${String(jy).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d])}`;
};

/**
 * بازهٔ «امروز» به وقت تهران به شکل لحظه‌های UTC، برای پرس‌وجوهایی مثل «تماس‌های امروز».
 * ایران از ۱۴۰۱ ساعت تابستانی ندارد و آفست ثابت ‎+03:30 است.
 */
const TEHRAN_OFFSET_MS = 3.5 * 3600_000;
export function tehranDayBounds(d: Date): { start: Date; end: Date } {
  const [y, m, day] = tehranIsoDate(d).split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, day) - TEHRAN_OFFSET_MS);
  return { start, end: new Date(start.getTime() + 86400_000) };
}

/** نیمه‌شب تهرانِ یک روز میلادی (YYYY-MM-DD) به‌شکل لحظهٔ UTC. */
export const tehranStartOf = (iso: string): Date => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - TEHRAN_OFFSET_MS);
};

/** روز هفته با شنبه = ۰ … جمعه = ۶ برای یک روز میلادی. */
export const saturdayIndex = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 1) % 7;
};

export const addDaysIso = (iso: string, days: number): string => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

export type ReportRange = "day" | "week" | "month" | "all" | "custom";
/**
 * بازهٔ گزارش به‌صورت [from, to) برحسب روزهای میلادی: روز، هفتهٔ شمسی (شنبه تا جمعه)، ماه شمسی، همه (از `since`) یا سفارشی (to شامل است).
 * `at` روز مرجع است.
 */
export function reportWindow(range: ReportRange, at: string, custom?: { from: string; to: string }, since = "2000-01-01"): { from: string; to: string } {
  switch (range) {
    case "day": return { from: at, to: addDaysIso(at, 1) };
    case "week": { const from = addDaysIso(at, -saturdayIndex(at)); return { from, to: addDaysIso(from, 7) }; }
    case "month": { const r = periodRange(periodOfIso(at)); return { from: r.start, to: r.endExclusive }; }
    case "custom": return { from: custom!.from, to: addDaysIso(custom!.to, 1) };
    default: return { from: since, to: addDaysIso(at, 1) };
  }
}
