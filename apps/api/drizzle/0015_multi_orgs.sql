ALTER TABLE "account_entries" ADD COLUMN "org_ids" integer[] DEFAULT '{}'::integer[] NOT NULL;--> statement-breakpoint
ALTER TABLE "account_facilities" ADD COLUMN "org_ids" integer[] DEFAULT '{}'::integer[] NOT NULL;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "recipient_org_ids" integer[] DEFAULT '{}'::integer[] NOT NULL;--> statement-breakpoint
UPDATE "account_facilities" SET "org_ids" = ARRAY["org_id"] WHERE "org_id" IS NOT NULL;--> statement-breakpoint
UPDATE "account_entries" SET "org_ids" = ARRAY["org_id"] WHERE "org_id" IS NOT NULL;--> statement-breakpoint
UPDATE "deals" SET "recipient_org_ids" = ARRAY["recipient_org_id"] WHERE "recipient_org_id" IS NOT NULL;
