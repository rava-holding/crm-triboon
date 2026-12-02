import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "./db/client";
import { MIGRATIONS_DIR } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, discoveryCandidates, discoveryJobs, discoveryResultHides, users } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;
const mig55 = `${MIGRATIONS_DIR}/0055_discovery_result_hides.sql`;

describe.skipIf(!url)("migration 0055 on pre-existing schema", () => {
  const { db, close } = createDb(url!);
  let requestId: number;
  let adminId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    const journal = JSON.parse(readFileSync(`${MIGRATIONS_DIR}/meta/_journal.json`, "utf8")) as { entries: { tag: string }[] };
    const idx55 = journal.entries.findIndex((e: { tag: string }) => e.tag === "0055_discovery_result_hides");
    const entriesBefore55 = journal.entries.slice(0, idx55);
    for (const entry of entriesBefore55) {
      const body = readFileSync(`${MIGRATIONS_DIR}/${entry.tag}.sql`, "utf8");
      for (const stmt of body.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
        await db.execute(sql.raw(stmt));
      }
    }
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    adminId = (await db.select({ id: users.id }).from(users).where(sql`username = 'admin'`))[0]!.id;
    const [req] = await db.insert(barterRequests).values({ code: "M55-OLD", title: "پیش از ۵۵" }).returning();
    requestId = req.id;
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", active: false, finishedAt: new Date() }).returning();
    await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId, name: "Pre", domain: "pre55.ir", source: "google", score: 70, status: "pending",
    });
    const body55 = readFileSync(mig55, "utf8");
    for (const stmt of body55.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
      await db.execute(sql.raw(stmt));
    }
  });

  afterAll(async () => { await close(); });

  it("creates discovery_result_hides on legacy schema with data intact", async () => {
    const [nReq] = await db.execute<{ n: number }>(sql`select count(*)::int n from barter_requests where code = 'M55-OLD'`);
    expect(nReq?.n).toBe(1);
    await db.insert(discoveryResultHides).values({ requestId, domain: "pre55.ir", hiddenBy: adminId });
    const [nHide] = await db.execute<{ n: number }>(sql`select count(*)::int n from discovery_result_hides`);
    expect((nHide?.n ?? 0) >= 1).toBe(true);
    const [nCand] = await db.execute<{ n: number }>(sql`select count(*)::int n from discovery_candidates where request_id = ${requestId}`);
    expect(nCand?.n).toBe(1);
  });
});