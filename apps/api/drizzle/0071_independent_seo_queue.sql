-- Reserve the per-request discovery slot only for discovery jobs.
CREATE OR REPLACE FUNCTION discovery_jobs_set_active() RETURNS trigger AS $$
BEGIN
  NEW.active := NEW.kind IS DISTINCT FROM 'candidate_enrichment'
    AND NEW.status::text NOT IN ('done','failed','cancelled');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
UPDATE discovery_jobs SET active = false WHERE kind = 'candidate_enrichment' AND active;
