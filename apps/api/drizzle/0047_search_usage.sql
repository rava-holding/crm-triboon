-- مصرف جست‌وجوی وب پولی (Serper/SerpAPI/Google CSE): هر فراخوانی یک ردیف؛ برای گزارش، سقف اعتبار و تخمین هزینه
CREATE TABLE IF NOT EXISTS "search_usage" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "at" timestamp with time zone DEFAULT now() NOT NULL,
  "provider" text NOT NULL,
  "purpose" text NOT NULL,
  "query" text NOT NULL,
  "credits" integer DEFAULT 0 NOT NULL,
  "ok" boolean DEFAULT true NOT NULL,
  "request_id" integer REFERENCES "barter_requests"("id") ON DELETE SET NULL,
  "job_id" integer
);
CREATE INDEX IF NOT EXISTS "search_usage_at_idx" ON "search_usage" ("at");
