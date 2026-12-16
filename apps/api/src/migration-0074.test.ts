import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "./db/client";
import { MIGRATIONS_DIR } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, discoveryCandidates, discoveryJobs } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;
const mig74 = `${MIGRATIONS_DIR}/0074_offpage_tasks_ensure.sql`;
const mig73legacy = `CREATE TABLE offpage_tasks (
  candidate_id integer PRIMARY KEY,
  deep boolean NOT NULL DEFAULT false,
  refresh boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  lease uuid,
  ready_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX offpage_ready ON offpage_tasks (ready_at, candidate_id);`;

async function apply74(db: ReturnType<typeof createDb>["db"]) {
  const body = readFileSync(mig74, "utf8");
  for (const stmt of body.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
    await db.execute(sql.raw(stmt));
  }
}

describe.skipIf(!url)("migration 0074 offpage_tasks ensure", () => {
  const { db, close } = createDb(url!);
  let jobId: number;
  let requestId: number;
  let candidateId: number;

  beforeAll(async () => {
    await db.execute(sql`drop table if exists offpage_tasks cascade`);
    await seed(db, { username: "m74", password: "m74-pass-12345", name: "مهاجره" });
    const [req] = await db.insert(barterRequests).values({ code: "M74", title: "تست" }).returning();
    requestId = req.id;
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", active: false, kind: "builtin" }).returning();
    jobId = job.id;
    const [c] = await db.insert(discoveryCandidates).values({
      jobId, requestId, name: "a", domain: "a.ir", source: "web", score: 1, status: "pending",
    }).returning();
    candidateId = c.id;
  });

  afterAll(async () => { await close(); });

  it("creates table on empty db slice", async () => {
    await db.execute(sql`drop table if exists offpage_tasks cascade`);
    await apply74(db);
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
    await apply74(db);
    const fk = await db.execute(sql`
      select count(*)::int c from pg_constraint c join pg_class t on c.conrelid = t.oid
      where t.relname = 'offpage_tasks' and c.contype = 'f'`);
    expect((fk[0] as { c: number }).c).toBe(1);
  });

  it("is idempotent when legacy 0073_offpage_tasks already applied", async () => {
    await db.execute(sql`drop table if exists offpage_tasks cascade`);
    await db.execute(sql.raw(mig73legacy));
    await db.execute(sql`insert into offpage_tasks (candidate_id) values (${candidateId})`);
    await apply74(db);
    const rows = await db.execute(sql`select count(*)::int c from offpage_tasks`);
    expect((rows[0] as { c: number }).c).toBe(1);
    await apply74(db);
    expect((rows[0] as { c: number }).c).toBe(1);
  });
});