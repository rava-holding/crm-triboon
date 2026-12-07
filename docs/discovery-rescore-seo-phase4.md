# ثبت فاز ۴: مسیر rescore و تحلیل تکمیلی SEO

مسیر `POST` rescore در `apps/api/src/routes/discovery.ts` هنوز ترتیب قدیمی (تحلیل تکمیلی پیش از رتبه‌بندی نهایی ذخیره) را دنبال نمی‌کند.

**پیشنهاد فاز ۴:** هم‌ترازی با `runPostRankSeoSupplement` پس از `rankAll` در rescore، بدون تغییر وزن امتیاز اصلی.