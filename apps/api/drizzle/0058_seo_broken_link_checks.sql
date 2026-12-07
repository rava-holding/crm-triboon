-- بررسی دستی لینک داخلی خراب — جدا از seo_insight_reports
CREATE TABLE IF NOT EXISTS "seo_broken_link_checks" (
  "domain" text PRIMARY KEY NOT NULL,
  "payload" jsonb NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL
);