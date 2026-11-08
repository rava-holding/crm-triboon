ALTER TYPE "public"."discovery_status" ADD VALUE 'cancelled';--> statement-breakpoint
ALTER TABLE "discovery_candidates" DROP CONSTRAINT "discovery_candidates_existing_supplier_id_suppliers_id_fk";
--> statement-breakpoint
ALTER TABLE "discovery_candidates" ADD CONSTRAINT "discovery_candidates_existing_supplier_id_suppliers_id_fk" FOREIGN KEY ("existing_supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calls_lead_idx" ON "call_logs" USING btree ("lead_id");--> statement-breakpoint
CREATE INDEX "discovery_jobs_request_idx" ON "discovery_jobs" USING btree ("request_id","id");--> statement-breakpoint
CREATE INDEX "supplier_products_product_idx" ON "supplier_products" USING btree ("product_id");--> statement-breakpoint
-- معیار «تمایل به همکاری» به پروفایل پیش‌فرض ذخیره‌شده (اگر ندارد) اضافه می‌شود
UPDATE "scoring_profiles" SET "config" = jsonb_set("config", '{criteria}', COALESCE("config"->'criteria', '[]'::jsonb) || '[{"id":"cooperation","kind":"cooperation","label":"تمایل به همکاری","enabled":true,"mode":"bonus","weight":15,"unknownAs":0.3,"params":{"halfLifeDays":180}}]'::jsonb), "version" = "version" + 1, "updated_at" = now()
WHERE "is_default" AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE("config"->'criteria', '[]'::jsonb)) c WHERE c->>'kind' = 'cooperation');
