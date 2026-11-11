-- خواندن سایت‌ها در پروفایل پیش‌فرض روشن می‌شود (config.fetchSites)؛ پروفایل‌های دیگر دست‌نخورده می‌مانند.
-- معیار «بک‌لینک و رپورتاژ» به پروفایل پیش‌فرض اضافه می‌شود (اگر هنوز نباشد). بدون جست‌وجوی وب تنظیم‌شده، معیار «بدون داده» می‌ماند و امتیاز را تغییر نمی‌دهد.
UPDATE "scoring_profiles"
SET "config" = jsonb_set(
      jsonb_set(
        "config", '{criteria}',
        CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce("config"->'criteria', '[]'::jsonb)) e WHERE e->>'kind' = 'seo_activity')
          THEN coalesce("config"->'criteria', '[]'::jsonb)
          ELSE coalesce("config"->'criteria', '[]'::jsonb) || '[{"id":"seo_activity","kind":"seo_activity","label":"بک‌لینک و رپورتاژ","enabled":true,"mode":"bonus","weight":12,"unknownAs":0,"params":{}}]'::jsonb
        END
      ),
      '{fetchSites}', 'true'::jsonb
    ),
    "version" = "version" + 1,
    "updated_at" = now()
WHERE "is_default" = true;
