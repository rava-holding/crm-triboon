CREATE TYPE "public"."meeting_status" AS ENUM('pending_schedule', 'scheduled', 'held', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."lead_stage" ADD VALUE 'meeting' BEFORE 'draft';--> statement-breakpoint
CREATE TABLE "lead_meetings" (
	"id" serial PRIMARY KEY NOT NULL,
	"lead_id" uuid NOT NULL,
	"status" "meeting_status" DEFAULT 'pending_schedule' NOT NULL,
	"scheduled_at" timestamp with time zone,
	"notes" text,
	"result" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "stage" SET DEFAULT 'queued';--> statement-breakpoint
ALTER TABLE "lead_meetings" ADD CONSTRAINT "lead_meetings_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_meetings" ADD CONSTRAINT "lead_meetings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lead_meetings_lead_idx" ON "lead_meetings" USING btree ("lead_id","created_at");