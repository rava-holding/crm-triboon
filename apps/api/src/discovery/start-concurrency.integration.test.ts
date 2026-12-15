import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createSession, SESSION_COOKIE } from "../auth/session";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { barterRequests, discoveryJobs, users } from "../db/schema";
import { createServer } from "../server";
import * as snapshots from "../scoring/need-snapshot";
import { claimNextJob, enqueueJob, reclaimStaleJobs, requestCancel } from "./queue";
import { drainQueue } from "./runner";
import { useFetchTransportForTests } from "../lib/safe-fetch";

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("simultaneous discovery starts", () => {
  const { db, close } = createDb(url!);
  const deps = { db, secretKey: randomBytes(32), secureCookies: false };
  const { app } = createServer(deps);
  let cookies: string[];
  let ids: number[];
  const post = (cookie: string, path: string, body: unknown, method = "POST") =>
    app.request("/api/" + path, { method, headers: { cookie, "content-type": "application/json", origin: "http://localhost", "sec-fetch-site": "same-origin" }, body: JSON.stringify(body) });
  const start = (i: number, requestId: number, mode = "builtin") => post(cookies[i], "discovery/start", {
    requestId, mode, confirmedQueries: [`جعبه پیتزا مدل ${i}`],
    overrides: { maxResults: 1, sources: { google: true, ai: false, torob: false, emalls: false, custom: false, web: false } },
  });

  beforeAll(async () => {
    useFetchTransportForTests();
    vi.stubGlobal("fetch", async () => Response.json({ organic: [] }));
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const accounts = await db.insert(users).values(Array.from({ length: 10 }, (_, i) => ({
      username: "worker" + i, name: "کاربر " + i, role: "admin" as const, passwordHash: "-",
    }))).returning();
    cookies = await Promise.all(accounts.map(async u => SESSION_COOKIE + "=" + (await createSession(db, u.id, u.username)).token));
    for (const [k, value] of [["webSearchProvider", "serper"], ["webSearchKey", "test-key"]]) {
      expect((await post(cookies[0], "settings/discovery." + k, { value }, "PUT")).status).toBe(200);
    }
    ids = (await db.insert(barterRequests).values(Array.from({ length: 13 }, (_, i) => ({
      code: "Q-" + i, title: "جعبه پیتزا " + i,
    }))).returning()).map(r => r.id);
  });
  afterAll(async () => { vi.unstubAllGlobals(); await close(); });

  it.each([true, false])("ten users, shared request = %s", async (shared) => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const resolve = snapshots.resolveJobNeed;
    const spy = vi.spyOn(snapshots, "resolveJobNeed").mockImplementation(async (...args) => {
      await gate;
      return resolve(...args);
    });
    try {
      const starts = await Promise.all(cookies.map((_, i) => start(i, shared ? ids[0] : ids[i + 1])));
      const rows = (await db.select().from(discoveryJobs)).filter(r => r.active);
      if (shared) {
        expect(starts.filter(r => r.status === 202)).toHaveLength(1);
        const duplicates = starts.filter(r => r.status === 409);
        expect(duplicates).toHaveLength(9);
        for (const response of duplicates) expect(await response.json()).toMatchObject({ alreadyRunning: true });
        expect(rows).toHaveLength(1);
        expect(rows[0].checkpoint?.confirmedQueries).toEqual([`جعبه پیتزا مدل ${starts.findIndex(r => r.status === 202)}`]);
      } else {
        expect(starts.map(r => r.status)).toEqual(Array(10).fill(202));
        expect(rows.filter(r => r.status === "running")).toHaveLength(2);
        expect(rows.filter(r => r.status === "queued")).toHaveLength(8);
      }
    } finally {
      release();
      await drainQueue(deps, 60_000);
      spy.mockRestore();
    }
    const rows = await db.select().from(discoveryJobs);
    expect(rows.filter(r => (r.requestId === ids[0]) === shared)).toHaveLength(shared ? 1 : 10);
    expect(rows.every(r => r.attempts === 1 && !r.active && r.status === "done")).toBe(true);
  }, 75_000);

  it("ten agent starts converge on one task", async () => {
    const responses = await Promise.all(cookies.map((_, i) => start(i, ids[11], "agent")));
    expect(responses.filter(r => r.status === 202)).toHaveLength(1);
    expect(responses.filter(r => r.status === 200)).toHaveLength(9);
    expect(new Set(await Promise.all(responses.map(async r => (await r.json() as { jobId: number }).jobId))).size).toBe(1);
  });

  it("does not claim preparation, even after a crash", async () => {
    const id = await enqueueJob(db, { requestId: ids[12], query: "test", checkpoint: { preparing: true }, startedAt: new Date(Date.now() - 700_000) });
    expect(await claimNextJob(db)).toBeNull();
    await reclaimStaleJobs(db);
    expect((await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, id)))[0].status).toBe("failed");
    const retry = await enqueueJob(db, { requestId: ids[12], query: "retry" });
    expect(await requestCancel(db, retry)).toBe("cancelled");
  });
});
