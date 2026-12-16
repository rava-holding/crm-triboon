ALTER TABLE "contacts" ADD COLUMN "phone_extension" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "attn_name" text;--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_supplier_phone_ext_uq" ON "contacts" ("supplier_id", "phone", COALESCE("phone_extension", '')) WHERE "phone" IS NOT NULL;