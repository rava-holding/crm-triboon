import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "./db/client";
import { MIGRATIONS_DIR, runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, discoveryCandidates, discoveryJobs } from "./db/schema";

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

  it("runMigrations applies 0075 idempotently on legacy offpage without FK", async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await applyMigrationsThrough("0072_discovery_votes");
    await db.execute(sql`CREATE TABLE offpage_tasks (
      candidate_id integer PRIMARY KEY,
      deep boolean NOT NULL DEFAULT false,
      refresh boolean NOT NULL DEFAULT false,
      attempts integer NOT NULL DEFAULT 0,
      lease uuid,
      ready_at timestamptz NOT NULL DEFAULT now()
    )`);
    await seed(db, { username: "m", password: "x".repeat(12), name: "تست" });
    const [req] = await db.insert(barterRequests).values({ code: "O74", title: "تست" }).returning();
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, status: "done", query: "q", active: false }).returning();
    const [c] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: req.id, name: "a", domain: "a.ir", source: "web", score: 1, status: "pending",
    }).returning();
    await db.execute(sql`insert into offpage_tasks (candidate_id) values (${c.id})`);
    await runMigrations(db);
    const fk = await db.execute(sql`
      select count(*)::int c from pg_constraint c
      join pg_class t on c.conrelid = t.oid
      where t.relname = 'offpage_tasks' and c.contype = 'f'`);
    expect((fk[0] as { c: number }).c).toBeGreaterThan(0);
    const n = await db.execute(sql`select count(*)::int c from offpage_tasks`);
    expect((n[0] as { c: number }).c).toBe(1);
    await runMigrations(db);
    expect((n[0] as { c: number }).c).toBe(1);
  });
});