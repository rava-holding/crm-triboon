ALTER TABLE "budget_reservations" ADD COLUMN IF NOT EXISTS "lease_token" uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE "budget_reservations" ADD COLUMN IF NOT EXISTS "lease_generation" integer NOT NULL DEFAULT 1;
ALTER TABLE "budget_reservations" ADD COLUMN IF NOT EXISTS "lease_expires_at" timestamptz;
ALTER TABLE "budget_reservations" ADD COLUMN IF NOT EXISTS "result_json" jsonb;

UPDATE "budget_reservations" SET "status" = 'in_progress' WHERE "status" = 'reserved';
UPDATE "budget_reservations" SET "status" = 'completed' WHERE "status" = 'spent';
UPDATE "budget_reservations" SET "lease_expires_at" = "created_at" + interval '30 minutes' WHERE "status" = 'in_progress' AND "lease_expires_at" IS NULL;