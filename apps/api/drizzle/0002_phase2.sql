CREATE TYPE "public"."deal_line_kind" AS ENUM('list_media', 'yektanet_panel', 'cash_received', 'other');--> statement-breakpoint
CREATE TYPE "public"."ledger_entry_type" AS ENUM('grant', 'consume', 'adjust');--> statement-breakpoint
CREATE TYPE "public"."barter_list_kind" AS ENUM('reportage', 'backlink');--> statement-breakpoint
CREATE TYPE "public"."goods_usage" AS ENUM('unknown', 'used', 'unused');--> statement-breakpoint
CREATE TABLE "barter_list_items" (
	"list_id" integer NOT NULL,
	"domain" text NOT NULL,
	CONSTRAINT "barter_list_items_list_id_domain_pk" PRIMARY KEY("list_id","domain")
);
--> statement-breakpoint
CREATE TABLE "barter_lists" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" "barter_list_kind" NOT NULL,
	"title" text NOT NULL,
	"effective_from" date NOT NULL,
	"source_file" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credit_ledger" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"supplier_id" uuid NOT NULL,
	"kind" "deal_line_kind" NOT NULL,
	"entry_type" "ledger_entry_type" NOT NULL,
	"amount" bigint NOT NULL,
	"increases" boolean DEFAULT true NOT NULL,
	"deal_id" uuid,
	"occurred_on" date NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deal_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"deal_id" uuid NOT NULL,
	"kind" "deal_line_kind" NOT NULL,
	"amount" bigint NOT NULL,
	"provider_org_id" integer,
	"barter_list_id" integer,
	"list_kind" "barter_list_kind"
);
--> statement-breakpoint
CREATE TABLE "deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_id" uuid NOT NULL,
	"lead_id" uuid,
	"recipient_org_id" integer,
	"specialist_id" uuid,
	"deal_date" date NOT NULL,
	"period" text NOT NULL,
	"goods" text,
	"note" text,
	"is_asset" boolean DEFAULT false NOT NULL,
	"cash_paid_amount" bigint DEFAULT 0 NOT NULL,
	"resold_to" text,
	"usage" "goods_usage" DEFAULT 'unknown' NOT NULL,
	"source" "data_source" DEFAULT 'manual' NOT NULL,
	"import_key" text,
	"legacy_commission_triboon" numeric(18, 3),
	"legacy_commission_kousha" numeric(18, 3),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "barter_list_items" ADD CONSTRAINT "barter_list_items_list_id_barter_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."barter_lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barter_lists" ADD CONSTRAINT "barter_lists_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_lines" ADD CONSTRAINT "deal_lines_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_lines" ADD CONSTRAINT "deal_lines_provider_org_id_organizations_id_fk" FOREIGN KEY ("provider_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_lines" ADD CONSTRAINT "deal_lines_barter_list_id_barter_lists_id_fk" FOREIGN KEY ("barter_list_id") REFERENCES "public"."barter_lists"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_recipient_org_id_organizations_id_fk" FOREIGN KEY ("recipient_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_specialist_id_users_id_fk" FOREIGN KEY ("specialist_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_supplier_idx" ON "credit_ledger" USING btree ("supplier_id","kind");--> statement-breakpoint
CREATE INDEX "deal_lines_deal_idx" ON "deal_lines" USING btree ("deal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "deals_import_key_uq" ON "deals" USING btree ("source","import_key");--> statement-breakpoint
CREATE INDEX "deals_period_idx" ON "deals" USING btree ("period");--> statement-breakpoint
CREATE INDEX "deals_supplier_idx" ON "deals" USING btree ("supplier_id");