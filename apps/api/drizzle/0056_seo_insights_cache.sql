-- کش تحلیل تکمیلی سئو: گزارش HTML/تکنیکال (۳۰ روز) و موقعیت کلمات (۲۴ ساعت؛ وابسته به provider)
CREATE TABLE IF NOT EXISTS "seo_insight_reports" (
  "domain" text PRIMARY KEY NOT NULL,
  "body" jsonb NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "seo_insight_keywords" (
  "domain" text NOT NULL,
  "keyword" text NOT NULL,
  "provider" text NOT NULL,
  "position" integer,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("domain", "keyword", "provider")
);

CREATE TABLE IF NOT EXISTS "seo_insight_brands" (
  "domain" text NOT NULL,
  "brand_key" text NOT NULL,
  "provider" text NOT NULL,
  "result" jsonb NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("domain", "brand_key", "provider")
);