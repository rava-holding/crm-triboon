ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "phone_extension" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "attn_name" text;