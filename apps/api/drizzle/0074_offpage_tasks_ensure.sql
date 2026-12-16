-- صف پایدار بررسی بک‌لینک/رپورتاژ (بازیابی پس از revert؛ سازگار با Production که قبلاً 0073_offpage_tasks داشت)
CREATE TABLE IF NOT EXISTS "offpage_tasks" (
  "candidate_id" integer PRIMARY KEY NOT NULL,
  "deep" boolean DEFAULT false NOT NULL,
  "refresh" boolean DEFAULT false NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "lease" uuid,
  "ready_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DELETE FROM "offpage_tasks" t
WHERE NOT EXISTS (SELECT 1 FROM "discovery_candidates" c WHERE c.id = t.candidate_id);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relname = 'offpage_tasks' AND c.contype = 'f'
      AND c.confrelid = 'discovery_candidates'::regclass
  ) AND NOT EXISTS (
    SELECT 1 FROM "offpage_tasks" t
    LEFT JOIN "discovery_candidates" c ON c.id = t.candidate_id
    WHERE c.id IS NULL
  ) THEN
    ALTER TABLE "offpage_tasks"
      ADD CONSTRAINT "offpage_tasks_candidate_id_discovery_candidates_id_fk"
      FOREIGN KEY ("candidate_id") REFERENCES "discovery_candidates"("id") ON DELETE cascade;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "offpage_tasks" ALTER COLUMN "deep" SET DEFAULT false;
ALTER TABLE "offpage_tasks" ALTER COLUMN "deep" SET NOT NULL;
ALTER TABLE "offpage_tasks" ALTER COLUMN "refresh" SET DEFAULT false;
ALTER TABLE "offpage_tasks" ALTER COLUMN "refresh" SET NOT NULL;
ALTER TABLE "offpage_tasks" ALTER COLUMN "attempts" SET DEFAULT 0;
ALTER TABLE "offpage_tasks" ALTER COLUMN "attempts" SET NOT NULL;
ALTER TABLE "offpage_tasks" ALTER COLUMN "ready_at" SET DEFAULT now();
ALTER TABLE "offpage_tasks" ALTER COLUMN "ready_at" SET NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offpage_ready" ON "offpage_tasks" USING btree ("ready_at","candidate_id");