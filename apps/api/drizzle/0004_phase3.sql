CREATE TYPE "public"."settlement_line_type" AS ENUM('commission', 'tier_commission', 'salary', 'salary_deduction', 'advance', 'reimbursement', 'debt_deduction', 'draw_offset', 'carry_over_in', 'carry_over_out', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."payer" AS ENUM('triboon', 'kousha');--> statement-breakpoint
CREATE TYPE "public"."settlement_status" AS ENUM('draft', 'manager_approved', 'finance_approved', 'paid');--> statement-breakpoint
CREATE TABLE "commission_entries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"deal_id" uuid NOT NULL,
	"payer" "payer" NOT NULL,
	"payee_id" uuid NOT NULL,
	"period" text NOT NULL,
	"base" bigint NOT NULL,
	"suggested_milli" bigint NOT NULL,
	"breakdown" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rule_set_id" integer,
	"override_milli" bigint,
	"override_reason" text,
	"override_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commission_rule_sets" (
	"id" serial PRIMARY KEY NOT NULL,
	"payer" "payer" NOT NULL,
	"effective_from" date NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commission_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"rule_set_id" integer NOT NULL,
	"priority" integer NOT NULL,
	"label" text NOT NULL,
	"conditions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"rate_pct" numeric(7, 4),
	"fixed_amount" bigint
);
--> statement-breakpoint
CREATE TABLE "pay_schemes" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"config" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlement_lines" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"settlement_id" integer NOT NULL,
	"type" "settlement_line_type" NOT NULL,
	"payer" "payer",
	"amount_milli" bigint NOT NULL,
	"label" text NOT NULL,
	"manual" boolean DEFAULT false NOT NULL,
	"source_settlement_id" integer,
	"deal_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlements" (
	"id" serial PRIMARY KEY NOT NULL,
	"period" text NOT NULL,
	"payee_id" uuid NOT NULL,
	"status" "settlement_status" DEFAULT 'draft' NOT NULL,
	"total_milli" bigint DEFAULT 0 NOT NULL,
	"rounded_total" bigint DEFAULT 0 NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"scheme_snapshot" jsonb,
	"manager_approved_by" uuid,
	"manager_approved_at" timestamp with time zone,
	"finance_approved_by" uuid,
	"finance_approved_at" timestamp with time zone,
	"paid_by" uuid,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_payee_id_users_id_fk" FOREIGN KEY ("payee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_rule_set_id_commission_rule_sets_id_fk" FOREIGN KEY ("rule_set_id") REFERENCES "public"."commission_rule_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_override_by_users_id_fk" FOREIGN KEY ("override_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rule_sets" ADD CONSTRAINT "commission_rule_sets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_rule_set_id_commission_rule_sets_id_fk" FOREIGN KEY ("rule_set_id") REFERENCES "public"."commission_rule_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_schemes" ADD CONSTRAINT "pay_schemes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_schemes" ADD CONSTRAINT "pay_schemes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlement_lines" ADD CONSTRAINT "settlement_lines_settlement_id_settlements_id_fk" FOREIGN KEY ("settlement_id") REFERENCES "public"."settlements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlement_lines" ADD CONSTRAINT "settlement_lines_source_settlement_id_settlements_id_fk" FOREIGN KEY ("source_settlement_id") REFERENCES "public"."settlements"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlement_lines" ADD CONSTRAINT "settlement_lines_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlement_lines" ADD CONSTRAINT "settlement_lines_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_payee_id_users_id_fk" FOREIGN KEY ("payee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_manager_approved_by_users_id_fk" FOREIGN KEY ("manager_approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_finance_approved_by_users_id_fk" FOREIGN KEY ("finance_approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entries_deal_payer_uq" ON "commission_entries" USING btree ("deal_id","payer");--> statement-breakpoint
CREATE INDEX "entries_period_idx" ON "commission_entries" USING btree ("period","payee_id");--> statement-breakpoint
CREATE INDEX "rule_sets_payer_idx" ON "commission_rule_sets" USING btree ("payer","effective_from");--> statement-breakpoint
CREATE INDEX "pay_schemes_user_idx" ON "pay_schemes" USING btree ("user_id","effective_from");--> statement-breakpoint
CREATE INDEX "lines_settlement_idx" ON "settlement_lines" USING btree ("settlement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "settlements_period_payee_uq" ON "settlements" USING btree ("period","payee_id");