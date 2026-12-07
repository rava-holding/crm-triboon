-- تشخیص خطای جست‌وجو و تمایز cache hit از درخواست واقعی (سازگار با ردیف‌های قبلی)
ALTER TABLE "search_usage" ADD COLUMN IF NOT EXISTS "error_kind" text;
ALTER TABLE "search_usage" ADD COLUMN IF NOT EXISTS "http_status" smallint;
ALTER TABLE "search_usage" ADD COLUMN IF NOT EXISTS "cache_hit" boolean NOT NULL DEFAULT false;