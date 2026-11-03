ALTER TABLE "barter_requests" ADD COLUMN "priority" text DEFAULT 'medium' NOT NULL;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD COLUMN "due_date" date;