-- بایگانی سرنخ: از پایپ‌لاین/داشبورد/صف تماس بیرون می‌رود ولی مرحله و تاریخچه می‌ماند
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;
CREATE INDEX IF NOT EXISTS "leads_archived_idx" ON "leads" ("archived_at") WHERE "archived_at" IS NOT NULL;
