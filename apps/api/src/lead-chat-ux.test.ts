import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { hashPassword } from "./lib/password";
import { barterRequests, leads, suppliers, users } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("lead chat ux", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const mutating = (m?: string) => m && m !== "GET" && m !== "HEAD";
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(mutating(init.method) || init.body !== undefined ? { origin: "http://localhost" } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as Record<string, unknown>;
  let admin: string;
  let leadId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    const [req] = await db.insert(barterRequests).values({ code: "CHAT", title: "چت" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "چ", nameKey: "ch", domain: "ch.ir" }).returning();
    const aliId = (await db.insert(users).values({ username: "a1", name: "علی", role: "specialist", passwordHash: await hashPassword("a1-pass-1234") }).returning())[0].id;
    const [l] = await db.insert(leads).values({ requestId: req.id, supplierId: s.id, ownerId: aliId, stage: "queued" }).returning();
    leadId = l.id;
  });
  afterAll(async () => { await close(); });

  it("bundles call + stage + follow_up into one timeline card", async () => {
    await call("/calls", { method: "POST", cookie: admin, body: { leadId, outcome: "talked", note: "یادداشت تماس", followUpDays: 3 } });
    const tl = await json(await call(`/leads/${leadId}/timeline`, { cookie: admin }));
    const items = tl.items as { type: string; callCard?: { note: string; stageChange: string | null } }[];
    const calls = items.filter((x) => x.type === "call");
    const stages = items.filter((x) => x.type === "stage");
    expect(calls.length).toBe(1);
    expect(stages.length).toBe(0);
    expect(calls[0]?.callCard?.note).toBe("یادداشت تماس");
    expect(calls[0]?.callCard?.stageChange).toContain("پیگیری");
  });

  it("does not bundle legacy events without callLogId tag", async () => {
    await db.execute(sql`
      insert into lead_events (lead_id, request_id, type, from_stage, to_stage, actor_id, note, at)
      select ${leadId}::uuid, request_id, 'stage', 'queued', 'contacted', (select id from users where username='admin'), 'قدیمی بدون تگ', now() - interval '1 day'
      from leads where id = ${leadId}::uuid`);
    const tl = await json(await call(`/leads/${leadId}/timeline`, { cookie: admin }));
    const types = (tl.items as { type: string }[]).map((x) => x.type);
    expect(types).toContain("stage");
  });

  it("reply preview and yellow reaction data", async () => {
    const root = await json(await call(`/leads/${leadId}/timeline`, { cookie: admin }));
    const callItem = (root.items as { id: string; type: string }[]).find((x) => x.type === "call")!;
    const p = callItem.id.split(":");
    const msg = await json(await call(`/leads/${leadId}/comments`, {
      method: "POST", cookie: admin, body: { body: "پاسخ تست", replyToType: p[0], replyToId: p[1] },
    }));
    expect(msg.id).toBeTruthy();
    const tl = await json(await call(`/leads/${leadId}/timeline`, { cookie: admin }));
    const comment = (tl.items as { replyTo?: { preview: string | null } }[]).find((x) => (x as { type: string }).type === "team_note");
    expect(comment?.replyTo?.preview).toBeTruthy();
    await call(`/leads/${leadId}/reactions`, { method: "POST", cookie: admin, body: { targetType: "call", targetId: p[1], kind: "like" } });
    const tl2 = await json(await call(`/leads/${leadId}/timeline`, { cookie: admin }));
    const hit = (tl2.items as { id: string; reactions: { mine: string | null; users: { name: string }[] } }[]).find((x) => x.id === callItem.id);
    expect(hit?.reactions.mine).toBe("like");
    expect(hit?.reactions.users.length).toBeGreaterThan(0);
  });
});