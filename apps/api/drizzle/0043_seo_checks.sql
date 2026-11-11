-- نتیجهٔ بررسی بک‌لینک/رپورتاژ هر دامنه (ماندگار؛ ۳۰ روز اعتبار دارد تا هر کشف دوباره نگردد)
CREATE TABLE IF NOT EXISTS "seo_checks" (
  "domain" text PRIMARY KEY NOT NULL,
  "facts" jsonb,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
