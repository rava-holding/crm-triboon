ALTER TABLE "credit_ledger" ADD COLUMN "import_key" text;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "match_confidence" text;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_import_key_uq" ON "credit_ledger" USING btree ("import_key");