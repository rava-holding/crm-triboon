-- نتیجه‌های قدیمی (پیش از خواندن rel و حذف تجمیع‌گرها) فیلد followedHosts ندارند و ممکن است ترب یا ایمالز را لینک/رپورتاژ شمرده باشند؛ پاک می‌شوند تا بار بعد با قاعدهٔ جدید بررسی شوند.
DELETE FROM "seo_checks" WHERE "facts" IS NULL OR "facts"->>'followedHosts' IS NULL;
