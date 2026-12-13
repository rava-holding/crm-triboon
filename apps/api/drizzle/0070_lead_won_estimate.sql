ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "won_estimated_amount" bigint;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "won_note" text;
