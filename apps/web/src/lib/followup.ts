import { fmtTime } from "@triboon/shared";

/** انتخاب پیگیری بعدی: پیش‌فرض، هیچ، چند روز بعد (ساعت ۱۰ صبح) یا زمان دقیق. */
export type FollowUp =
  | { k: "auto" }
  | { k: "none" }
  | { k: "days"; days: number; label: string }
  | { k: "at"; at: string; label: string };

export const AUTO: FollowUp = { k: "auto" };
export const NONE: FollowUp = { k: "none" };

const inMinutes = (m: number, label: string): FollowUp => ({ k: "at", at: new Date(Date.now() + m * 60_000).toISOString(), label });

/** گزینه‌های ساعتی؛ زمان در لحظهٔ کلیک حساب می‌شود. */
export const HOUR_PRESETS: { label: string; make: () => FollowUp }[] = [
  { label: "۳۰ دقیقه دیگر", make: () => inMinutes(30, "۳۰ دقیقه دیگر") },
  { label: "۱ ساعت دیگر", make: () => inMinutes(60, "۱ ساعت دیگر") },
  { label: "۲ ساعت دیگر", make: () => inMinutes(120, "۲ ساعت دیگر") },
  { label: "۳ ساعت دیگر", make: () => inMinutes(180, "۳ ساعت دیگر") },
];

export const DAY_PRESETS: { label: string; days: number }[] = [
  { label: "امروز", days: 0 }, { label: "فردا صبح", days: 1 }, { label: "۲ روز دیگر", days: 2 }, { label: "۳ روز دیگر", days: 3 },
  { label: "هفتهٔ بعد", days: 7 }, { label: "۲ هفتهٔ بعد", days: 14 },
];

/** «امروز عصر ۱۷:۰۰» فقط وقتی هنوز زمانش نرسیده باشد معنا دارد. */
export function eveningPreset(): Extract<FollowUp, { k: "at" }> | null {
  const t = new Date();
  const tehran = new Date(t.getTime() + 3.5 * 3_600_000);
  t.setTime(Date.UTC(tehran.getUTCFullYear(), tehran.getUTCMonth(), tehran.getUTCDate(), 17, 0) - 3.5 * 3_600_000);
  return t.getTime() - Date.now() > 20 * 60_000 ? { k: "at", at: t.toISOString(), label: "امروز عصر ۱۷:۰۰" } : null;
}

/** تبدیل انتخاب به فیلدهای بدنهٔ API؛ defaultDays فقط برای حالت «پیش‌فرض» (undefined یعنی تصمیم با سرور). */
export function followBody(f: FollowUp, defaultDays?: number | null): { followUpDays?: number | null; followUpAt?: string } {
  if (f.k === "none") return { followUpDays: null };
  if (f.k === "days") return { followUpDays: f.days };
  if (f.k === "at") return { followUpAt: f.at };
  return defaultDays === undefined ? {} : { followUpDays: defaultDays };
}

export const followLabel = (f: FollowUp, autoLabel = "پیش‌فرض") => (f.k === "auto" ? autoLabel : f.k === "none" ? "بدون پیگیری" : f.label);

/** ترکیب تاریخ ISO روز (YYYY-MM-DD، به وقت تهران) و ساعت HH:MM به یک لحظه. */
export function atTehran(isoDay: string, hhmm: string): string {
  const [y, m, d] = isoDay.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, h, mi) - 3.5 * 3_600_000).toISOString();
}
export const timeLabel = (iso: string) => fmtTime(new Date(iso));
