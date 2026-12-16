ALTER TABLE "users" ADD COLUMN "deleted_at" timestamptz;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_deleted_inactive_ck" CHECK ("deleted_at" IS NULL OR NOT "is_active");
