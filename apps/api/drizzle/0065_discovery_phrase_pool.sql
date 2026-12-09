CREATE TABLE IF NOT EXISTS "discovery_phrase_pools" (
  "request_id" integer NOT NULL REFERENCES "barter_requests"("id") ON DELETE CASCADE,
  "cache_key" text NOT NULL,
  "phrases" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "model" text,
  "batch_seq" integer NOT NULL DEFAULT 0,
  "refill_locked_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("request_id", "cache_key")
);

CREATE INDEX IF NOT EXISTS "discovery_phrase_pools_request_idx" ON "discovery_phrase_pools" ("request_id");