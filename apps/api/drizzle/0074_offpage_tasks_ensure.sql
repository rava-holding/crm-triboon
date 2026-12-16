-- صف پایدار بررسی بک‌لینک/رپورتاژ (بازیابی پس از revert؛ سازگار با Production که قبلاً 0073_offpage_tasks داشت)
CREATE TABLE IF NOT EXISTS "offpage_tasks" (
  "candidate_id" integer PRIMARY KEY NOT NULL REFERENCES "discovery_candidates"("id") ON DELETE cascade,
  "deep" boolean DEFAULT false NOT NULL,
  "refresh" boolean DEFAULT false NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "lease" uuid,
  "ready_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offpage_ready" ON "offpage_tasks" USING btree ("ready_at","candidate_id");