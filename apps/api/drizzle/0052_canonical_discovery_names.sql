-- نام جست‌وجوی هوش مصنوعی ممکن است متعلق به فروشگاه دیگری باشد. پروفایل کامل‌شده از متن خود دامنه مرجع نام است.
-- تأمین‌کنندهٔ دستی هرگز تغییر نمی‌کند؛ فقط رکورد خودکاری اصلاح می‌شود که هنوز نام خام یکی از کاندیدها یا خود دامنه را دارد.
UPDATE "suppliers" s
SET "name" = left(btrim(cp."name"), 120)
FROM "company_profiles" cp
WHERE s."domain" = cp."domain"
  AND s."source" = 'ai'
  AND cp."status" = 'done'
  AND cp."name" IS NOT NULL
  AND btrim(cp."name") <> ''
  AND lower(btrim(cp."name")) <> s."domain"
  AND (
    lower(btrim(s."name")) = s."domain"
    OR EXISTS (
      SELECT 1 FROM "discovery_candidates" dc
      WHERE dc."domain" = s."domain" AND dc."name" = s."name"
    )
  );
--> statement-breakpoint
UPDATE "discovery_candidates" dc
SET "name" = left(btrim(cp."name"), 200)
FROM "company_profiles" cp
WHERE dc."domain" = cp."domain"
  AND cp."status" = 'done'
  AND cp."name" IS NOT NULL
  AND btrim(cp."name") <> ''
  AND lower(btrim(cp."name")) <> dc."domain"
  AND dc."name" IS DISTINCT FROM left(btrim(cp."name"), 200);
