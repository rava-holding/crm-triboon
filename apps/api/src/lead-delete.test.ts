import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, callLogs, deals, leads, suppliers, users } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("DELETE /leads/:id", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        origin: "http://localhost",
        "sec-fetch-site": "same-origin",
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

  let adminCookie: string;
  let specialistCookie: string;
  let adminId: string;
  let specialistId: string;
  let reqId: number;
  let supId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    adminCookie = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    adminId = (await db.select({ id: users.id }).from(users).where(eq(users.username, "admin")))[0]!.id;

    const uRes = await call("/users", {
      method: "POST",
      cookie: adminCookie,
      body: { username: "spec1", name: "کارشناس", password: "spec-pass-123", role: "specialist" },
    });
    expect(uRes.status).toBe(201);
    specialistCookie = (await call("/auth/login", { method: "POST", body: { username: "spec1", password: "spec-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    specialistId = (await db.select({ id: users.id }).from(users).where(eq(users.username, "spec1")))[0]!.id;

    const [r] = await db.insert(barterRequests).values({ code: "DEL-1", assigneeId: specialistId, title: "نیاز تست حذف" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "تأمین‌کننده تست", nameKey: "تامینکنندهتست", domain: "del-test.ir" }).returning();
    reqId = r.id;
    supId = s.id;
  });

  afterAll(async () => { await close(); });

  it("allows specialist to delete a lead with no history", async () => {
    const [l] = await db.insert(leads).values({ requestId: reqId, supplierId: supId, stage: "queued", ownerId: specialistId }).returning();
    const res = await call(`/leads/${l.id}`, { method: "DELETE", cookie: specialistCookie });
    expect(res.status).toBe(200);
    const remaining = await db.select().from(leads).where(eq(leads.id, l.id));
    expect(remaining).toHaveLength(0);
  });

  it("blocks specialist from deleting a lead with call history, but allows admin and preserves call_logs", async () => {
    const [l] = await db.insert(leads).values({ requestId: reqId, supplierId: supId, stage: "contacted", ownerId: specialistId }).returning();
    const [cl] = await db.insert(callLogs).values({ leadId: l.id, supplierId: supId, userId: specialistId, outcome: "talked" }).returning();

    const specRes = await call(`/leads/${l.id}`, { method: "DELETE", cookie: specialistCookie });
    expect(specRes.status).toBe(403);

    const adminRes = await call(`/leads/${l.id}`, { method: "DELETE", cookie: adminCookie });
    expect(adminRes.status).toBe(200);

    const [preserved] = await db.select().from(callLogs).where(eq(callLogs.id, cl.id));
    expect(preserved).toBeTruthy();
    expect(preserved.leadId).toBeNull();
    expect(preserved.supplierId).toBe(supId);
  });

  it("blocks even admin from deleting a lead with a registered deal (409)", async () => {
    const [l] = await db.insert(leads).values({ requestId: reqId, supplierId: supId, stage: "won", ownerId: adminId }).returning();
    await db.insert(deals).values({ supplierId: supId, leadId: l.id, dealDate: "2026-12-01", period: "1405-09", createdBy: adminId });

    const res = await call(`/leads/${l.id}`, { method: "DELETE", cookie: adminCookie });
    expect(res.status).toBe(409);
  });
});
