const FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

/** تبدیل ارقام لاتین به فارسی */
export function fa(value: string | number): string {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

/** عدد با جداکننده هزارگان فارسی */
export function faNum(n: number): string {
  return fa(Math.round(n).toLocaleString("en-US").replace(/,/g, "٬"));
}

/** مبلغ تومان به‌صورت خوانا: ۱٫۲ میلیارد / ۳۲۰ میلیون */
export function toman(n: number): string {
  if (n >= 1_000_000_000) {
    const v = n / 1_000_000_000;
    return `${fa(v % 1 === 0 ? v : v.toFixed(1))} میلیارد تومان`;
  }
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${fa(v % 1 === 0 ? v : v.toFixed(1))} میلیون تومان`;
  }
  return `${faNum(n)} تومان`;
}

/** خلاصه عددی برای نمودار/چیپ */
export function compact(n: number): string {
  if (n >= 1_000_000_000) return `${fa(+(n / 1_000_000_000).toFixed(1))} میلیارد`;
  if (n >= 1_000_000) return `${fa(+(n / 1_000_000).toFixed(0))} م`;
  return fa(n);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]).join("");
}

/** مدت زمان نسبی فارسی */
export function daysAgo(iso: string, now = new Date()): string {
  const d = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (d <= 0) return "امروز";
  if (d === 1) return "دیروز";
  if (d < 7) return `${fa(d)} روز پیش`;
  if (d < 30) return `${fa(Math.floor(d / 7))} هفته پیش`;
  return `${fa(Math.floor(d / 30))} ماه پیش`;
}

export function shortDate(iso: string): string {
  const d = new Date(iso);
  return fa(
    `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(
      d.getDate()
    ).padStart(2, "0")}`
  ).replace(/\//g, ".");
}

export function timeOf(iso: string): string {
  const d = new Date(iso);
  return fa(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
}

export function daysBetween(iso: string, now = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000));
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function uid(prefix = "id"): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function dayDiff(iso: string, now = new Date()): number {
  const a = new Date(now);
  a.setHours(0, 0, 0, 0);
  const b = new Date(iso);
  b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** وضعیت موعد پیگیری نسبت به امروز */
export function followUpTone(iso?: string): "overdue" | "today" | "later" | "none" {
  if (!iso) return "none";
  const d = dayDiff(iso);
  return d < 0 ? "overdue" : d === 0 ? "today" : "later";
}

/** موعد پیگیری به‌صورت نسبی: امروز / فردا / ۳ روز عقب‌افتاده */
export function relDay(iso?: string): string {
  if (!iso) return "";
  const d = dayDiff(iso);
  if (d === 0) return "امروز";
  if (d === 1) return "فردا";
  if (d === -1) return "دیروز";
  if (d < 0) return `${fa(-d)} روز عقب‌افتاده`;
  if (d < 7) return `${fa(d)} روز دیگر`;
  return shortDate(iso);
}
