-- تأمین‌کننده‌هایی که از کشف فقط با دامنه ساخته شده‌اند نام فروشگاه را می‌گیرند (دامنه فقط وقتی نام نیست).
-- ۱) نام برند از تحقیق شرکت (پروفایل کامل‌شده)
UPDATE "suppliers" s SET "name" = left(btrim(cp."name"), 120)
  FROM "company_profiles" cp
  WHERE cp."domain" = s."domain" AND cp."status" = 'done' AND btrim(coalesce(cp."name", '')) <> ''
    AND s."domain" IS NOT NULL AND s."name" = s."domain" AND lower(btrim(cp."name")) <> s."domain";--> statement-breakpoint
-- ۲) بقیه از نام کاندید کشف (آخرین کاندید با نامی جز دامنه)؛ فقط منبع‌هایی که نام فروشگاه می‌آورند
UPDATE "suppliers" s SET "name" = left(btrim(c."name"), 120)
  FROM (
    SELECT DISTINCT ON ("existing_supplier_id") "existing_supplier_id" AS sid, "name"
    FROM "discovery_candidates"
    WHERE "existing_supplier_id" IS NOT NULL AND btrim("name") <> '' AND lower(btrim("name")) <> "domain"
      AND "source" ~ '(^|\+)(torob|emalls|agent:|ai:)'
    ORDER BY "existing_supplier_id", "id" DESC
  ) c
  WHERE c.sid = s."id" AND s."domain" IS NOT NULL AND s."name" = s."domain";
