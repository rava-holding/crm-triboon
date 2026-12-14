ALTER TABLE "company_profiles" ADD COLUMN IF NOT EXISTS "phone_sources" jsonb NOT NULL DEFAULT '{}'::jsonb;
