try { process.loadEnvFile(new URL("../../../.env", import.meta.url).pathname); } catch { /* */ }
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { join } from "node:path";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { assertIsolatedTestDatabase } from "../test-db-guard";
import { barterRequests, discoveryCandidates, discoveryJobs, users } from "../db/schema";
import { randomBytes } from "node:crypto";

const url = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);

describe.skipIf(!url)("main preservation (scenario 72)", () => {
  const { db, close } = createDb(url!);
  const deps = { db, secretKey: randomBytes(32), secureCookies: false };
  const app = createApp(deps);
  let cookie = "";

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "mp72", password: "mp72-pass-12345", name: "حفظ" });
    const login = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "mp72", password: "mp72-pass-12345" }),
    });
    cookie = login.headers.get("set-cookie")!.split(";")[0];
  });
  afterAll(async () => close());

  it("keeps soft-delete column and discovery votes migration artifacts", async () => {
    const mig72 = join(process.cwd(), "drizzle/0072_discovery_votes.sql");
    expect(existsSync(mig72)).toBe(true);
    const cols = await db.execute(sql`
      select column_name from information_schema.columns
      where table_name='users' and column_name='deleted_at'`);
    expect(cols.length).toBe(1);
    const votes = await db.execute(sql`
      select to_regclass('public.discovery_votes') is not null as ok`);
    expect((votes[0] as { ok: boolean }).ok).toBe(true);
  });

  it("vote API works after preservation stack", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "V72", title: "رأی" }).returning();
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, status: "done", query: "q", active: false }).returning();
    const [c] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: req.id, name: "x", domain: "v72.example", source: "google", score: 1, status: "pending",
    }).returning();
    const res = await app.request(`/api/discovery/${req.id}/candidates/${c.id}/vote`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", origin: "http://localhost", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ vote: 1 }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { vote: number };
    expect(body.vote).toBe(1);
    const rows = await db.execute(sql`select vote from discovery_votes where candidate_id=${c.id}`);
    expect((rows[0] as { vote: number }).vote).toBe(1);
  });

  it("soft-deleted user stays inactive constraint", async () => {
    const [u] = await db.select().from(users).where(eq(users.username, "mp72")).limit(1);
    await db.execute(sql`update users set deleted_at=now(), is_active=false where id=${u.id}`);
    const chk = await db.execute(sql`select deleted_at is not null as d from users where id=${u.id}`);
    expect((chk[0] as { d: boolean }).d).toBe(true);
  });
});