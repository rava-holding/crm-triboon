import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import {
  barterRequests, callLogs, contacts, deals, dealLines, discoveryCandidates, discoveryJobs,
  leadMeetings, leadReactions, leads, suppliers, users,
} from "./db/schema";
import { unpipelinePost } from "./test-unpipeline-helpers";

const url = process.env.TEST_DATABASE_URL;

/** رگرسیون باقی‌مانده: سوابق، محدودیت‌ها، گروهی، شمارنده‌ها */
describe.skipIf(!url)("discovery pipeline regression", () => {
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

  it("preserves contacts, calls, owner, stage, messages, threads and reactions after unpipe and re-add", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "سوابق" } }));
    const requestId = req.id as number;
    const [s] = await db.insert(suppliers).values({ name: "Hist Co", nameKey: "hist-co", domain: "hist-co.ir" }).returning({ id: suppliers.id });
    const [ct] = await db.insert(contacts).values({ supplierId: s.id, name: "مخاطب آزما", phone: "09121111111", channel: "tel" }).returning({ id: contacts.id });
    await db.update(barterRequests).set({ assigneeId: adminId }).where(eq(barterRequests.id, requestId));
    const add = await json(await call(`/requests/${requestId}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } }));
    expect(add.added).toBe(1);
    const [lead] = await db.select().from(leads).where(and(eq(leads.requestId, requestId), eq(leads.supplierId, s.id)));
    await db.update(leads).set({ stage: "negotiating", ownerId: adminId }).where(eq(leads.id, lead.id));
    await db.insert(callLogs).values({ leadId: lead.id, supplierId: s.id, contactId: ct.id, userId: adminId, outcome: "talked", note: "تماس e2e", calledAt: new Date() });
    await call(`/leads/${lead.id}/notes`, { method: "POST", cookie: admin, body: { kind: "message", channel: "whatsapp", direction: "out", body: "پیام نمونه" } });
    const cmt = await json(await call(`/leads/${lead.id}/comments`, { method: "POST", cookie: admin, body: { body: "ترد تیمی" } }));
    const commentId = (cmt as { id?: number }).id;
    expect(commentId).toBeTruthy();
    await call(`/leads/${lead.id}/reactions`, { method: "POST", cookie: admin, body: { targetType: "comment", targetId: String(commentId), kind: "like" } });
    expect((await unpipelinePost(call, json, lead.id, admin, { reason: "تست رگرسیون e2e" })).status).toBe(200);
    const re = await json(await call(`/requests/${requestId}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } }));
    expect(re).toMatchObject({ reactivated: 1 });
    const [after] = await db.select().from(leads).where(eq(leads.id, lead.id));
    expect(after?.archivedAt).toBeNull();
    expect(after?.stage).toBe("negotiating");
    expect(after?.ownerId).toBe(adminId);
    const detail = await json(await call(`/leads/${lead.id}`, { cookie: admin }));
    expect(JSON.stringify(detail)).toContain("تماس e2e");
    expect(JSON.stringify(detail)).toContain("پیام نمونه");
    const comments = await json(await call(`/leads/${lead.id}/comments`, { cookie: admin }));
    expect(JSON.stringify(comments)).toContain("ترد تیمی");
    const rx = await db.select().from(leadReactions).where(eq(leadReactions.leadId, lead.id));
    expect(rx.some((r) => r.kind === "like")).toBe(true);
    const [cRow] = await db.select().from(contacts).where(eq(contacts.id, ct.id));
    expect(cRow?.phone).toBe("09121111111");
  });

  it("blocks unpipeline when an open meeting exists", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "BTR-M", title: "جلسه" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "Meet Co", nameKey: "meet-co", domain: "meet-co.ir" }).returning({ id: suppliers.id });
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "meeting", ownerId: adminId }).returning({ id: leads.id });
    await db.insert(leadMeetings).values({ leadId: l.id, status: "scheduled", createdBy: adminId });
    const prev = await json(await call(`/leads/${l.id}/unpipeline-preview`, { cookie: admin }));
    const res = await call(`/leads/${l.id}/unpipeline`, { method: "POST", cookie: admin, body: { version: prev.version, reason: "تست" } });
    expect(res.status).toBe(409);
    expect((await res.json() as { error?: string }).error).toMatch(/جلسه/);
  });

  it("blocks unpipeline when a deal exists for the lead", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "BTR-D", title: "توافق پیش‌نویس" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "Deal Co", nameKey: "deal-co", domain: "deal-co.ir" }).returning({ id: suppliers.id });
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "draft", ownerId: adminId }).returning({ id: leads.id });
    const [d] = await db.insert(deals).values({
      supplierId: s.id, leadId: l.id, specialistId: adminId, dealDate: "2024-01-01", period: "1404-01", source: "manual",
    }).returning({ id: deals.id });
    await db.insert(dealLines).values({ dealId: d.id, kind: "other", amount: 1_000_000, providerOrgId: null });
    const prev = await json(await call(`/leads/${l.id}/unpipeline-preview`, { cookie: admin }));
    const res = await call(`/leads/${l.id}/unpipeline`, { method: "POST", cookie: admin, body: { version: prev.version, reason: "تست" } });
    expect(res.status).toBe(409);
    expect((await res.json() as { error?: string }).error).toMatch(/توافق/);
  });

  it("bulk add mixed archived, active and new updates request and discovery counts", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "شمارنده" } }));
    const requestId = req.id as number;
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const domains = ["mix-new.ir", "mix-active.ir", "mix-arch.ir"] as const;
    const cands = await db.insert(discoveryCandidates).values([
      { jobId: job.id, requestId, name: "New", domain: domains[0], source: "google", score: 90, status: "pending" },
      { jobId: job.id, requestId, name: "Active", domain: domains[1], source: "google", score: 89, status: "pending" },
      { jobId: job.id, requestId, name: "Arch", domain: domains[2], source: "google", score: 88, status: "pending" },
    ]).returning({ id: discoveryCandidates.id, domain: discoveryCandidates.domain });
    await call("/discovery/decide", { method: "POST", cookie: admin, body: { ids: cands.map((c) => c.id), action: "approve" } });
    const disc0 = await json(await call(`/discovery/${requestId}`, { cookie: admin }));
    expect((disc0.added as { leadId: string | null }[]).filter((x) => x.leadId).length).toBe(3);
    const archRow = (disc0.added as { domain: string; supplierId: string | null; leadId: string | null }[]).find((x) => x.domain === domains[2]);
    const activeRow = (disc0.added as { domain: string; supplierId: string | null }[]).find((x) => x.domain === domains[1]);
    await unpipelinePost(call, json, archRow!.leadId!, admin, { reason: "تست گروهی" });
    const disc1 = await json(await call(`/discovery/${requestId}`, { cookie: admin }));
    expect((disc1.added as { leadId: string | null; domain: string }[]).find((x) => x.domain === domains[2])?.leadId).toBeNull();
    const req1 = await json(await call(`/requests/${requestId}`, { cookie: admin }));
    expect((req1.leads as { active: number }).active).toBe(2);
    const board = await json(await call(`/leads/board?requestId=${requestId}`, { cookie: admin }));
    const cards = Object.values(board.columns as Record<string, { total: number }>).reduce((n, c) => n + (c.total ?? 0), 0);
    expect(cards).toBe(2);
    const bulk = await json(await call(`/requests/${requestId}/leads`, {
      method: "POST", cookie: admin, body: { supplierIds: [archRow!.supplierId!, activeRow!.supplierId!] },
    }));
    expect(bulk).toMatchObject({ reactivated: 1, skippedActive: 1 });
    const req2 = await json(await call(`/requests/${requestId}`, { cookie: admin }));
    expect((req2.leads as { active: number }).active).toBe(3);
    const disc2 = await json(await call(`/discovery/${requestId}`, { cookie: admin }));
    expect((disc2.added as { leadId: string | null }[]).filter((x) => x.leadId).length).toBe(3);
    const board2 = await json(await call(`/leads/board?requestId=${requestId}`, { cookie: admin }));
    const cards2 = Object.values(board2.columns as Record<string, { total: number }>).reduce((n, c) => n + (c.total ?? 0), 0);
    expect(cards2).toBe(3);
  });
});