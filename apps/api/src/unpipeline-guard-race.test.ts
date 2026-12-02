import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, leads, suppliers, users } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("unpipeline vs meeting/deal guards", () => {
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

  it("rejects meeting and deal on archived lead", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "GRD", title: "قفل" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "G", nameKey: "g", domain: "g.ir" }).returning();
    const [l] = await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "contacted", ownerId: adminId, archivedAt: new Date() }).returning();
    expect((await call(`/leads/${l.id}/meetings`, { method: "POST", cookie: admin, body: {} })).status).toBe(409);
    expect((await call("/deals", {
      method: "POST",
      cookie: admin,
      body: {
        supplierId: s.id, leadId: l.id, dealDate: "2024-06-01", lines: [{ kind: "other", amount: 1_000_000 }],
        recipientOrgIds: [],
      },
    })).status).toBe(409);
  });
});