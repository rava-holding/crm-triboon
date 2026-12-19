import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "./db/client";
import { MIGRATIONS_DIR } from "./db/migrate";

const url = process.env.TEST_DATABASE_URL;
const mig75 = `${MIGRATIONS_DIR}/0075_offpage_tasks_ensure.sql`;
const mig73legacy = `CREATE TABLE offpage_tasks (
  candidate_id integer PRIMARY KEY,
  deep boolean NOT NULL DEFAULT false,
  refresh boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  lease uuid,
  ready_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX offpage_ready ON offpage_tasks (ready_at, candidate_id);`;

describe.skipIf(!url)("migration 0075 offpage_tasks ensure", () => {
  const { db, close } = createDb(url!);

  afterAll(async () => { await close(); });

  it("creates table on empty db slice", async () => {
    await db.execute(sql`drop table if exists offpage_tasks cascade`);
    const body = readFileSync(mig75, "utf8");
    for (const stmt of body.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
      await db.execute(sql.raw(stmt));
    }
    const n = await db.execute(sql`select to_regclass('public.offpage_tasks') is not null as ok`);
    expect((n[0] as { ok: boolean }).ok).toBe(true);
  });

  it("adds foreign key when legacy table lacked it", async () => {
    await db.execute(sql`drop table if exists offpage_tasks cascade`);
    await db.execute(sql`create table offpage_tasks (
      candidate_id integer primary key,
      deep boolean not null default false,
      refresh boolean not null default false,
      attempts integer not null default 0,
      lease uuid,
      ready_at timestamptz not null default now()
    )`);
    const body = readFileSync(mig75, "utf8");
    for (const stmt of body.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
      await db.execute(sql.raw(stmt));
    }
    const fk = await db.execute(sql`
      select count(*)::int c from pg_constraint c join pg_class t on c.conrelid = t.oid
      where t.relname = 'offpage_tasks' and c.contype = 'f'`);
    expect((fk[0] as { c: number }).c).toBe(1);
  });

  it("is idempotent when legacy 0073_offpage_tasks already applied", async () => {
    await db.execute(sql`drop table if exists offpage_tasks cascade`);
    await db.execute(sql.raw(mig73legacy));
    const body = readFileSync(mig75, "utf8");
    for (const stmt of body.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
      await db.execute(sql.raw(stmt));
    }
    for (const stmt of body.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
      await db.execute(sql.raw(stmt));
    }
    const ok = await db.execute(sql`select to_regclass('public.offpage_tasks') is not null as ok`);
    expect((ok[0] as { ok: boolean }).ok).toBe(true);
  });
});