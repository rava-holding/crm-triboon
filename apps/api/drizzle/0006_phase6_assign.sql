CREATE TYPE "public"."request_status" AS ENUM('open', 'in_progress', 'done', 'cancelled');--> statement-breakpoint
CREATE TABLE "lead_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"lead_id" uuid NOT NULL,
	"request_id" integer NOT NULL,
	"type" text NOT NULL,
	"from_stage" text,
	"to_stage" text,
	"from_owner" uuid,
	"to_owner" uuid,
	"actor_id" uuid,
	"via" text DEFAULT 'web' NOT NULL,
	"note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "via" text DEFAULT 'web' NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "tool" text;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD COLUMN "assigned_by" uuid;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD COLUMN "assigned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD COLUMN "status" "request_status" DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "lead_events" ADD CONSTRAINT "lead_events_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_events" ADD CONSTRAINT "lead_events_request_id_barter_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."barter_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_events" ADD CONSTRAINT "lead_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lead_events_request_idx" ON "lead_events" USING btree ("request_id","at");--> statement-breakpoint
CREATE INDEX "lead_events_actor_idx" ON "lead_events" USING btree ("actor_id","at");--> statement-breakpoint
ALTER TABLE "barter_requests" ADD CONSTRAINT "barter_requests_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD CONSTRAINT "barter_requests_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "requests_assignee_idx" ON "barter_requests" USING btree ("assignee_id");--> statement-breakpoint
INSERT INTO "lead_events" ("lead_id", "request_id", "type", "to_owner", "via", "note", "at")
SELECT "id", "request_id", 'created', "owner_id", 'system', 'پیش از ثبت تاریخچه', "created_at" FROM "leads";
--> statement-breakpoint
UPDATE "barter_requests" r SET "status" = 'in_progress'
WHERE EXISTS (SELECT 1 FROM "leads" l WHERE l."request_id" = r."id" AND l."stage" NOT IN ('won','lost'));
--> statement-breakpoint
UPDATE "barter_requests" r SET "status" = 'done'
WHERE r."status" = 'open' AND EXISTS (SELECT 1 FROM "leads" l WHERE l."request_id" = r."id") AND NOT EXISTS (SELECT 1 FROM "leads" l WHERE l."request_id" = r."id" AND l."stage" NOT IN ('won','lost'));
