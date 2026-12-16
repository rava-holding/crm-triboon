import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { hashPassword } from "./lib/password";
import { barterRequests, leadMeetings, leadNotes, leads, suppliers, users } from "./db/schema";
import { unpipelinePost } from "./test-unpipeline-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("unpipeline phase 2 — modal tiers & owner", () => {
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
  let sara: string;
  let saraId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    adminId = (await db.select({ id: users.id }).from(users).where(eq(users.username, "admin")))[0]!.id;
    await db.insert(users).values({ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123"), isActive: true });
    sara = (await call("/auth/login", { method: "POST", body: { username: "sara", password: "sara-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    saraId = (await db.select({ id: users.id }).from(users).where(eq(users.username, "sara")))[0]!.id;
  });
  afterAll(async () => { await close(); });

  it("preview: simple only without owner, history or follow-up", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "BTR-S", title: "ساده" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "Simple Co", nameKey: "simple-co", domain: "simple-co.ir" }).returning({ id: suppliers.id });
    const [lead] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "queued", ownerId: null }).returning();
    const prev = await json(await call(`/leads/${lead.id}/unpipeline-preview`, { cookie: admin }));
    expect(prev).toMatchObject({ tier: "simple", reasonRequired: false });
    expect((await unpipelinePost(call, json, lead.id, admin)).status).toBe(200);
  });

  it("preview: warning when owner assigned without other activity", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "مسئول" } }));
    const [s] = await db.insert(suppliers).values({ name: "OwnOnly", nameKey: "own-only", domain: "own-only.ir" }).returning({ id: suppliers.id });
    await call(`/requests/${req.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } });
    const [lead] = await db.select().from(leads).where(and(eq(leads.requestId, req.id as number), eq(leads.supplierId, s.id)));
    const prev = await json(await call(`/leads/${lead.id}/unpipeline-preview`, { cookie: admin }));
    expect(prev.tier).toBe("warning");
    expect(prev.reasonRequired).toBe(true);
    expect((await call(`/leads/${lead.id}/unpipeline`, { method: "POST", cookie: admin, body: {} })).status).toBe(400);
  });

  it("preview: warning with mandatory reason for activity", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "هشدار" } }));
    const [s] = await db.insert(suppliers).values({ name: "Warn Co", nameKey: "warn-co", domain: "warn-co.ir" }).returning({ id: suppliers.id });
    await call(`/requests/${req.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } });
    const [lead] = await db.select().from(leads).where(and(eq(leads.requestId, req.id as number), eq(leads.supplierId, s.id)));
    await db.insert(leadNotes).values({ leadId: lead.id, supplierId: s.id, userId: adminId, kind: "message", body: "سلام", channel: "whatsapp", direction: "out" });
    const prev = await json(await call(`/leads/${lead.id}/unpipeline-preview`, { cookie: admin }));
    expect(prev.tier).toBe("warning");
    expect(prev.reasonRequired).toBe(true);
    expect((await call(`/leads/${lead.id}/unpipeline`, { method: "POST", cookie: admin, body: {} })).status).toBe(400);
    expect((await unpipelinePost(call, json, lead.id, admin, { reason: "دیگر اولویت نیست" })).status).toBe(200);
    const ev = await db.execute<{ note: string | null }>(sql`select note from lead_events where lead_id = ${lead.id} and type = 'archived' order by at desc limit 1`);
    expect(ev[0]?.note).toContain("دلیل");
  });

  it("forbidden with open meeting and clears follow-up on valid unpipeline", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "BTR-U2", title: "پیگیری" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "Fup Co", nameKey: "fup-co", domain: "fup-co.ir" }).returning({ id: suppliers.id });
    const fu = new Date(Date.now() + 86_400_000);
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "queued", ownerId: adminId, nextFollowUpAt: fu }).returning();
    const prev = await json(await call(`/leads/${l.id}/unpipeline-preview`, { cookie: admin }));
    expect(prev.tier).toBe("warning");
    expect(prev.nextFollowUpAt).toBeTruthy();
    expect((await unpipelinePost(call, json, l.id, admin, { reason: "تست پیگیری" })).status).toBe(200);
    const [after] = await db.select().from(leads).where(eq(leads.id, l.id));
    expect(after?.nextFollowUpAt).toBeNull();
    const [meet] = await db.insert(barterRequests).values({ code: "BTR-M2", title: "جلسه" }).returning();
    const [s2] = await db.insert(suppliers).values({ name: "Meet2", nameKey: "meet2", domain: "meet2.ir" }).returning({ id: suppliers.id });
    const [l2] = await db.insert(leads).values({ requestId: meet.id, supplierId: s2.id, stage: "meeting", ownerId: adminId }).returning();
    await db.insert(leadMeetings).values({ leadId: l2.id, status: "scheduled", createdBy: adminId });
    const block = await json(await call(`/leads/${l2.id}/unpipeline-preview`, { cookie: admin }));
    expect(block.tier).toBe("forbidden");
  });

  it("preserves owner on re-add when readder differs from assignee", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "مسئول" } }));
    await db.update(barterRequests).set({ assigneeId: saraId }).where(eq(barterRequests.id, req.id as number));
    const [s] = await db.insert(suppliers).values({ name: "Owner Co", nameKey: "owner-co", domain: "owner-co.ir" }).returning({ id: suppliers.id });
    await call(`/requests/${req.id}/leads`, { method: "POST", cookie: sara, body: { supplierIds: [s.id] } });
    const [lead] = await db.select().from(leads).where(and(eq(leads.requestId, req.id as number), eq(leads.supplierId, s.id)));
    expect(lead.ownerId).toBe(saraId);
    await unpipelinePost(call, json, lead.id, sara, { reason: "تست مالکیت" });
    await call(`/requests/${req.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } });
    const [after] = await db.select().from(leads).where(eq(leads.id, lead.id));
    expect(after?.ownerId).toBe(saraId);
  });

  it("reassigns owner when previous is inactive", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "غیرفعال" } }));
    const [s] = await db.insert(suppliers).values({ name: "Inact", nameKey: "inact", domain: "inact.ir" }).returning({ id: suppliers.id });
    const [lead] = await db.insert(leads).values({ requestId: req.id as number, supplierId: s.id, stage: "queued", ownerId: saraId, archivedAt: new Date() }).returning();
    await db.update(users).set({ isActive: false }).where(eq(users.id, saraId));
    await call(`/requests/${req.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } });
    const [after] = await db.select().from(leads).where(eq(leads.id, lead.id));
    expect(after?.ownerId).toBe(adminId);
    await db.update(users).set({ isActive: true }).where(eq(users.id, saraId));
  });

  it("rejects unpipeline when version stale after activity", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "نسخه" } }));
    const [s] = await db.insert(suppliers).values({ name: "Ver", nameKey: "ver", domain: "ver.ir" }).returning({ id: suppliers.id });
    await db.update(barterRequests).set({ assigneeId: null }).where(eq(barterRequests.id, req.id as number));
    const [lead] = await db.insert(leads).values({ requestId: req.id as number, supplierId: s.id, stage: "queued", ownerId: null }).returning();
    const prev = await json(await call(`/leads/${lead.id}/unpipeline-preview`, { cookie: admin }));
    await db.insert(leadNotes).values({ leadId: lead.id, supplierId: s.id, userId: adminId, kind: "note", body: "جدید" });
    const bad = await call(`/leads/${lead.id}/unpipeline`, { method: "POST", cookie: admin, body: { version: prev.version as string, reason: "دلیل تست" } });
    expect(bad.status).toBe(409);
    expect((await unpipelinePost(call, json, lead.id, admin, { reason: "دلیل تست" })).status).toBe(200);
  });

  it("rejects unpipeline POST without version", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "BTR-VER", title: "نسخه" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "Ver", nameKey: "ver2", domain: "ver2.ir" }).returning({ id: suppliers.id });
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "queued", ownerId: null }).returning();
    expect((await call(`/leads/${l.id}/unpipeline`, { method: "POST", cookie: admin, body: { reason: "دلیل" } })).status).toBe(400);
  });

  it("specialist without access gets 404 on preview", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "BTR-403", title: "دیگر" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "X", nameKey: "x", domain: "x.ir" }).returning({ id: suppliers.id });
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "queued", ownerId: adminId }).returning();
    expect((await call(`/leads/${l.id}/unpipeline-preview`, { cookie: sara })).status).toBe(404);
  });
});