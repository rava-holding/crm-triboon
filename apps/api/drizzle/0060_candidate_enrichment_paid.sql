CREATE TABLE IF NOT EXISTS "candidate_enrichment_paid_tokens" (
  "token_hash" text PRIMARY KEY,
  "job_id" integer NOT NULL REFERENCES "discovery_jobs"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL,
  "request_id" integer NOT NULL,
  "candidate_id" integer NOT NULL,
  "plan_digest" text NOT NULL,
  "max_requests" integer NOT NULL,
  "max_usd" numeric(12, 6),
  "spent_requests" integer NOT NULL DEFAULT 0,
  "spent_usd" numeric(12, 6) NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT 'reserved',
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "candidate_enrichment_paid_tokens_job_idx" ON "candidate_enrichment_paid_tokens" ("job_id");