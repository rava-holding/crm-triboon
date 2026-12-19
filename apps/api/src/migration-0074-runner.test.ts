import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "./db/client";
import { MIGRATIONS_DIR, runMigrations } from "./db/migrate";
const url = process.env.TEST_DATABASE_URL;

async function applyMigrationsThrough(tag: string) {
  const journal = JSON.parse(readFileSync(`${MIGRATIONS_DIR}/meta/_journal.json`, "utf8")) as { entries: { tag: string }[] };
  const idx = journal.entries.findIndex((e) => e.tag === tag);
  expect(idx).toBeGreaterThan(-1);
  for (const entry of journal.entries.slice(0, idx + 1)) {
    const body = readFileSync(`${MIGRATIONS_DIR}/${entry.tag}.sql`, "utf8");
    for (const stmt of body.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
      await db.execute(sql.raw(stmt));
    }
  }
}

let db: ReturnType<typeof createDb>["db"];
let close: () => Promise<void>;

describe.skipIf(!url)("migration runner through 0075", () => {
  beforeAll(async () => {
    const conn = createDb(url!);
    db = conn.db;
    close = conn.close;
  });

  afterAll(async () => { await close?.(); });

  it("contact extension 0074 applies before offpage 0075", async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await applyMigrationsThrough("0074_contact_extension_attn");
    const cols = await db.execute(sql`
      select column_name from information_schema.columns
      where table_name = 'contacts' and column_name in ('phone_extension','attn_name')`);
    expect(cols.length).toBeGreaterThanOrEqual(1);
  });

  it("runMigrations through 0075 is idempotent on fresh db", async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
  const ext = await db.execute(sql`
      select column_name from information_schema.columns
      where table_name = 'contacts' and column_name in ('phone_extension','attn_name')`);
    expect(ext.length).toBe(2);
    const off = await db.execute(sql`select to_regclass('public.offpage_tasks') is not null as ok`);
    expect((off[0] as { ok: boolean }).ok).toBe(true);
    await runMigrations(db);
    const soft = await db.execute(sql`
      select column_name from information_schema.columns
      where table_name = 'users' and column_name = 'deleted_at'`);
    expect(soft.length).toBe(1);
  });
});