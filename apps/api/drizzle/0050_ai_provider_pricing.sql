-- قیمت دلاری ارائه‌دهندهٔ سفارشی (هر ۱ میلیون واحد اعتبار) و بیشترین موجودی دیده‌شده برای نوار پیشرفت موجودی
ALTER TABLE "ai_providers" ADD COLUMN IF NOT EXISTS "usd_per_million" numeric(12, 6);
ALTER TABLE "ai_providers" ADD COLUMN IF NOT EXISTS "balance_peak" numeric(20, 2);
