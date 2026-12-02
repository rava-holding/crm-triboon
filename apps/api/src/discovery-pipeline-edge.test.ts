import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, discoveryCandidates, discoveryJobs, leads, suppliers, users } from "./db/schema";
import { unpipelinePost } from "./test-unpipeline-helpers";

const url = process.env.TEST_DATABASE_URL;

/** موارد تکمیلی: DNC، هم‌زمانی، نیاز دیگر، توافق — بدون تکرار چرخهٔ اصلی */
describe.skipIf(!url)("discovery pipeline edge cases", () => {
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
  let adminId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const { hashPassword } = await import("./lib/password");
    await db.insert(users).values({ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    sara = (await call("/auth/login", { method: "POST", body: { username: "sara", password: "sara-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    adminId = (await db.select({ id: users.id }).from(users).where(eq(users.username, "admin")))[0]!.id;
  });
  afterAll(async () => { await close(); });

  it("DNC supplier cannot be re-added to pipeline", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "DNC تست" } }));
    const [s] = await db.insert(suppliers).values({ name: "DNC Shop", nameKey: "dnc-shop", domain: "dnc-shop.ir", doNotContact: true }).returning({ id: suppliers.id });
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id as number, status: "done", query: "x", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [cand] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: req.id as number, name: "DNC", domain: "dnc-shop.ir", source: "google", score: 80, status: "pending", existingSupplierId: s.id,
    }).returning({ id: discoveryCandidates.id });
    const decide = await json(await call("/discovery/decide", { method: "POST", cookie: admin, body: { ids: [cand.id], action: "approve" } }));
    expect(decide.skippedDnc).toBe(1);
    expect(decide.leadsCreated).toBe(0);
    const r = await json(await call(`/requests/${req.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } }));
    expect(r).toMatchObject({ added: 0, skippedDnc: 1 });
  });

  it("parallel re-add requests still yield one lead", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "هم‌زمانی" } }));
    const requestId = req.id as number;
    const [s] = await db.insert(suppliers).values({ name: "Race", nameKey: "race-shop", domain: "race-shop.ir" }).returning({ id: suppliers.id });
    const [l] = await db.insert(leads).values({ requestId, supplierId: s.id, stage: "contacted", ownerId: adminId }).returning({ id: leads.id });
    await db.update(leads).set({ archivedAt: new Date() }).where(eq(leads.id, l.id));
    const [a, b] = await Promise.all([
      call(`/requests/${requestId}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } }),
      call(`/requests/${requestId}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } }),
    ]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    const n = (await db.execute<{ n: number }>(sql`select count(*)::int n from leads where request_id = ${requestId} and supplier_id = ${s.id}::uuid`))[0]!.n;
    expect(n).toBe(1);
    const ids = await db.execute<{ id: string; archived: string | null }>(sql`select id, archived_at archived from leads where request_id = ${requestId} and supplier_id = ${s.id}::uuid`);
    expect(ids.filter((x) => !x.archived)).toHaveLength(1);
    expect(ids[0]!.id).toBe(l.id);
  });

  it("unpipeline on one request does not touch lead on another request", async () => {
    const [s] = await db.insert(suppliers).values({ name: "Shared", nameKey: "shared-co", domain: "shared-co.ir" }).returning({ id: suppliers.id });
    const [r1] = await db.insert(barterRequests).values({ code: "BTR-A", title: "نیاز الف" }).returning({ id: barterRequests.id });
    const [r2] = await db.insert(barterRequests).values({ code: "BTR-B", title: "نیاز ب" }).returning({ id: barterRequests.id });
    const [l1] = await db.insert(leads).values({ requestId: r1.id, supplierId: s.id, stage: "queued", ownerId: adminId }).returning({ id: leads.id });
    const [l2] = await db.insert(leads).values({ requestId: r2.id, supplierId: s.id, stage: "negotiating", ownerId: adminId }).returning({ id: leads.id });
    await unpipelinePost(call, json, l1.id, admin, { reason: "تست نیاز دیگر" });
    const [after] = await db.select({ archivedAt: leads.archivedAt, stage: leads.stage }).from(leads).where(eq(leads.id, l2.id));
    expect(after?.archivedAt).toBeNull();
    expect(after?.stage).toBe("negotiating");
  });

  it("won lead cannot unpipeline", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "BTR-W", title: "توافق" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "Won Co", nameKey: "won-co", domain: "won-co.ir" }).returning({ id: suppliers.id });
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "won", ownerId: adminId }).returning({ id: leads.id });
    const prev = await json(await call(`/leads/${l.id}/unpipeline-preview`, { cookie: admin }));
    expect((await call(`/leads/${l.id}/unpipeline`, { method: "POST", cookie: admin, body: { version: prev.version, reason: "تست" } })).status).toBe(409);
  });

  it("specialist without ownership gets 403 on unpipeline", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "BTR-O", title: "مالکیت" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "Own", nameKey: "own-co", domain: "own-co.ir" }).returning({ id: suppliers.id });
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "queued", ownerId: adminId }).returning({ id: leads.id });
    expect((await call(`/leads/${l.id}/unpipeline`, { method: "POST", cookie: sara, body: { version: "queued|||||a:|om:0|d:0" } })).status).toBe(403);
  });

  it("discovery added payload includes supplierId for approved candidate", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "supplierId" } }));
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id as number, status: "done", query: "q", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [cand] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: req.id as number, name: "Sup", domain: "sup-id.ir", source: "google", score: 88, status: "pending",
    }).returning({ id: discoveryCandidates.id });
    await call("/discovery/decide", { method: "POST", cookie: admin, body: { ids: [cand.id], action: "approve" } });
    const lid = (await db.execute<{ id: string }>(sql`select l.id from leads l join suppliers s on s.id = l.supplier_id where s.domain = 'sup-id.ir' and l.request_id = ${req.id}`))[0]!.id;
    await unpipelinePost(call, json, lid, admin, { reason: "تست" });
    const row = ((await json(await call(`/discovery/${req.id}`, { cookie: admin }))).added as { domain: string; supplierId: string | null; leadId: string | null }[]).find((x) => x.domain === "sup-id.ir");
    expect(row?.supplierId).toBeTruthy();
    expect(row?.leadId).toBeNull();
  });
});