ALTER TABLE "lead_comments" ADD COLUMN IF NOT EXISTS "thread_anchor_type" text;
ALTER TABLE "lead_comments" ADD COLUMN IF NOT EXISTS "thread_anchor_id" text;
CREATE INDEX IF NOT EXISTS "lead_comments_thread_idx" ON "lead_comments" ("lead_id", "thread_anchor_type", "thread_anchor_id", "created_at");

UPDATE "lead_comments"
SET "thread_anchor_type" = "reply_to_type",
    "thread_anchor_id" = "reply_to_id"
WHERE "thread_anchor_type" IS NULL
  AND "reply_to_type" IS NOT NULL
  AND "reply_to_id" IS NOT NULL;

UPDATE "lead_comments" c
SET "thread_anchor_type" = COALESCE(p."thread_anchor_type", p."reply_to_type"),
    "thread_anchor_id" = COALESCE(p."thread_anchor_id", p."reply_to_id")
FROM "lead_comments" p
WHERE c."reply_to_type" = 'comment'
  AND c."reply_to_id" = p."id"::text
  AND (
    c."thread_anchor_type" IS NULL
    OR (c."thread_anchor_type" = 'comment' AND c."thread_anchor_id" = p."id"::text)
  )
  AND COALESCE(p."thread_anchor_type", p."reply_to_type") IS NOT NULL;

UPDATE "lead_comments" c
SET "thread_anchor_type" = COALESCE(p."thread_anchor_type", p."reply_to_type", 'comment'),
    "thread_anchor_id" = COALESCE(p."thread_anchor_id", p."reply_to_id", p."id"::text)
FROM "lead_comments" p
WHERE c."parent_id" = p."id"
  AND c."thread_anchor_type" IS NULL;