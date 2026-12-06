import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "./db/client";
import { MIGRATIONS_DIR } from "./db/migrate";
import { seed } from "./db/seed";
import { discoveryCandidates, discoveryJobs, barterRequests } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;
const mig56 = `${MIGRATIONS_DIR}/0056_seo_insights_cache.sql`;

describe.skipIf(!url)("migration 0056 on pre-existing data", () => {
  const { db, close } = createDb(url!);
  let requestId: number;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    const journal = JSON.parse(readFileSync(`${MIGRATIONS_DIR}/meta/_journal.json`, "utf8")) as { entries: { tag: string }[] };
    const idx = journal.entries.findIndex((e: { tag: string }) => e.tag === "0056_seo_insights_cache");
    for (const entry of journal.entries.slice(0, idx)) {
      const body = readFileSync(`${MIGRATIONS_DIR}/${entry.tag}.sql`, "utf8");
      for (const stmt of body.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
        await db.execute(sql.raw(stmt));
      }
    }
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [req] = await db.insert(barterRequests).values({ code: "M56", title: "قبل از ۵۶" }).returning();
    requestId = req.id;
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", active: false, finishedAt: new Date() }).returning();
    await db.insert(discoveryCandidates).values({ jobId: job.id, requestId, name: "قدیم", domain: "old.ir", source: "web", score: 50, status: "pending" });
    const body56 = readFileSync(mig56, "utf8");
    for (const stmt of body56.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
      await db.execute(sql.raw(stmt));
    }
  });

  afterAll(async () => { await close(); });

  it("keeps prior discovery candidates", async () => {
    const rows = await db.select().from(discoveryCandidates).where(sql`domain = 'old.ir'`);
    expect(rows).toHaveLength(1);
  });

  it("seo cache tables exist", async () => {
    await db.execute(sql`insert into seo_insight_reports (domain, body) values ('t.ir', '{"internal":{},"technical":{},"technologies":{"value":[],"kind":"documented"}}'::jsonb) on conflict (domain) do nothing`);
    const n = await db.execute(sql`select count(*)::int c from seo_insight_reports where domain = 't.ir'`);
    expect((n[0] as { c: number }).c).toBe(1);
  });
});