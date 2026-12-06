/* ---------- مراحل پایپ‌لاین ---------- */
/** `new` مرحلهٔ قدیمی است: دیگر ساخته نمی‌شود و ستون ندارد، ولی در تاریخچهٔ قدیمی هنوز دیده می‌شود. */
export type StageId =
  | "new" | "queued" | "contacted" | "negotiating" | "meeting" | "draft" | "won" | "lost";
/** مراحل فعال (ستون‌های کانبان). */
export type ActiveStageId = Exclude<StageId, "new">;

/** guide: توضیح بلندتر «چه مواردی در این مرحله باید باشند» (تولتیپ علامت تعجب ستون). */
export const STAGES: { id: ActiveStageId; title: string; color: string; soft: string; hint: string; guide: string }[] = [
  { id: "queued", title: "در صف تماس", color: "var(--color-mist)", soft: "color-mix(in srgb, var(--color-mist) 13%, transparent)", hint: "هنوز تماسی گرفته نشده", guide: "هنوز با این تأمین‌کننده تماسی نگرفته‌ایم و اقدامی انجام نشده است. با ثبت اولین تماس، سرنخ خودکار به «پیگیری» می‌رود." },
  { id: "contacted", title: "پیگیری", color: "var(--color-gold-deep)", soft: "color-mix(in srgb, var(--color-gold-deep) 13%, transparent)", hint: "در تلاش برای اولین ارتباط", guide: "در تلاش برای اولین ارتباط هستیم: تماس گرفته‌ایم و با منشی یا فردی که وقت نداشته صحبت کرده‌ایم، یا کسی جواب نداده است." },
  { id: "negotiating", title: "در مذاکره", color: "var(--color-violet)", soft: "color-mix(in srgb, var(--color-violet) 13%, transparent)", hint: "ارتباط برقرار شد؛ در حال مذاکره", guide: "با شخص مورد نظر ارتباط برقرار شده و در حال مذاکره هستیم." },
  { id: "meeting", title: "جلسه", color: "var(--color-sky-soft)", soft: "color-mix(in srgb, var(--color-sky-soft) 13%, transparent)", hint: "نیاز به جلسه دارد", guide: "نیاز به جلسه دارد؛ طرفین برای برگزاری جلسه توافق کرده‌اند. تعیین تاریخ دقیق الزامی نیست و برگزاری جلسه خودکار سرنخ را به پروپوزال نمی‌برد." },
  { id: "draft", title: "پروپوزال", color: "var(--color-fuchsia)", soft: "color-mix(in srgb, var(--color-fuchsia) 13%, transparent)", hint: "پروپوزال در حال تهیه و نهایی‌شدن", guide: "پروپوزال در حال تهیه، ارسال یا نهایی‌شدن است." },
  { id: "won", title: "توافق موفق", color: "var(--color-growth)", soft: "color-mix(in srgb, var(--color-growth) 13%, transparent)", hint: "توافق ثبت شد", guide: "توافق ثبت شده است؛ فقط با ثبت توافق در بخش توافق‌ها ممکن است." },
  { id: "lost", title: "شکست", color: "var(--color-rose-soft)", soft: "color-mix(in srgb, var(--color-rose-soft) 13%, transparent)", hint: "با ثبت دلیل", guide: "توافق نشد؛ دلیل شکست باید ثبت شود." },
];

/** مرحلهٔ قدیمی «جدید» فقط برای نمایش تاریخچه؛ در ستون‌ها نیست. */
const LEGACY_STAGES: Record<"new", (typeof STAGES)[number]> = {
  new: { id: "queued", title: "جدید (قدیمی)", color: "var(--color-sky-soft)", soft: "color-mix(in srgb, var(--color-sky-soft) 13%, transparent)", hint: "مرحلهٔ قدیمی؛ حالا «در صف تماس»", guide: "" },
};

/** همیشه شیء مرحله برمی‌گرداند (برای مرحلهٔ قدیمی یا ناشناخته هم)، تا نمایش تاریخچه نترکد. */
export const stageById = (id: StageId | string) =>
  STAGES.find((s) => s.id === id) ?? (id === "new" ? LEGACY_STAGES.new : { id: "queued" as const, title: String(id), color: "var(--color-mist)", soft: "transparent", hint: "", guide: "" });

/** ورودی قدیمی (`new`) را به `queued` می‌برد تا کلاینت‌های قدیمی داده نامعتبر نسازند. */
export const normalizeStage = <T extends string>(id: T): Exclude<T, "new"> | "queued" => (id === "new" ? "queued" : (id as Exclude<T, "new">));

/** سرنخ قابل‌نمایش به‌عنوان پایپ‌لاین فعال روی کشف (نه بایگانی، نه توافق/شکست). */
export function isActivePipelineLead(leadId: string | null | undefined, stage: StageId | string | null | undefined): boolean {
  if (!leadId || !stage) return false;
  return stage !== "won" && stage !== "lost";
}

/* ---------- جلسه‌ها ---------- */
export const MEETING_STATUSES = ["pending_schedule", "scheduled", "held", "cancelled"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];
export const MEETING_STATUS_LABELS: Record<MeetingStatus, string> = {
  pending_schedule: "در انتظار تعیین زمان", scheduled: "برنامه‌ریزی‌شده", held: "برگزارشده", cancelled: "لغوشده",
};
