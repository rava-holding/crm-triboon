ALTER TYPE "public"."discovery_status" ADD VALUE 'waiting_agent';--> statement-breakpoint
ALTER TABLE "discovery_candidates" ADD COLUMN "agent_log" jsonb;--> statement-breakpoint
ALTER TABLE "discovery_jobs" ADD COLUMN "kind" text DEFAULT 'builtin' NOT NULL;