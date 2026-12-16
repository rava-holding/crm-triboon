import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("migration runner through 0074", () => {
  const { db, close } = createDb(url!);
  afterAll(async () => close());

  it("runMigrations is idempotent and keeps soft-delete users + offpage table", async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    const cols = await db.execute(sql`
      select column_name from information_schema.columns
      where table_name = 'users' and column_name = 'deleted_at'`);
    expect(cols.length).toBe(1);
    const off = await db.execute(sql`select to_regclass('public.offpage_tasks') is not null as ok`);
    expect((off[0] as { ok: boolean }).ok).toBe(true);
    await runMigrations(db);
    const n = await db.execute(sql`select count(*)::int c from drizzle.__drizzle_migrations`);
    const c1 = (n[0] as { c: number }).c;
    await runMigrations(db);
    const n2 = await db.execute(sql`select count(*)::int c from drizzle.__drizzle_migrations`);
    expect((n2[0] as { c: number }).c).toBe(c1);
  });
});