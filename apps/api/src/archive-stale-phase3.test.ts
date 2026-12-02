import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, dealLines, deals, leadMeetings, leads, suppliers, users } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("archive-stale uses unpipeline rules", () => {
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
  let adminId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    adminId = (await db.select({ id: users.id }).from(users).where(eq(users.username, "admin")))[0]!.id;
  });
  afterAll(async () => { await close(); });

  it("dryRun counts unchanged", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "STALE-1", title: "راکد" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "Stale", nameKey: "stale", domain: "stale.ir" }).returning();
    const old = new Date(Date.now() - 20 * 86_400_000);
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "queued", ownerId: adminId, createdAt: old }).returning();
    void l;
    const dry = await json(await call("/leads/archive-stale", { method: "POST", cookie: admin, body: { dryRun: true, days: 7 } }));
    expect(dry.dryRun).toBe(true);
    expect((dry.archive as number) >= 1).toBe(true);
    const [still] = await db.select().from(leads).where(eq(leads.supplierId, s.id));
    expect(still?.archivedAt).toBeNull();
  });

  it("blocks lead with open meeting and archives stale without bypass", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "STALE-2", title: "جلسه" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "MeetStale", nameKey: "meet-stale", domain: "meet-stale.ir" }).returning();
    const old = new Date(Date.now() - 20 * 86_400_000);
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "contacted", ownerId: adminId, createdAt: old }).returning();
    await db.insert(leadMeetings).values({ leadId: l.id, status: "scheduled", createdBy: adminId });
    const run = await json(await call("/leads/archive-stale", { method: "POST", cookie: admin, body: { dryRun: false, days: 7, leadIds: [l.id] } }));
    expect(run.blocked).toBe(1);
    expect(run.archived).toBe(0);
    const [after] = await db.select().from(leads).where(eq(leads.id, l.id));
    expect(after?.archivedAt).toBeNull();
    const ev = await db.execute<{ n: number }>(sql`select count(*)::int n from lead_events where lead_id = ${l.id} and type = 'archived'`);
    expect(ev[0]?.n).toBe(0);
  });

  it("archives stale lead with event and audit path", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "STALE-3", title: "اوکی" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "OkStale", nameKey: "ok-stale", domain: "ok-stale.ir" }).returning();
    const old = new Date(Date.now() - 20 * 86_400_000);
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "queued", ownerId: adminId, createdAt: old, nextFollowUpAt: new Date(Date.now() + 86_400_000) }).returning();
    const run = await json(await call("/leads/archive-stale", { method: "POST", cookie: admin, body: { dryRun: false, days: 7, leadIds: [l.id] } }));
    expect(run.archived).toBe(1);
    const [after] = await db.select().from(leads).where(eq(leads.id, l.id));
    expect(after?.archivedAt).not.toBeNull();
    expect(after?.nextFollowUpAt).toBeNull();
    const ev = await db.execute<{ note: string | null }>(sql`select note from lead_events where lead_id = ${l.id} and type = 'archived' order by at desc limit 1`);
    expect(ev[0]?.note).toContain("بایگانی");
  });

  it("explicit leadIds [] is noop; invalid id rejected", async () => {
    const bad = await call("/leads/archive-stale", { method: "POST", cookie: admin, body: { dryRun: false, leadIds: ["not-a-uuid"] } });
    expect(bad.status).toBe(400);
    const [r] = await db.insert(barterRequests).values({ code: "STALE-5", title: "خالی" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "Empty", nameKey: "empty", domain: "empty.ir" }).returning();
    const old = new Date(Date.now() - 20 * 86_400_000);
    const [keep] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "queued", ownerId: adminId, createdAt: old }).returning();
    const run = await json(await call("/leads/archive-stale", { method: "POST", cookie: admin, body: { dryRun: false, days: 7, leadIds: [] } }));
    expect(run.noop).toBe(true);
    expect(run.archived).toBe(0);
    const [other] = await db.select().from(leads).where(eq(leads.id, keep.id));
    expect(other?.archivedAt).toBeNull();
  });

  it("leadIds does not archive out-of-scope stale leads", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "STALE-6", title: "محدوده" }).returning();
    const [s1] = await db.insert(suppliers).values({ name: "Scope A", nameKey: "scope-a", domain: "scope-a.ir" }).returning();
    const [s2] = await db.insert(suppliers).values({ name: "Scope B", nameKey: "scope-b", domain: "scope-b.ir" }).returning();
    const old = new Date(Date.now() - 20 * 86_400_000);
    const [l1] = await db.insert(leads).values({ requestId: r.id, supplierId: s1.id, stage: "queued", ownerId: adminId, createdAt: old }).returning();
    const [l2] = await db.insert(leads).values({ requestId: r.id, supplierId: s2.id, stage: "queued", ownerId: adminId, createdAt: old }).returning();
    const run = await json(await call("/leads/archive-stale", { method: "POST", cookie: admin, body: { dryRun: false, days: 7, leadIds: [l1.id] } }));
    expect(run.archived).toBe(1);
    expect(run.blocked).toBe(0);
    const [after1, after2] = await Promise.all([
      db.select().from(leads).where(eq(leads.id, l1.id)),
      db.select().from(leads).where(eq(leads.id, l2.id)),
    ]);
    expect(after1[0]?.archivedAt).not.toBeNull();
    expect(after2[0]?.archivedAt).toBeNull();
  });

  it("deal blocks archive-stale forced id", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "STALE-4", title: "توافق" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "DealStale", nameKey: "deal-stale", domain: "deal-stale.ir" }).returning();
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "draft", ownerId: adminId }).returning();
    const [d] = await db.insert(deals).values({ supplierId: s.id, leadId: l.id, specialistId: adminId, dealDate: "2024-06-01", period: "1403-03", source: "manual" }).returning();
    await db.insert(dealLines).values({ dealId: d.id, kind: "other", amount: 1_000_000, providerOrgId: null });
    const run = await json(await call("/leads/archive-stale", { method: "POST", cookie: admin, body: { dryRun: false, days: 1, leadIds: [l.id] } }));
    expect(run.blocked).toBe(1);
  });
});