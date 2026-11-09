CREATE TABLE "site_texts" (
	"domain" text PRIMARY KEY NOT NULL,
	"text" text,
	"pages" integer DEFAULT 0 NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
