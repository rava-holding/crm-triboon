-- ارائه‌دهندهٔ هوش مصنوعی سفارشی (هر API سازگار با OpenAI)؛ فقط یکی می‌تواند فعال باشد و با اتمام اعتبار خودکار به OpenRouter برمی‌گردیم
CREATE TABLE IF NOT EXISTS "ai_providers" (
  "id" serial PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "base_url" text NOT NULL,
  "secret_ciphertext" text,
  "models" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "web_search" text DEFAULT 'tools' NOT NULL,
  "balance_path" text,
  "status" text DEFAULT 'inactive' NOT NULL,
  "status_reason" text,
  "status_at" timestamp with time zone,
  "last_balance" numeric(20, 2),
  "last_balance_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_by" uuid REFERENCES "users"("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_providers_one_active_idx" ON "ai_providers" ("status") WHERE "status" = 'active';
ALTER TABLE "ai_usage" ADD COLUMN IF NOT EXISTS "provider_id" integer REFERENCES "ai_providers"("id") ON DELETE SET NULL;
