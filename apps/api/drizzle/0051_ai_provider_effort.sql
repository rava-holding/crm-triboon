-- سطح استدلال (reasoning_effort) ارائه‌دهندهٔ سفارشی: low | medium | high؛ خالی = پیش‌فرض خود سرویس
ALTER TABLE "ai_providers" ADD COLUMN IF NOT EXISTS "reasoning_effort" text;
