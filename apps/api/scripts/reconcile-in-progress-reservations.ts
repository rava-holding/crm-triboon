/**
 * آزادسازی رزروهای budget_reservations گیرکرده در in_progress (مثلاً پس از HTTP 400).
 * پیش‌فرض: dry-run. برای اعمال: DRY_RUN=0 DATABASE_URL=... pnpm tsx apps/api/scripts/reconcile-in-progress-reservations.ts
 */
import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";

const dryRun = process.env.DRY_RUN !== "0";
const jobId = process.env.JOB_ID ? Number(process.env.JOB_ID) : null;
const since = process.env.SINCE ?? null; // ISO date
const until = process.env.UNTIL ?? null;

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL required");

const { db, close } = createDb(url);

type Row = {
  idempotency_key: string;
  job_id: number | null;
  scope: string;
  reserved_usd: string;
  spent_usd: string;
  provider_dispatched_at: string | null;
  created_at: string;
  result_json: unknown;
};

const filters = [
  sql`status = 'in_progress'`,
  sql`provider_dispatched_at is not null`,
  jobId != null && Number.isFinite(jobId) ? sql`job_id = ${jobId}` : sql`true`,
  since ? sql`created_at >= ${since}::timestamptz` : sql`true`,
  until ? sql`created_at <= ${until}::timestamptz` : sql`true`,
];

const rows = await db.execute<Row>(sql`
  select idempotency_key, job_id, scope, reserved_usd, spent_usd,
    provider_dispatched_at::text, created_at::text, result_json
  from budget_reservations
  where ${sql.join(filters, sql` and `)}
  order by created_at`);

console.log(JSON.stringify({ dryRun, count: rows.length, jobId, since, until }, null, 2));
for (const r of rows.slice(0, 50)) {
  console.log(`- ${r.idempotency_key} job=${r.job_id ?? "—"} scope=${r.scope} reserved=${r.reserved_usd} dispatched=${r.provider_dispatched_at}`);
}
if (rows.length > 50) console.log(`… و ${rows.length - 50} مورد دیگر`);

if (!dryRun && rows.length) {
  await db.transaction(async (tx) => {
    const keys = rows.map((r) => r.idempotency_key);
    await tx.execute(sql`
      update budget_reservations
      set status = 'released',
          spent_usd = 0,
          finalized_at = now(),
          result_json = coalesce(result_json, '{}'::jsonb) || '{"reconciled":true,"billable":false}'::jsonb
      where idempotency_key = any(${keys}::text[])
        and status = 'in_progress'`);
  });
  console.log("applied release for", rows.length, "rows");
}

await close();