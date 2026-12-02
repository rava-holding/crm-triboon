import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { hashPassword } from "./lib/password";
import { discoveryCandidates, discoveryJobs, discoveryResultHides, leads, suppliers, users } from "./db/schema";
import { loadKnownDomainsForRequest } from "./discovery/known";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("discovery result hide / unhide", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json", origin: "http://localhost", "sec-fetch-site": "same-origin" } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as Record<string, unknown>;
  let admin: string;
  let sara: string;
  let reqA: number;
  let reqB: number;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await db.insert(users).values({ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") });
    sara = (await call("/auth/login", { method: "POST", body: { username: "sara", password: "sara-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    reqA = (await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "نیاز A" } }))).id as number;
    reqB = (await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "نیاز B" } }))).id as number;
  });
  afterAll(async () => { await close(); });

  it("hides pending and restores without changing candidate status", async () => {
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqA, status: "done", query: "q", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [c] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: reqA, name: "Pend", domain: "hide-pend.ir", source: "google", score: 80, status: "pending",
    }).returning({ id: discoveryCandidates.id });
    expect((await call(`/discovery/${reqA}/hide`, { method: "POST", cookie: admin, body: { keys: [`w:${c.id}`] } })).status).toBe(200);
    const disc1 = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    expect((disc1.candidates as { domain: string }[]).some((x) => x.domain === "hide-pend.ir")).toBe(false);
    expect((disc1.hidden as { domain: string }[]).some((x) => x.domain === "hide-pend.ir")).toBe(true);
    expect((disc1.groupCounts as { hidden: number }).hidden).toBe(1);
    const [st] = await db.select({ status: discoveryCandidates.status }).from(discoveryCandidates).where(eq(discoveryCandidates.id, c.id));
    expect(st?.status).toBe("pending");
    expect((await call(`/discovery/${reqA}/unhide`, { method: "POST", cookie: admin, body: { keys: ["h:hide-pend.ir"] } })).status).toBe(200);
    const disc2 = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    expect((disc2.candidates as { domain: string }[]).some((x) => x.domain === "hide-pend.ir")).toBe(true);
    const [st2] = await db.select({ status: discoveryCandidates.status }).from(discoveryCandidates).where(eq(discoveryCandidates.id, c.id));
    expect(st2?.status).toBe("pending");
  });

  it("hides approved in-pipeline without archiving lead", async () => {
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqA, status: "done", query: "q2", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [c] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: reqA, name: "Pipe", domain: "hide-pipe.ir", source: "google", score: 91, status: "approved",
    }).returning({ id: discoveryCandidates.id });
    const [s] = await db.insert(suppliers).values({ name: "Pipe Co", nameKey: "pipe-co", domain: "hide-pipe.ir" }).returning({ id: suppliers.id });
    await db.update(discoveryCandidates).set({ existingSupplierId: s.id }).where(eq(discoveryCandidates.id, c.id));
    const add = await json(await call(`/requests/${reqA}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } }));
    expect(add.added).toBe(1);
    const [lead] = await db.select().from(leads).where(and(eq(leads.requestId, reqA), eq(leads.supplierId, s.id)));
    await db.update(leads).set({ stage: "negotiating" }).where(eq(leads.id, lead!.id));
    expect((await call(`/discovery/${reqA}/hide`, { method: "POST", cookie: admin, body: { keys: [`a:c${c.id}`] } })).status).toBe(200);
    const afterLead = await db.select().from(leads).where(eq(leads.id, lead!.id));
    expect(afterLead[0]?.archivedAt).toBeNull();
    expect(afterLead[0]?.stage).toBe("negotiating");
    const disc = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    expect((disc.added as { domain: string }[]).some((x) => x.domain === "hide-pipe.ir")).toBe(false);
    await call(`/discovery/${reqA}/unhide`, { method: "POST", cookie: admin, body: { keys: ["h:hide-pipe.ir"] } });
    const disc2 = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    const row = (disc2.added as { domain: string; leadId: string | null; leadStage: string | null }[]).find((x) => x.domain === "hide-pipe.ir");
    expect(row?.leadId).toBe(lead!.id);
    expect(row?.leadStage).toBe("negotiating");
  });

  it("hides lead-only row without candidate", async () => {
    const [s] = await db.insert(suppliers).values({ name: "LeadOnly", nameKey: "lead-only", domain: "lead-only-hide.ir" }).returning({ id: suppliers.id });
    await call(`/requests/${reqA}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } });
    const [l] = await db.select().from(leads).where(and(eq(leads.requestId, reqA), eq(leads.supplierId, s.id)));
    const disc0 = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    const added = (disc0.added as { id: string; domain: string }[]).find((x) => x.domain === "lead-only-hide.ir");
    expect(added).toBeTruthy();
    expect((await call(`/discovery/${reqA}/hide`, { method: "POST", cookie: admin, body: { keys: [`a:${added!.id}`] } })).status).toBe(200);
    const known = await loadKnownDomainsForRequest(db, reqA);
    expect(known).toContain("lead-only-hide.ir");
    const disc1 = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    expect((disc1.added as { domain: string }[]).some((x) => x.domain === "lead-only-hide.ir")).toBe(false);
    await call(`/discovery/${reqA}/unhide`, { method: "POST", cookie: admin, body: { keys: [`a:${added!.id}`] } });
    const disc2 = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    expect((disc2.added as { domain: string }[]).some((x) => x.domain === "lead-only-hide.ir")).toBe(true);
    expect((await db.select().from(leads).where(eq(leads.id, l!.id)))[0]?.id).toBe(l!.id);
  });

  it("bulk hide/unhide and other request isolation", async () => {
    const [jobB] = await db.insert(discoveryJobs).values({ requestId: reqB, status: "done", query: "qb", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [cB] = await db.insert(discoveryCandidates).values({
      jobId: jobB.id, requestId: reqB, name: "B", domain: "other-req.ir", source: "google", score: 70, status: "pending",
    }).returning({ id: discoveryCandidates.id });
    const [jobA] = await db.insert(discoveryJobs).values({ requestId: reqA, status: "done", query: "qa", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [c1, c2] = await db.insert(discoveryCandidates).values([
      { jobId: jobA.id, requestId: reqA, name: "X", domain: "bulk-1.ir", source: "google", score: 60, status: "pending" },
      { jobId: jobA.id, requestId: reqA, name: "Y", domain: "bulk-2.ir", source: "google", score: 59, status: "pending" },
    ]).returning({ id: discoveryCandidates.id });
    const bulk = await json(await call(`/discovery/${reqA}/hide`, { method: "POST", cookie: admin, body: { keys: [`w:${c1.id}`, `w:${c2.id}`] } }));
    expect(bulk).toMatchObject({ hidden: 2 });
    const discB = await json(await call(`/discovery/${reqB}`, { cookie: admin }));
    expect((discB.candidates as { domain: string }[]).some((x) => x.domain === "other-req.ir")).toBe(true);
    const nB = await db.select().from(discoveryResultHides).where(eq(discoveryResultHides.requestId, reqB));
    expect(nB.length).toBe(0);
    await call(`/discovery/${reqA}/unhide`, { method: "POST", cookie: admin, body: { keys: ["h:bulk-1.ir", "h:bulk-2.ir"] } });
    const discA = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    expect((discA.candidates as { domain: string }[]).length).toBeGreaterThanOrEqual(2);
    expect(cB.id).toBeTruthy();
  });

  it("rejected stays rejected after hide/unhide; separate from reject restore", async () => {
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqA, status: "done", query: "qr", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [c] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: reqA, name: "Rej", domain: "hide-rej.ir", source: "google", score: 40, status: "rejected",
    }).returning({ id: discoveryCandidates.id });
    await call(`/discovery/${reqA}/hide`, { method: "POST", cookie: admin, body: { keys: [`r:${c.id}`] } });
    const disc = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    expect((disc.rejected as { domain: string }[]).some((x) => x.domain === "hide-rej.ir")).toBe(false);
    await call(`/discovery/${reqA}/unhide`, { method: "POST", cookie: admin, body: { keys: [`r:${c.id}`] } });
    const disc2 = await json(await call(`/discovery/${reqA}`, { cookie: admin }));
    expect((disc2.rejected as { domain: string }[]).some((x) => x.domain === "hide-rej.ir")).toBe(true);
    const [st] = await db.select({ status: discoveryCandidates.status }).from(discoveryCandidates).where(eq(discoveryCandidates.id, c.id));
    expect(st?.status).toBe("rejected");
  });

  it("specialist without assignment cannot hide", async () => {
    const req = (await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "نیاز سارا" } }))).id as number;
    const [job] = await db.insert(discoveryJobs).values({ requestId: req, status: "done", query: "q", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [c] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: req, name: "Z", domain: "forbidden-hide.ir", source: "google", score: 50, status: "pending",
    }).returning({ id: discoveryCandidates.id });
    expect((await call(`/discovery/${req}/hide`, { method: "POST", cookie: sara, body: { keys: [`w:${c.id}`] } })).status).toBe(403);
  });

  it("hide does not change request active lead count", async () => {
    const before = await json(await call(`/requests/${reqA}`, { cookie: admin }));
    const active = (before.leads as { active: number }).active;
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqA, status: "done", query: "qc", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [c] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: reqA, name: "Cnt", domain: "hide-cnt.ir", source: "google", score: 80, status: "approved",
    }).returning({ id: discoveryCandidates.id });
    const [s] = await db.insert(suppliers).values({ name: "Cnt Co", nameKey: "cnt-co", domain: "hide-cnt.ir" }).returning({ id: suppliers.id });
    await db.update(discoveryCandidates).set({ existingSupplierId: s.id }).where(eq(discoveryCandidates.id, c.id));
    await call(`/requests/${reqA}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } });
    const mid = await json(await call(`/requests/${reqA}`, { cookie: admin }));
    expect((mid.leads as { active: number }).active).toBeGreaterThan(active);
    const activeAfterAdd = (mid.leads as { active: number }).active;
    await call(`/discovery/${reqA}/hide`, { method: "POST", cookie: admin, body: { keys: [`a:c${c.id}`] } });
    const after = await json(await call(`/requests/${reqA}`, { cookie: admin }));
    expect((after.leads as { active: number }).active).toBe(activeAfterAdd);
  });

  it("known domains include hidden for rediscovery skip", async () => {
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqA, status: "done", query: "qk", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [c] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: reqA, name: "K", domain: "known-hide.ir", source: "google", score: 77, status: "pending",
    }).returning({ id: discoveryCandidates.id });
    await call(`/discovery/${reqA}/hide`, { method: "POST", cookie: admin, body: { keys: [`w:${c.id}`] } });
    const known = await loadKnownDomainsForRequest(db, reqA);
    expect(known).toContain("known-hide.ir");
  });
});