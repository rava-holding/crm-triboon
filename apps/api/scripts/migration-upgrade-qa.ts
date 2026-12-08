/**
 * QA یک‌باره: ارتقا از اسکیمای pre-0061 با ردیف‌های legacy رزرو
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { MIGRATIONS_DIR } from "../src/db/migrate";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL required");

const { db, close } = createDb(url);
await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);

const files = readdirSync(MIGRATIONS_DIR)
  .filter((f) => /^\d+.*\.sql$/.test(f))
  .sort();
const pre61 = files.filter((f) => f < "0061_budget_reservations.sql");
for (const f of pre61) {
  await db.execute(sql.raw(readFileSync(join(MIGRATIONS_DIR, f), "utf8")));
}

await db.execute(sql.raw(readFileSync(join(MIGRATIONS_DIR, "0061_budget_reservations.sql"), "utf8")));
await db.execute(sql`
  insert into budget_reservations (idempotency_key, scope, reserved_usd, spent_usd, credits, status)
  values ('legacy-reserved', 'job_search', 0.01, 0, 2, 'reserved'),
         ('legacy-spent', 'job_ai', 0.02, 0.02, 0, 'spent')
`);

await db.execute(sql.raw(readFileSync(join(MIGRATIONS_DIR, "0062_budget_reservation_lease.sql"), "utf8")));
await db.execute(sql.raw(readFileSync(join(MIGRATIONS_DIR, "0063_budget_reservation_provider_dispatched.sql"), "utf8")));

const rows = await db.execute<{
  idempotency_key: string;
  status: string;
  has_lease: boolean;
}>(sql`
  select idempotency_key, status, (lease_token is not null) as has_lease
  from budget_reservations order by idempotency_key
`);

const map = Object.fromEntries(rows.map((r) => [r.idempotency_key, r]));
if (map["legacy-reserved"]?.status !== "in_progress" || !map["legacy-reserved"]?.has_lease) {
  throw new Error(`bad legacy-reserved: ${JSON.stringify(map["legacy-reserved"])}`);
}
if (map["legacy-spent"]?.status !== "completed") {
  throw new Error(`bad legacy-spent: ${JSON.stringify(map["legacy-spent"])}`);
}

console.log("migration-upgrade-qa: OK (0061→0062 status remap + lease/dispatch columns)");
await close();