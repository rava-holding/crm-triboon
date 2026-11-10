CREATE TABLE "discovery_source_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_id" integer NOT NULL,
	"source" text NOT NULL,
	"found" integer DEFAULT 0 NOT NULL,
	"ms" integer DEFAULT 0 NOT NULL,
	"error" text,
	"cost_usd" numeric(12, 6) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "job_id" integer;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD COLUMN "discovery_brief" jsonb;--> statement-breakpoint
ALTER TABLE "discovery_candidates" ADD COLUMN "channel" text DEFAULT 'web' NOT NULL;--> statement-breakpoint
ALTER TABLE "discovery_jobs" ADD COLUMN "heartbeat_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "discovery_jobs" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "discovery_jobs" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "discovery_jobs" ADD COLUMN "cancel_requested" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "discovery_jobs" ADD COLUMN "checkpoint" jsonb;--> statement-breakpoint
ALTER TABLE "discovery_jobs" ADD COLUMN "estimate" jsonb;--> statement-breakpoint
ALTER TABLE "discovery_jobs" ADD COLUMN "cost_usd" numeric(12, 6);--> statement-breakpoint
ALTER TABLE "discovery_source_runs" ADD CONSTRAINT "discovery_source_runs_job_id_discovery_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."discovery_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discovery_source_runs_job_idx" ON "discovery_source_runs" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "ai_usage_job_idx" ON "ai_usage" USING btree ("job_id");--> statement-breakpoint
-- «فعال» = هر وضعیتی جز پایانی. مقدار تازهٔ enum (queued) در همان تراکنشِ مایگریشن قابل استفاده نیست، پس ایندکس یکتا روی ستون boolean است
-- که تریگر (پایین) از روی status پرش می‌کند؛ مقایسه با ::text هم فقط هنگام اجرا می‌شود، نه به‌صورت literal از enum.
UPDATE "discovery_jobs" SET "active" = ("status"::text NOT IN ('done','failed','cancelled'));--> statement-breakpoint
-- پیش از ایندکس یکتا: برای هر نیاز فقط تازه‌ترین کار فعال می‌ماند و قدیمی‌ترها بسته می‌شوند
UPDATE "discovery_jobs" SET "status" = 'failed', "finished_at" = now(), "active" = false
  WHERE "active" AND "id" <> (SELECT max(j2."id") FROM "discovery_jobs" j2 WHERE j2."request_id" = "discovery_jobs"."request_id" AND j2."active");--> statement-breakpoint
CREATE UNIQUE INDEX "discovery_jobs_active_uq" ON "discovery_jobs" USING btree ("request_id") WHERE active;--> statement-breakpoint
CREATE INDEX "discovery_jobs_queue_idx" ON "discovery_jobs" USING btree ("status","id");--> statement-breakpoint
CREATE FUNCTION discovery_jobs_set_active() RETURNS trigger AS $$
BEGIN
  NEW.active := NEW.status::text NOT IN ('done','failed','cancelled');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER discovery_jobs_active_trg BEFORE INSERT OR UPDATE OF status ON discovery_jobs FOR EACH ROW EXECUTE FUNCTION discovery_jobs_set_active();--> statement-breakpoint
-- امتیاز «سابقه در CRM» تا حالا +۱۰ ثابتِ بیرون از پروفایل بود؛ حالا معیار عادی پروفایل است و در ریز امتیاز می‌آید.
-- به پروفایل‌های موجود اضافه می‌شود تا این امتیاز بی‌صدا از بین نرود.
UPDATE "scoring_profiles" SET
  "config" = jsonb_set("config", '{criteria}', ("config"->'criteria') || '[{"id":"crm_history","kind":"crm_history","label":"سابقه در CRM تریبون","enabled":true,"mode":"bonus","weight":15,"unknownAs":0,"params":{}}]'::jsonb),
  "version" = "version" + 1
WHERE jsonb_typeof("config"->'criteria') = 'array'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("config"->'criteria') e WHERE e->>'kind' = 'crm_history');
