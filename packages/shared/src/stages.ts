/* ---------- مراحل پایپ‌لاین ---------- */
export type StageId =
  | "new" | "queued" | "contacted" | "negotiating" | "draft" | "won" | "lost";

export const STAGES: { id: StageId; title: string; color: string; soft: string; hint: string }[] = [
  { id: "new", title: "جدید", color: "var(--color-sky-soft)", soft: "color-mix(in srgb, var(--color-sky-soft) 13%, transparent)", hint: "از کشف هوشمند" },
  { id: "queued", title: "در صف تماس", color: "var(--color-vio)", soft: "color-mix(in srgb, var(--color-vio) 13%, transparent)", hint: "تأیید و تخصیص‌شده" },
  { id: "contacted", title: "تماس اول", color: "var(--color-gold-deep)", soft: "color-mix(in srgb, var(--color-gold-deep) 13%, transparent)", hint: "اولین مکالمه انجام شد" },
  { id: "negotiating", title: "در مذاکره", color: "var(--color-mint)", soft: "color-mix(in srgb, var(--color-mint) 13%, transparent)", hint: "گفت‌وگوی فعال تهاتر" },
  { id: "draft", title: "پیش‌نویس توافق", color: "var(--color-mint-deep)", soft: "color-mix(in srgb, var(--color-mint-deep) 13%, transparent)", hint: "شرایط در حال نهایی‌شدن" },
  { id: "won", title: "توافق موفق", color: "var(--color-growth)", soft: "color-mix(in srgb, var(--color-growth) 13%, transparent)", hint: "توافق ثبت شد" },
  { id: "lost", title: "شکست", color: "var(--color-rose-soft)", soft: "color-mix(in srgb, var(--color-rose-soft) 13%, transparent)", hint: "با ثبت دلیل" },
];

export const stageById = (id: StageId) => STAGES.find((s) => s.id === id)!;
