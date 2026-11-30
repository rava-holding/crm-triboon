import { AiError } from "../ai/llm";

/** پیام کوتاه برای کاربر؛ جزئیات فنی فقط در لاگ job می‌ماند. */
export function discoveryUserMessage(err: unknown, ctx: { partialSaved?: boolean; cancelled?: boolean } = {}): string {
  if (ctx.partialSaved) return "کشف به‌خاطر محدودیت زمان کامل نشد؛ نتایج آمادهٔ این مرحله در صف تأیید ذخیره شدند. برای بقیهٔ مراحل «کشف دوباره» بزنید.";

  const msg = err instanceof Error ? err.message : String(err);
  if (ctx.cancelled || /لغو شد/.test(msg)) return "کشف لغو شد.";
  if (/زمان کشف تمام شد/.test(msg)) return "زمان مجاز کشف (۸ دقیقه) تمام شد. در صورت تکرار، موقعیت شبکه یا پرسش‌های نیاز را بررسی کنید.";

  if (err instanceof AiError) {
    if (err.status === 403) return "دسترسی به سرویس جست‌وجوی هوشمند از این سرور موقتاً ممکن نیست. با پشتیبانی یا تنظیم رله تماس بگیرید.";
    if (err.status === 429) return "سرویس جست‌وجو موقتاً شلوغ است؛ چند دقیقه بعد دوباره «کشف» بزنید.";
    if (/بدون وب.?سرچ/i.test(err.message)) return "جست‌وجوی گوگل برای این عبارت اجرا نشد یا نتیجهٔ معتبر نداشت. عبارت‌های جست‌وجو را دقیق‌تر کنید یا دوباره امتحان کنید.";
    if (/اتصال/.test(err.message)) return "اتصال به سرویس جست‌وجو برقرار نشد. کمی بعد دوباره تلاش کنید.";
    if (err.timedOut) return "زمان پاسخ سرویس جست‌وجو تمام شد. دوباره امتحان کنید.";
  }

  if (/همهٔ منبع‌ها خطا داد/.test(msg)) return "جست‌وجو روی همهٔ منبع‌های فعال ناموفق بود. وضعیت اتصال و سرویس هوشمند را بررسی کنید و «کشف دوباره» بزنید.";
  if (msg.startsWith("خطا:")) return msg.slice(5).trim().slice(0, 200);
  return "کشف با خطا متوقف شد. جزئیات در گزارش همان اجرا ثبت شده است.";
}