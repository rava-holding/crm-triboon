CREATE TABLE IF NOT EXISTS "discovery_result_hides" (
  "id" serial PRIMARY KEY NOT NULL,
  "request_id" integer NOT NULL REFERENCES "barter_requests"("id") ON DELETE cascade,
  "domain" text NOT NULL,
  "supplier_id" uuid REFERENCES "suppliers"("id") ON DELETE set null,
  "candidate_id" integer REFERENCES "discovery_candidates"("id") ON DELETE set null,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE set null,
  "hidden_at" timestamp with time zone DEFAULT now() NOT NULL,
  "hidden_by" uuid REFERENCES "users"("id") ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "discovery_result_hides_request_domain_uq" ON "discovery_result_hides" ("request_id", "domain");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "discovery_result_hides_request_idx" ON "discovery_result_hides" ("request_id");