CREATE TABLE offpage_tasks (
  candidate_id integer PRIMARY KEY REFERENCES discovery_candidates(id) ON DELETE CASCADE,
  deep boolean NOT NULL DEFAULT false,
  refresh boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  lease uuid,
  ready_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX offpage_ready ON offpage_tasks (ready_at, candidate_id);
