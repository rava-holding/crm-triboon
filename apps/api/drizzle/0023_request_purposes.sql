CREATE TABLE "request_purposes" (
	"key" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "request_purposes_label_unique" UNIQUE("label")
);
--> statement-breakpoint
ALTER TABLE "barter_requests" ALTER COLUMN "purpose" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "barter_requests" ALTER COLUMN "purpose" SET DEFAULT 'unknown';--> statement-breakpoint
DROP TYPE "public"."request_purpose";--> statement-breakpoint
INSERT INTO "request_purposes" ("key", "label", "sort_order") VALUES
	('internal_need', 'نیاز داخلی', 1),
	('revenue', 'کسب درآمد', 2),
	('personal', 'شخصی', 3),
	('unknown', 'نامشخص', 4);
