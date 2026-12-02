import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, leads, suppliers, users } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("reports exclude archived leads from current metrics", () => {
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

  it("performance funnel ignores archived negotiating lead", async () => {
    const [r] = await db.insert(barterRequests).values({ code: "REP-1", title: "گزارش" }).returning();
    const [s1] = await db.insert(suppliers).values({ name: "Rep A", nameKey: "rep-a", domain: "rep-a.ir" }).returning();
    const [s2] = await db.insert(suppliers).values({ name: "Rep B", nameKey: "rep-b", domain: "rep-b.ir" }).returning();
    await db.insert(leads).values({ requestId: r.id, supplierId: s1.id, stage: "negotiating", ownerId: adminId, archivedAt: new Date() });
    await db.insert(leads).values({ requestId: r.id, supplierId: s2.id, stage: "queued", ownerId: adminId });
    const rep = await json(await call("/reports/performance?range=all", { cookie: admin }));
    const funnel = rep.funnel as { stage: string; n: number }[];
    const neg = funnel.find((x) => x.stage === "negotiating")?.n ?? 0;
    const queued = funnel.find((x) => x.stage === "queued")?.n ?? 0;
    expect(neg).toBe(0);
    expect(queued).toBeGreaterThanOrEqual(1);
    const users = rep.users as { userId: string; activeLeads: number }[];
    const row = users.find((u) => u.userId === adminId);
    expect(row?.activeLeads ?? 0).toBeGreaterThanOrEqual(1);
  });

  it("dashboard funnel snapshot excludes archived", async () => {
    const [s] = await db.insert(suppliers).values({ name: "Dash", nameKey: "dash", domain: "dash.ir" }).returning();
    const [r] = await db.insert(barterRequests).values({ code: "D-1", title: "داشبورد" }).returning();
    await db.insert(leads).values({ requestId: r.id, supplierId: s.id, stage: "negotiating", ownerId: adminId, archivedAt: new Date() });
    const dash = await json(await call("/dashboard", { cookie: admin }));
    const funnel = dash.funnel as { label: string; n: number }[];
    const talk = funnel.find((x) => x.label.includes("مذاکره"));
    expect((talk?.n ?? 0)).toBe(0);
    expect((dash.kpis as { activeLeads: number }).activeLeads).toBeGreaterThanOrEqual(0);
  });
});