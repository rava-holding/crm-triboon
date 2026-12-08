CREATE TABLE IF NOT EXISTS "budget_reservations" (
  "idempotency_key" text PRIMARY KEY,
  "scope" text NOT NULL,
  "job_id" integer REFERENCES "discovery_jobs"("id") ON DELETE SET NULL,
  "candidate_id" integer,
  "reserved_usd" numeric(12, 6) NOT NULL,
  "spent_usd" numeric(12, 6) NOT NULL DEFAULT 0,
  "credits" integer NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT 'reserved',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "finalized_at" timestamptz
);

CREATE INDEX IF NOT EXISTS "budget_reservations_job_idx" ON "budget_reservations" ("job_id");
CREATE INDEX IF NOT EXISTS "budget_reservations_scope_created_idx" ON "budget_reservations" ("scope", "created_at");