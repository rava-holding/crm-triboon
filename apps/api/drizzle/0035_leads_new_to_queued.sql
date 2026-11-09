-- مرحلهٔ قدیمی «جدید» حذف شد: سرنخ‌های `new` به `queued` («در صف تماس») می‌روند.
-- پیش از تغییر، مرحلهٔ قبلی در جدول پشتیبان ذخیره می‌شود؛ بازیابی:
--   UPDATE leads l SET stage = b.old_stage::lead_stage FROM leads_stage_backup_0035 b WHERE b.lead_id = l.id;
-- رویدادهای تاریخی lead_events (از جمله to_stage = 'new') دست نمی‌خورند.
CREATE TABLE IF NOT EXISTS "leads_stage_backup_0035" AS
  SELECT "id" AS "lead_id", "stage"::text AS "old_stage", now() AS "backed_up_at" FROM "leads" WHERE "stage" = 'new';
--> statement-breakpoint
UPDATE "leads" SET "stage" = 'queued' WHERE "stage" = 'new';
