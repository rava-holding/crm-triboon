import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { barterRequests, discoveryCandidates, discoveryJobs, leadNotes, leads, suppliers, users } from "../db/schema";
import { loadDiscoverySupplierContext } from "./supplier-context";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("loadDiscoverySupplierContext", () => {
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

  it("returns empty web history for domain never discovered on web", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "BTR-H0", title: "نیاز تست" }).returning({ id: barterRequests.id });
    const ctx = await loadDiscoverySupplierContext(db, req.id, ["never-web.ir"], []);
    expect(ctx.historyByDomain["never-web.ir"].webDiscoveryCount).toBe(0);
    expect(ctx.historyByDomain["never-web.ir"].runs).toEqual([]);
  });

  it("counts web discoveries and separates this request vs other", async () => {
    const [req1] = await db.insert(barterRequests).values({ code: "BTR-H1", title: "نیاز یک" }).returning({ id: barterRequests.id });
    const [req2] = await db.insert(barterRequests).values({ code: "BTR-H2", title: "نیاز دو" }).returning({ id: barterRequests.id });
    const [j1] = await db.insert(discoveryJobs).values({ requestId: req1.id, query: "q", status: "done", startedBy: adminId }).returning({ id: discoveryJobs.id });
    const [j2] = await db.insert(discoveryJobs).values({ requestId: req2.id, query: "q", status: "done", startedBy: adminId }).returning({ id: discoveryJobs.id });
    await db.insert(discoveryCandidates).values([
      { jobId: j1.id, requestId: req1.id, name: "Shop", domain: "hist-shop.ir", source: "torob", score: 80, status: "pending" },
      { jobId: j2.id, requestId: req2.id, name: "Shop", domain: "hist-shop.ir", source: "emalls", score: 70, status: "approved" },
    ]);
    const ctx = await loadDiscoverySupplierContext(db, req1.id, ["hist-shop.ir"], []);
    expect(ctx.historyByDomain["hist-shop.ir"].webDiscoveryCount).toBe(2);
    expect(ctx.historyByDomain["hist-shop.ir"].runs.filter((r) => r.scope === "this_request")).toHaveLength(1);
    expect(ctx.historyByDomain["hist-shop.ir"].runs.filter((r) => r.scope === "other_request")).toHaveLength(1);
    expect(ctx.historyByDomain["hist-shop.ir"].lastWebDiscoveryBy).toBe("مدیر");
  });

  it("ignores internal-only discovery sources in history", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "BTR-H3", title: "نیاز داخلی" }).returning({ id: barterRequests.id });
    const [j] = await db.insert(discoveryJobs).values({ requestId: req.id, query: "q", status: "done", startedBy: adminId }).returning({ id: discoveryJobs.id });
    await db.insert(discoveryCandidates).values({
      jobId: j.id, requestId: req.id, name: "داخلی", domain: "crm-only.ir", source: "history+internal", score: 50, status: "pending",
    });
    const ctx = await loadDiscoverySupplierContext(db, req.id, ["crm-only.ir"], []);
    expect(ctx.historyByDomain["crm-only.ir"].webDiscoveryCount).toBe(0);
  });

  it("lists active pipeline leads per supplier with last action", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "BTR-H4", title: "نیاز پایپ" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "Pipe Co", nameKey: "pipe-co", domain: "pipe-co.ir" }).returning({ id: suppliers.id });
    const [l] = await db.insert(leads).values({ requestId: req.id, supplierId: s.id, stage: "negotiating", ownerId: adminId }).returning({ id: leads.id });
    await db.insert(leadNotes).values({ leadId: l.id, supplierId: s.id, userId: adminId, kind: "note", body: "یادداشت آزما" });
    const ctx = await loadDiscoverySupplierContext(db, req.id, ["pipe-co.ir"], [s.id]);
    expect(ctx.pipelineBySupplier[s.id]).toHaveLength(1);
    expect(ctx.pipelineBySupplier[s.id][0].lastActionKind).toBe("note");
    expect(ctx.pipelineBySupplier[s.id][0].isCurrentRequest).toBe(true);
  });

  it("excludes won and lost leads from pipeline batch", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "BTR-H5B", title: "بسته" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "Closed Co", nameKey: "closed-co", domain: "closed-co.ir" }).returning({ id: suppliers.id });
    await db.insert(leads).values({ requestId: req.id, supplierId: s.id, stage: "won", ownerId: adminId });
    const ctx = await loadDiscoverySupplierContext(db, req.id, ["closed-co.ir"], [s.id]);
    expect(ctx.pipelineBySupplier[s.id] ?? []).toHaveLength(0);
  });

  it("excludes archived leads from pipeline batch", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "BTR-H5", title: "آرشیو" }).returning({ id: barterRequests.id });
    const [s] = await db.insert(suppliers).values({ name: "Arch Co", nameKey: "arch-co", domain: "arch-co.ir" }).returning({ id: suppliers.id });
    await db.insert(leads).values({ requestId: req.id, supplierId: s.id, stage: "queued", ownerId: adminId, archivedAt: new Date() });
    const ctx = await loadDiscoverySupplierContext(db, req.id, ["arch-co.ir"], [s.id]);
    expect(ctx.pipelineBySupplier[s.id] ?? []).toHaveLength(0);
  });

  it("includes supplierContext on GET discovery", async () => {
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "API ctx" } }));
    const requestId = req.id as number;
    const [j] = await db.insert(discoveryJobs).values({ requestId, query: "q", status: "done", startedBy: adminId }).returning({ id: discoveryJobs.id });
    await db.insert(discoveryCandidates).values({
      jobId: j.id, requestId, name: "X", domain: "api-ctx.ir", source: "torob", score: 60, status: "pending",
    });
    const disc = await json(await call(`/discovery/${requestId}`, { cookie: admin }));
    expect(disc.supplierContext).toBeTruthy();
    expect((disc.jobHistory as { resultCount: number }[])[0]?.resultCount).toBe(1);
  });
});