import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { aiUsage, barterRequests, discoveryJobs } from "../db/schema";
import { attachPreJobAiUsage } from "./job-cost";
import type { AppDeps } from "../context";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("attachPreJobAiUsage", () => {
  const { db, close } = createDb(url!);
  let deps: AppDeps;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    deps = { db, secretKey: randomBytes(32), secureCookies: false };
  });
  afterAll(async () => { await close(); });

  it("links only explicit record ids (no cross-job double attach)", async () => {
    const uid = (await db.execute<{ id: string }>(sql`select id from users limit 1`))[0].id;
    const [a] = await db.insert(barterRequests).values({ code: "PJ-A", title: "الف", status: "open", createdBy: uid }).returning({ id: barterRequests.id });
    const [b] = await db.insert(barterRequests).values({ code: "PJ-B", title: "ب", status: "open", createdBy: uid }).returning({ id: barterRequests.id });
    const [jobA] = await db.insert(discoveryJobs).values({ requestId: a.id, query: "a", status: "queued" }).returning({ id: discoveryJobs.id });
    const [jobB] = await db.insert(discoveryJobs).values({ requestId: b.id, query: "b", status: "queued" }).returning({ id: discoveryJobs.id });
    const [u1] = await db.insert(aiUsage).values({ purpose: "query_gen", model: "m/a", promptTokens: 10, completionTokens: 5, costUsd: "0.00001", requestId: a.id }).returning({ id: aiUsage.id });
    const [u2] = await db.insert(aiUsage).values({ purpose: "query_gen", model: "m/a", promptTokens: 10, completionTokens: 5, costUsd: "0.00002", requestId: b.id }).returning({ id: aiUsage.id });

    expect(await attachPreJobAiUsage(deps, jobA.id, a.id, [u1.id])).toBe(1);
    expect(await attachPreJobAiUsage(deps, jobB.id, b.id, [u2.id])).toBe(1);
    expect(await attachPreJobAiUsage(deps, jobB.id, b.id, [u1.id])).toBe(0);

    const rows = await db.select({ id: aiUsage.id, jobId: aiUsage.jobId }).from(aiUsage).where(sql`${aiUsage.id} in (${u1.id}, ${u2.id})`);
    expect(rows.find((r) => r.id === u1.id)?.jobId).toBe(jobA.id);
    expect(rows.find((r) => r.id === u2.id)?.jobId).toBe(jobB.id);
  });

  it("legacy fallback does not re-link rows already assigned", async () => {
    const uid = (await db.execute<{ id: string }>(sql`select id from users limit 1`))[0].id;
    const [req] = await db.insert(barterRequests).values({ code: "PJ-C", title: "ج", status: "open", createdBy: uid }).returning({ id: barterRequests.id });
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, query: "c", status: "queued" }).returning({ id: discoveryJobs.id, startedAt: discoveryJobs.startedAt });
    const [u] = await db.insert(aiUsage).values({ purpose: "query_gen", model: "m/a", promptTokens: 1, completionTokens: 1, costUsd: "0.00001", requestId: req.id, jobId: job.id }).returning({ id: aiUsage.id });
    expect(await attachPreJobAiUsage(deps, job.id, req.id)).toBe(0);
    const [row] = await db.select({ jobId: aiUsage.jobId }).from(aiUsage).where(eq(aiUsage.id, u.id));
    expect(row.jobId).toBe(job.id);
  });
});