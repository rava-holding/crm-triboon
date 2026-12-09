/**
 * موج ۰ — ممیزی read-only رزروهای بودجه. بدون UPDATE/DELETE.
 * استفاده: DATABASE_URL=... pnpm exec tsx apps/api/scripts/budget-reservations-audit-readonly.ts
 * دیتابیس Production را بدون تأیید صریح مالک وصل نکنید.
 */
import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";

const url = process.env.DATABASE_URL ?? process.env.TEST_DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL یا TEST_DATABASE_URL تنظیم نشده است. برای Production فقط پس از تأیید مالک.");
  process.exit(1);
}

const { db, close } = createDb(url);

async function main() {
  console.log("=== budget_reservations audit (read-only) ===\n");

  const cols = await db.execute(sql`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'budget_reservations'
    ORDER BY ordinal_position
  `);
  console.log("Columns:", cols);

  const byStatus = await db.execute(sql`
    SELECT status, count(*)::int AS cnt,
           coalesce(sum(reserved_usd::numeric), 0)::text AS sum_reserved_usd
    FROM budget_reservations
    GROUP BY status
    ORDER BY status
  `);
  console.log("\nBy status:", byStatus);

  const buckets = await db.execute(sql`
    SELECT
      CASE
        WHEN provider_dispatched_at IS NULL THEN 'undispatched'
        WHEN result_json IS NULL AND finalized_at IS NULL THEN 'dispatched_uncertain'
        ELSE 'dispatched_other'
      END AS bucket,
      count(*)::int AS cnt,
      coalesce(sum(reserved_usd::numeric), 0)::text AS sum_reserved_usd
    FROM budget_reservations
    WHERE status = 'in_progress'
    GROUP BY 1
    ORDER BY 1
  `);
  console.log("\nin_progress buckets:", buckets);

  const inProg = await db.execute(sql`
    SELECT count(*)::int AS in_progress_total,
           coalesce(sum(reserved_usd::numeric), 0)::text AS in_progress_reserved_usd
    FROM budget_reservations
    WHERE status = 'in_progress'
  `);
  console.log("\nin_progress totals:", inProg);

  const job74 = await db.execute(sql`
    SELECT idempotency_key, status, scope, reserved_usd::text,
           provider_dispatched_at IS NOT NULL AS dispatched,
           result_json IS NOT NULL AS has_result,
           created_at
    FROM budget_reservations
    WHERE job_id = 74
    ORDER BY created_at
  `);
  console.log(`\njob_id=74 rows: ${(job74 as unknown[]).length}`);
  if ((job74 as unknown[]).length) console.log(job74);

  await close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});