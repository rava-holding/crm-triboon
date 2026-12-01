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
  const status = async (res: Response) => res.status;
  let admin: string;
  let ali: string;
  let outsider: string;
  let leadId: string;
  let adminId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    adminId = (await db.execute<{ id: string }>(sql`select id::text id from users where username='admin'`))[0]!.id;
    const aliRow = (await db.insert(users).values({ username: "a1", name: "علی", role: "specialist", passwordHash: await hashPassword("a1-pass-1234") }).returning())[0];
    ali = (await call("/auth/login", { method: "POST", body: { username: "a1", password: "a1-pass-1234" } })).headers.get("set-cookie")!.split(";")[0];
    const outRow = (await db.insert(users).values({ username: "out", name: "بی‌ربط", role: "specialist", passwordHash: await hashPassword("out-pass-1234") }).returning())[0];
    outsider = (await call("/auth/login", { method: "POST", body: { username: "out", password: "out-pass-1234" } })).headers.get("set-cookie")!.split(";")[0];
    const [req] = await db.insert(barterRequests).values({ code: "CHAT", title: "چت" }).returning();
    const [s] = await db.insert(suppliers).values({ name: "چ", nameKey: "ch", domain: "ch.ir" }).returning();
    const [l] = await db.insert(leads).values({ requestId: req.id, supplierId: s.id, ownerId: aliRow.id, stage: "queued" }).returning();
    leadId = l.id;
    void outRow;
  });
  afterAll(async () => { await close(); });

  const callAnchor = async () => {
    await call("/calls", { method: "POST", cookie: admin, body: { leadId, outcome: "talked", note: "یادداشت", followUpDays: 2 } });
    const root = await json(await call(`/leads/${leadId}/timeline`, { cookie: admin }));
    return (root.items as { id: string; type: string }[]).find((x) => x.type === "call")!;
  };

  it("bundles call + stage + follow_up into one timeline card", async () => {
    const callItem = await callAnchor();
    const tl = await json(await call(`/leads/${leadId}/timeline`, { cookie: admin }));
    const items = tl.items as { id: string; type: string; callCard?: { note: string; stageChange: string | null } }[];
    const calls = items.filter((x) => x.type === "call");
    const stages = items.filter((x) => x.type === "stage");
    expect(calls.some((x) => x.id === callItem.id)).toBe(true);
    expect(stages.length).toBe(0);
    expect(calls.find((x) => x.id === callItem.id)?.callCard?.note).toBe("یادداشت");
  });

  it("thread on call: two users, no duplicate in main, edit keeps reactions", async () => {
    const callItem = (await json(await call(`/leads/${leadId}/timeline`, { cookie: admin }))).items as { id: string; type: string }[];
    const hit = callItem.find((x) => x.type === "call")!;
    const p = hit.id.split(":");
    await call(`/leads/${leadId}/comments`, { method: "POST", cookie: admin, body: { body: "ادمین", threadAnchorType: p[0], threadAnchorId: p[1] } });
    const first = await json(await call(`/leads/${leadId}/comments`, { method: "POST", cookie: ali, body: { body: "علی", threadAnchorType: p[0], threadAnchorId: p[1] } }));
    const tl = await json(await call(`/leads/${leadId}/timeline`, { cookie: admin }));
    expect((tl.items as { detail?: string }[]).some((x) => x.detail === "علی" || x.detail === "ادمین")).toBe(false);
    const th = await json(await call(`/leads/${leadId}/timeline/thread?anchorType=${p[0]}&anchorId=${p[1]}`, { cookie: ali }));
    const ids = (th.replies as { id: string }[]).map((x) => x.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    await call(`/leads/${leadId}/reactions`, { method: "POST", cookie: admin, body: { targetType: "comment", targetId: String(first.id), kind: "like" } });
    await call(`/leads/${leadId}/comments/${first.id}`, { method: "PATCH", cookie: ali, body: { body: "علی ویرایش" } });
    const th2 = await json(await call(`/leads/${leadId}/timeline/thread?anchorType=${p[0]}&anchorId=${p[1]}`, { cookie: admin }));
    const edited = (th2.replies as { detail: string; reactions: { mine: string | null; like: number } }[]).find((x) => x.detail === "علی ویرایش");
    expect(edited?.reactions.like).toBe(1);
    expect(await status(await call(`/leads/${leadId}/comments/${first.id}`, { method: "PATCH", cookie: admin, body: { body: "هک" } }))).toBe(403);
    expect(await status(await call(`/leads/${leadId}/comments`, { method: "POST", cookie: outsider, body: { body: "x", threadAnchorType: p[0], threadAnchorId: p[1] } }))).toBe(403);
  });

  it("legacy reply-to-reply lands in same call thread after migration backfill", async () => {
    const callItem = await callAnchor();
    const [, cid] = callItem.id.split(":");
    const [r1] = await db.execute<{ id: number }>(sql`
      insert into lead_comments (lead_id, user_id, body, reply_to_type, reply_to_id)
      values (${leadId}::uuid, ${adminId}::uuid, 'قدیم۱', 'call', ${cid}) returning id`);
    await db.execute(sql`
      insert into lead_comments (lead_id, user_id, body, reply_to_type, reply_to_id)
      values (${leadId}::uuid, ${adminId}::uuid, 'قدیم۲', 'comment', ${String(r1.id)})`);
    await db.execute(sql`
      update lead_comments c set thread_anchor_type = coalesce(p.thread_anchor_type, p.reply_to_type),
        thread_anchor_id = coalesce(p.thread_anchor_id, p.reply_to_id)
      from lead_comments p
      where c.reply_to_type = 'comment' and c.reply_to_id = p.id::text
        and (c.thread_anchor_type is null or (c.thread_anchor_type = 'comment' and c.thread_anchor_id = p.id::text))
        and coalesce(p.thread_anchor_type, p.reply_to_type) is not null`);
    await db.execute(sql`
      update lead_comments set thread_anchor_type = reply_to_type, thread_anchor_id = reply_to_id
      where thread_anchor_type is null and reply_to_type is not null and reply_to_id is not null`);
    const th = await json(await call(`/leads/${leadId}/timeline/thread?anchorType=call&anchorId=${cid}`, { cookie: admin }));
    const bodies = (th.replies as { detail: string }[]).map((x) => x.detail);
    expect(bodies).toContain("قدیم۱");
    expect(bodies).toContain("قدیم۲");
  });

  it("thread survives soft-delete of root team comment", async () => {
    const root = await json(await call(`/leads/${leadId}/comments`, { method: "POST", cookie: admin, body: { body: "ریشه" } }));
    const rid = String(root.id);
    await call(`/leads/${leadId}/comments`, { method: "POST", cookie: admin, body: { body: "داخل ترد", threadAnchorType: "comment", threadAnchorId: rid } });
    await call(`/leads/${leadId}/comments/${rid}`, { method: "DELETE", cookie: admin });
    const th = await json(await call(`/leads/${leadId}/timeline/thread?anchorType=comment&anchorId=${rid}`, { cookie: admin }));
    expect((th.replies as { detail: string }[]).some((x) => x.detail === "داخل ترد")).toBe(true);
    expect((th.anchor as { replyTo?: { missing?: boolean } }).replyTo?.missing).toBe(true);
  });
});