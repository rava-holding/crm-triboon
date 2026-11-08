CREATE TABLE "request_products" (
	"request_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	CONSTRAINT "request_products_request_id_product_id_pk" PRIMARY KEY("request_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_product_suggestions" (
	"supplier_id" uuid NOT NULL,
	"product_id" integer NOT NULL,
	"source" text NOT NULL,
	"confidence" real,
	"reason" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_product_suggestions_supplier_id_product_id_pk" PRIMARY KEY("supplier_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "keywords" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "torob_ref" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "emalls_ref" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "keywords" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_products" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "request_products" ADD CONSTRAINT "request_products_request_id_barter_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."barter_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_products" ADD CONSTRAINT "request_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_product_suggestions" ADD CONSTRAINT "supplier_product_suggestions_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_product_suggestions" ADD CONSTRAINT "supplier_product_suggestions_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "request_products" ("request_id", "product_id") SELECT "id", "product_id" FROM "barter_requests" WHERE "product_id" IS NOT NULL ON CONFLICT DO NOTHING;
