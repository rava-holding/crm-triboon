-- کش OpenPageScore / Common Crawl — جدا از seo_checks و SeoFacts
CREATE TABLE IF NOT EXISTS "seo_open_page_score" (
  "domain" text PRIMARY KEY NOT NULL,
  "payload" jsonb NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL
);