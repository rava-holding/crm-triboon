import { OUTCOME_LABELS, type CallOutcome } from "@triboon/shared";

/** ترتیب دکمه‌ها در صف تماس؛ شمارهٔ کلید میان‌بر = جایگاه + ۱. */
export const QUEUE_OUTCOMES: CallOutcome[] = ["no_answer", "unreachable", "talked", "sent_offer", "interested", "refused", "no_need"];

/** نتیجه‌هایی که سرنخ را می‌بندند (شکست). */
export const CLOSING_OUTCOMES: Partial<Record<CallOutcome, string>> = {
  refused: "عدم تمایل به تهاتر",
  no_need: "نیازی به تبلیغات ندارند",
};

export const OUTCOME_TONE: Record<CallOutcome, string> = {
  no_answer: "mist", unreachable: "mist", talked: "sky", sent_offer: "navy",
  interested: "growth", refused: "rose", no_need: "rose", unknown: "mist",
};

export const outcomeLabel = (o: CallOutcome | null | undefined) => (o ? OUTCOME_LABELS[o] : "—");

export const FOLLOW_UP_OPTIONS: { value: "auto" | number | null; label: string }[] = [
  { value: "auto", label: "پیش‌فرض" },
  { value: null, label: "بدون پیگیری" },
  { value: 0, label: "امروز" },
  { value: 1, label: "فردا" },
  { value: 2, label: "۲ روز دیگر" },
  { value: 3, label: "۳ روز دیگر" },
  { value: 7, label: "هفتهٔ بعد" },
  { value: 14, label: "۲ هفتهٔ بعد" },
];

/** پیش‌فرض پیگیری وقتی کاربر چیزی انتخاب نکرده: بی‌پاسخ را سرور حساب می‌کند (تنظیمات)، بقیه ۳ روز. */
export const defaultFollowUp = (o: CallOutcome): number | null | undefined =>
  o === "no_answer" || o === "unreachable" ? undefined : o in CLOSING_OUTCOMES ? null : 3;
