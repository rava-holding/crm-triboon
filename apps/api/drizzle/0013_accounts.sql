CREATE TYPE "public"."account_entry_type" AS ENUM('usage', 'adjust', 'payment_out', 'payment_in');--> statement-breakpoint
CREATE TYPE "public"."ack_state" AS ENUM('none', 'confirmed', 'disputed');--> statement-breakpoint
CREATE TYPE "public"."asset_kind" AS ENUM('goods', 'service', 'media', 'panel', 'other');--> statement-breakpoint
CREATE TYPE "public"."facility_basis" AS ENUM('verbal', 'chat', 'written', 'contract', 'invoice');--> statement-breakpoint
CREATE TYPE "public"."facility_direction" AS ENUM('received', 'given');--> statement-breakpoint
CREATE TYPE "public"."facility_status" AS ENUM('active', 'closed', 'cancelled');--> statement-breakpoint
CREATE TABLE "account_attachments" (
	"id" serial PRIMARY KEY NOT NULL,
	"facility_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account_comments" (
	"id" serial PRIMARY KEY NOT NULL,
	"supplier_id" uuid NOT NULL,
	"facility_id" uuid,
	"entry_id" uuid,
	"author" text NOT NULL,
	"user_id" uuid,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_id" uuid NOT NULL,
	"facility_id" uuid,
	"type" "account_entry_type" NOT NULL,
	"amount" bigint NOT NULL,
	"increases" boolean DEFAULT true NOT NULL,
	"occurred_on" date NOT NULL,
	"description" text,
	"org_id" integer,
	"deal_id" uuid,
	"visible" boolean DEFAULT true NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"ack" "ack_state" DEFAULT 'none' NOT NULL,
	"ack_note" text,
	"ack_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account_facilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_id" uuid NOT NULL,
	"org_id" integer,
	"direction" "facility_direction" NOT NULL,
	"asset_kind" "asset_kind" DEFAULT 'goods' NOT NULL,
	"title" text NOT NULL,
	"amount" bigint NOT NULL,
	"basis" "facility_basis" DEFAULT 'written' NOT NULL,
	"evidence" text,
	"evidence_url" text,
	"valid_from" date,
	"valid_until" date,
	"status" "facility_status" DEFAULT 'active' NOT NULL,
	"closed_reason" text,
	"internal_note" text,
	"deal_id" uuid,
	"owner_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account_share_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"supplier_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"views" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_share_links_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "account_attachments" ADD CONSTRAINT "account_attachments_facility_id_account_facilities_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."account_facilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_attachments" ADD CONSTRAINT "account_attachments_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_comments" ADD CONSTRAINT "account_comments_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_comments" ADD CONSTRAINT "account_comments_facility_id_account_facilities_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."account_facilities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_comments" ADD CONSTRAINT "account_comments_entry_id_account_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."account_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_comments" ADD CONSTRAINT "account_comments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_entries" ADD CONSTRAINT "account_entries_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_entries" ADD CONSTRAINT "account_entries_facility_id_account_facilities_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."account_facilities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_entries" ADD CONSTRAINT "account_entries_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_entries" ADD CONSTRAINT "account_entries_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_entries" ADD CONSTRAINT "account_entries_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_entries" ADD CONSTRAINT "account_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_facilities" ADD CONSTRAINT "account_facilities_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_facilities" ADD CONSTRAINT "account_facilities_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_facilities" ADD CONSTRAINT "account_facilities_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_facilities" ADD CONSTRAINT "account_facilities_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_facilities" ADD CONSTRAINT "account_facilities_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_share_links" ADD CONSTRAINT "account_share_links_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_share_links" ADD CONSTRAINT "account_share_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_attachments_facility_idx" ON "account_attachments" USING btree ("facility_id");--> statement-breakpoint
CREATE INDEX "account_comments_supplier_idx" ON "account_comments" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "account_entries_supplier_idx" ON "account_entries" USING btree ("supplier_id","occurred_on");--> statement-breakpoint
CREATE INDEX "account_entries_facility_idx" ON "account_entries" USING btree ("facility_id");--> statement-breakpoint
CREATE INDEX "facilities_supplier_idx" ON "account_facilities" USING btree ("supplier_id");