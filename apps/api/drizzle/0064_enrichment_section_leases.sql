CREATE TABLE IF NOT EXISTS "enrichment_section_runs" (
  "id" serial PRIMARY KEY NOT NULL,
  "candidate_id" integer NOT NULL REFERENCES "discovery_candidates"("id") ON DELETE CASCADE,
  "section" text NOT NULL,
  "input_hash" text NOT NULL,
  "status" text NOT NULL DEFAULT 'queued',
  "owner" text,
  "fence_token" uuid,
  "attempt" integer NOT NULL DEFAULT 0,
  "heartbeat_at" timestamptz,
  "expires_at" timestamptz,
  "not_before" timestamptz,
  "error" text,
  "job_id" integer REFERENCES "discovery_jobs"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "finished_at" timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS "enrichment_section_runs_active_uniq"
  ON "enrichment_section_runs" ("candidate_id", "section")
  WHERE "status" IN ('queued', 'running', 'uncertain');

CREATE INDEX IF NOT EXISTS "enrichment_section_runs_claim_idx"
  ON "enrichment_section_runs" ("status", "not_before", "id")
  WHERE "status" = 'queued';

CREATE INDEX IF NOT EXISTS "enrichment_section_runs_reclaim_idx"
  ON "enrichment_section_runs" ("status", "expires_at")
  WHERE "status" = 'running';

CREATE TABLE IF NOT EXISTS "enrichment_provider_calls" (
  "id" serial PRIMARY KEY NOT NULL,
  "section_run_id" integer NOT NULL REFERENCES "enrichment_section_runs"("id") ON DELETE CASCADE,
  "candidate_id" integer NOT NULL,
  "section" text NOT NULL,
  "call_index" integer NOT NULL,
  "idempotency_key" text NOT NULL UNIQUE,
  "provider" text,
  "model" text,
  "reserved_usd" numeric(12, 6) NOT NULL,
  "dispatch_state" text NOT NULL DEFAULT 'not_started',
  "terminal_state" text,
  "dispatched_at" timestamptz,
  "result_json" jsonb,
  "spent_usd" numeric(12, 6),
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "enrichment_provider_calls_run_call_idx"
  ON "enrichment_provider_calls" ("section_run_id", "call_index");