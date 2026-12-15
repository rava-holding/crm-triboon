import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, discoveryCandidates, discoveryJobs, leadNotes, leads, suppliers, users } from "./db/schema";
import { unpipelinePost } from "./test-unpipeline-helpers";

const url = process.env.TEST_DATABASE_URL;

/** چرخه: کشف (mock) → افزودن → خارج کردن → بازیابی؛ بدون تکرار سرنخ */
describe.skipIf(!url)("discovery add / unpipeline / re-add cycle", () => {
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
  let reqId: number;
  let supplierId: string;
  let leadId: string;
  let candId: number;

  const storedReport = () => ({
    web: {
      id: candId, score: 90, seoFacts: { reportageHosts: 2 },
      seoSections: { backlink_evidence: { status: "done" } },
      seoAnalysis: { analyzedAt: "2026-01-03T00:00:00Z" },
    },
  });
  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    adminId = (await db.select({ id: users.id }).from(users).where(eq(users.username, "admin")))[0]!.id;
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "تست چرخه کشف" } }));
    reqId = req.id as number;
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqId, status: "done", query: "mock", active: false, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [cand] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: reqId, name: "فروشگاه آزما", domain: "cycle-mock.ir", city: "تهران", source: "google", score: 90, status: "pending",
      facts: { enrichment: { sections: { backlink_evidence: { status: "done" } } }, seo: { reportageHosts: 2 }, seoAnalysis: { analyzedAt: "2026-01-03T00:00:00Z" } },
    }).returning({ id: discoveryCandidates.id });
    candId = cand.id;
    const decide = await json(await call("/discovery/decide", { method: "POST", cookie: admin, body: { ids: [candId], action: "approve" } }));
    expect(decide).toMatchObject({ decided: 1, leadsCreated: 1 });
    const disc = await json(await call(`/discovery/${reqId}`, { cookie: admin }));
    const row = (disc.added as { domain: string; leadId: string | null; supplierId: string | null }[]).find((x) => x.domain === "cycle-mock.ir");
    expect(row).toMatchObject(storedReport());
    expect(row?.leadId).toBeTruthy();
    expect(row?.supplierId).toBeTruthy();
    supplierId = row!.supplierId!;
    leadId = row!.leadId!;
    const [sup] = await db.select({ id: suppliers.id }).from(suppliers).where(sql`domain = 'cycle-mock.ir'`);
    expect(sup?.id).toBe(supplierId);
    await db.update(leads).set({ ownerId: adminId }).where(eq(leads.id, leadId));
    await db.update(barterRequests).set({ assigneeId: adminId }).where(eq(barterRequests.id, reqId));
    await db.insert(leadNotes).values({ leadId, supplierId, kind: "note", body: "یادداشت قبل از خارج شدن" });
  });
  afterAll(async () => { await close(); });

  it("unpipeline clears active lead in discovery added but keeps supplier", async () => {
    for (const path of [`/leads/${leadId}`, `/leads/${leadId}/unpipeline-preview`]) {
      expect(await json(await call(path, { cookie: admin }))).toMatchObject({ discovery: { candidateId: candId, requestId: reqId } });
    }
    expect((await unpipelinePost(call, json, leadId, admin, { reason: "تست چرخه" })).status).toBe(200);
    const disc = await json(await call(`/discovery/${reqId}`, { cookie: admin }));
    const row = (disc.added as { domain: string; leadId: string | null; supplierId: string | null }[]).find((x) => x.domain === "cycle-mock.ir");
    expect(row).toMatchObject(storedReport());
    expect(row?.leadId).toBeNull();
    expect(row?.supplierId).toBe(supplierId);
    const [lead] = await db.select().from(leads).where(sql`id = ${leadId}::uuid`);
    expect(lead?.archivedAt).not.toBeNull();
    const n = await db.execute<{ n: number }>(sql`select count(*)::int n from leads where request_id = ${reqId} and supplier_id = ${supplierId}::uuid`);
    expect(n[0]?.n).toBe(1);
  });

  it("re-add via /requests/:id/leads reactivates same lead and preserves notes", async () => {
    const r = await json(await call(`/requests/${reqId}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [supplierId] } }));
    expect(r).toMatchObject({ added: 1, reactivated: 1, created: 0 });
    const disc = await json(await call(`/discovery/${reqId}`, { cookie: admin }));
    const row = (disc.added as { domain: string; leadId: string | null }[]).find((x) => x.domain === "cycle-mock.ir");
    expect(row).toMatchObject(storedReport());
    expect(row?.leadId).toBe(leadId);
    const notes = await db.execute<{ body: string }>(sql`select body from lead_notes where lead_id = ${leadId}::uuid`);
    expect(notes.some((x) => x.body === "یادداشت قبل از خارج شدن")).toBe(true);
    expect((await db.execute<{ n: number }>(sql`select count(*)::int n from leads where request_id = ${reqId} and supplier_id = ${supplierId}::uuid`))[0]?.n).toBe(1);
  });

  it("second unpipeline and re-add repeats without duplicate leads", async () => {
    await unpipelinePost(call, json, leadId, admin, { reason: "تست چرخه" });
    const again = await json(await call(`/requests/${reqId}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [supplierId] } }));
    expect(again).toMatchObject({ reactivated: 1 });
    expect((await db.execute<{ n: number }>(sql`select count(*)::int n from leads where request_id = ${reqId} and supplier_id = ${supplierId}::uuid`))[0]?.n).toBe(1);
  });

  it("active lead cannot be added twice (skippedActive)", async () => {
    const dup = await json(await call(`/requests/${reqId}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [supplierId] } }));
    expect(dup).toMatchObject({ added: 0, skippedActive: 1 });
  });

  it("candidate stays approved after unpipeline", async () => {
    const [c] = await db.select({ status: discoveryCandidates.status }).from(discoveryCandidates).where(sql`id = ${candId}`);
    expect(c?.status).toBe("approved");
  });

  it("lead-only row in added (no discovery candidate) can re-add after unpipeline", async () => {
    const [req2] = await db.insert(barterRequests).values({ code: "BTR-C2", title: "نیاز دوم" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "فقط پایپ‌لاین", nameKey: "lead-only", domain: "lead-only.ir" }).returning({ id: suppliers.id });
    const [l] = await db.insert(leads).values({ requestId: req2.id, supplierId: s.id, stage: "queued", ownerId: adminId }).returning({ id: leads.id });
    await db.update(barterRequests).set({ assigneeId: adminId }).where(eq(barterRequests.id, req2.id));
    await db.insert(leadNotes).values({ leadId: l.id, supplierId: s.id, kind: "note", body: "سابقه" });
    expect((await unpipelinePost(call, json, l.id, admin, { reason: "تست چرخه" })).status).toBe(200);
    const disc = await json(await call(`/discovery/${req2.id}`, { cookie: admin }));
    const row = (disc.added as { domain: string; leadId: string | null; supplierId: string | null }[]).find((x) => x.domain === "lead-only.ir");
    expect(row?.leadId ?? null).toBeNull();
    expect(row?.supplierId).toBe(s.id);
    const back = await json(await call(`/requests/${req2.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [s.id] } }));
    expect(back).toMatchObject({ reactivated: 1 });
    expect((await db.execute<{ n: number }>(sql`select count(*)::int n from leads where id = ${l.id}::uuid`))[0]?.n).toBe(1);
  });
});