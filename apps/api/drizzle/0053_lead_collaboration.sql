-- گفتگوی تیمی و واکنش روی فرصت فروش (سرنخ)
CREATE TABLE IF NOT EXISTS "lead_comments" (
  "id" serial PRIMARY KEY,
  "lead_id" uuid NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id"),
  "parent_id" integer REFERENCES "lead_comments"("id") ON DELETE SET NULL,
  "reply_to_type" text,
  "reply_to_id" text,
  "body" text NOT NULL,
  "edited_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "lead_comments_lead_idx" ON "lead_comments" ("lead_id", "created_at");

CREATE TABLE IF NOT EXISTS "lead_reactions" (
  "id" serial PRIMARY KEY,
  "lead_id" uuid NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE,
  "target_type" text NOT NULL,
  "target_id" text NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id"),
  "kind" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "lead_reactions_user_target_uq" ON "lead_reactions" ("target_type", "target_id", "user_id");
CREATE INDEX IF NOT EXISTS "lead_reactions_lead_idx" ON "lead_reactions" ("lead_id");