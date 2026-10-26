CREATE TYPE "public"."contact_channel" AS ENUM('tel', 'whatsapp', 'meet');--> statement-breakpoint
CREATE TYPE "public"."call_outcome" AS ENUM('no_answer', 'unreachable', 'talked', 'sent_offer', 'interested', 'refused', 'no_need', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."request_purpose" AS ENUM('internal_need', 'revenue', 'personal', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."data_source" AS ENUM('import', 'manual', 'ai', 'partners');--> statement-breakpoint
CREATE TYPE "public"."lead_stage" AS ENUM('new', 'queued', 'contacted', 'negotiating', 'draft', 'won', 'lost');--> statement-breakpoint
CREATE TABLE "barter_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"organization_id" integer,
	"purpose" "request_purpose" DEFAULT 'unknown' NOT NULL,
	"title" text NOT NULL,
	"product_id" integer,
	"category_id" integer,
	"quantity" text,
	"estimated_value" bigint,
	"source" "data_source" DEFAULT 'manual' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "barter_requests_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "call_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"lead_id" uuid,
	"supplier_id" uuid NOT NULL,
	"contact_id" uuid,
	"user_id" uuid,
	"called_at" timestamp with time zone,
	"date_unknown" boolean DEFAULT false NOT NULL,
	"outcome" "call_outcome" DEFAULT 'unknown' NOT NULL,
	"note" text,
	"source" "data_source" DEFAULT 'manual' NOT NULL,
	"import_row" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_id" uuid NOT NULL,
	"name" text,
	"role" text,
	"phone" text,
	"phone_raw" text,
	"channel" "contact_channel" DEFAULT 'tel' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" integer NOT NULL,
	"supplier_id" uuid NOT NULL,
	"owner_id" uuid,
	"stage" "lead_stage" DEFAULT 'new' NOT NULL,
	"next_follow_up_at" timestamp with time zone,
	"lose_reason" text,
	"lose_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_aliases" (
	"key" text PRIMARY KEY NOT NULL,
	"alias" text NOT NULL,
	"product_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"category_id" integer,
	CONSTRAINT "products_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "supplier_products" (
	"supplier_id" uuid NOT NULL,
	"product_id" integer NOT NULL,
	CONSTRAINT "supplier_products_supplier_id_product_id_pk" PRIMARY KEY("supplier_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"domain" text,
	"city" text,
	"source" "data_source" DEFAULT 'manual' NOT NULL,
	"do_not_contact" boolean DEFAULT false NOT NULL,
	"yektanet_advertiser_id" text,
	"crm_external_id" text,
	"partner_info" jsonb,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "barter_requests" ADD CONSTRAINT "barter_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD CONSTRAINT "barter_requests_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD CONSTRAINT "barter_requests_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barter_requests" ADD CONSTRAINT "barter_requests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_request_id_barter_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."barter_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_aliases" ADD CONSTRAINT "product_aliases_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_products" ADD CONSTRAINT "supplier_products_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_products" ADD CONSTRAINT "supplier_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "requests_org_purpose_product_uq" ON "barter_requests" USING btree ("organization_id","purpose","product_id");--> statement-breakpoint
CREATE INDEX "calls_supplier_idx" ON "call_logs" USING btree ("supplier_id","called_at");--> statement-breakpoint
CREATE INDEX "calls_user_day_idx" ON "call_logs" USING btree ("user_id","called_at");--> statement-breakpoint
CREATE UNIQUE INDEX "calls_import_row_uq" ON "call_logs" USING btree ("source","import_row");--> statement-breakpoint
CREATE INDEX "contacts_supplier_idx" ON "contacts" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "contacts_phone_idx" ON "contacts" USING btree ("phone");--> statement-breakpoint
CREATE UNIQUE INDEX "leads_request_supplier_uq" ON "leads" USING btree ("request_id","supplier_id");--> statement-breakpoint
CREATE INDEX "leads_follow_up_idx" ON "leads" USING btree ("next_follow_up_at");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_domain_uq" ON "suppliers" USING btree ("domain");--> statement-breakpoint
CREATE INDEX "suppliers_name_key_idx" ON "suppliers" USING btree ("name_key");