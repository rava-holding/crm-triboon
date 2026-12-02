import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { discoveryCandidates, discoveryJobs, leads, users } from "./db/schema";
import { unpipelinePost } from "./test-unpipeline-helpers";

const url = process.env.TEST_DATABASE_URL;
const domain = "qa-dash.ir";

describe.skipIf(!url)("release QA — hide + dashboard around unpipeline", () => {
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
  let requestId: number;
  let leadId: string;
  let supplierId: string;
  let addedKey: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    adminId = (await db.select({ id: users.id }).from(users).where(eq(users.username, "admin")))[0]!.id;
    const req = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "QA" } }));
    requestId = req.id as number;
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", active: false, finishedAt: new Date() }).returning();
    const [cand] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId, name: "QA", domain, source: "google", score: 88, status: "pending",
    }).returning();
    await call("/discovery/decide", { method: "POST", cookie: admin, body: { ids: [cand.id], action: "approve" } });
    const disc = await json(await call(`/discovery/${requestId}`, { cookie: admin }));
    const row = (disc.added as { id: string; domain: string; leadId: string; supplierId: string }[]).find((x) => x.domain === domain)!;
    leadId = row.leadId;
    supplierId = row.supplierId;
    addedKey = `a:${row.id}`;
    await db.update(leads).set({ ownerId: adminId }).where(eq(leads.id, leadId));
  });
  afterAll(async () => { await close(); });

  const activeLeads = async () => ((await json(await call("/dashboard", { cookie: admin }))).kpis as { activeLeads: number }).activeLeads;

  it("hide/unhide then unpipeline and re-add keeps dashboard consistent", async () => {
    const base = await activeLeads();
    expect(base).toBeGreaterThanOrEqual(1);
    expect((await call(`/discovery/${requestId}/hide`, { method: "POST", cookie: admin, body: { keys: [addedKey] } })).status).toBe(200);
    const hidden = await json(await call(`/discovery/${requestId}`, { cookie: admin }));
    expect((hidden.added as { domain: string }[]).some((x) => x.domain === domain)).toBe(false);
    expect((hidden.hidden as { domain: string }[]).some((x) => x.domain === domain)).toBe(true);
    expect(await activeLeads()).toBe(base);
    await call(`/discovery/${requestId}/unhide`, { method: "POST", cookie: admin, body: { keys: [`h:${domain}`] } });
    const back = await json(await call(`/discovery/${requestId}`, { cookie: admin }));
    expect((back.added as { domain: string; leadId: string }[]).find((x) => x.domain === domain)?.leadId).toBe(leadId);
    expect((await unpipelinePost(call, json, leadId, admin, { reason: "QA خروج" })).status).toBe(200);
    expect(await activeLeads()).toBe(base - 1);
    const outDisc = await json(await call(`/discovery/${requestId}`, { cookie: admin }));
    expect((outDisc.added as { domain: string; leadId: string | null }[]).find((x) => x.domain === domain)?.leadId).toBeNull();
    await call(`/requests/${requestId}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [supplierId] } });
    expect(await activeLeads()).toBe(base);
    const backDisc = await json(await call(`/discovery/${requestId}`, { cookie: admin }));
    expect((backDisc.added as { domain: string; leadId: string }[]).find((x) => x.domain === domain)?.leadId).toBe(leadId);
  });
});