import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("request assignment and lead history", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;
  const login = async (u: string, p: string) => (await call("/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];

  let admin: string, mgr: string, sara: string, ali: string, org: string;
  let saraId: string, aliId: string, inactiveId: string, financeId: string;
  let reqId: number, supA: string, supB: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [a] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    const ins = await db.insert(users).values([
      { username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "ali", name: "علی", role: "specialist", passwordHash: await hashPassword("ali-pass-123") },
      { username: "gone", name: "رفته", role: "specialist", isActive: false, passwordHash: "!" },
      { username: "fin", name: "مالی", role: "finance", passwordHash: await hashPassword("fin-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: a.id, passwordHash: await hashPassword("org-pass-123") },
    ]).returning({ id: users.id, username: users.username });
    const id = (u: string) => ins.find((x) => x.username === u)!.id;
    [saraId, aliId, inactiveId, financeId] = [id("sara"), id("ali"), id("gone"), id("fin")];
    [admin, mgr, sara, ali, org] = await Promise.all([login("admin", "admin-pass-123"), login("mgr", "mgr-pass-123"), login("sara", "sara-pass-123"), login("ali", "ali-pass-123"), login("org1", "org-pass-123")]);
    [{ id: supA }, { id: supB }] = await db.execute<{ id: string }>(sql`insert into suppliers (name, name_key, domain, source) values ('الف', 'alef', 'alef.ir', 'manual'), ('ب', 'be', 'be.ir', 'manual') returning id`);
    reqId = (await json(await call("/requests", { method: "POST", cookie: org, body: { title: "قهوه" } }))).id;
  });
  afterAll(() => close());

  it("only managers assign, and only to active operational users", async () => {
    const assign = (body: unknown, cookie: string) => call(`/requests/${reqId}/assign`, { method: "POST", cookie, body });
    expect((await assign({ assigneeId: saraId }, sara)).status).toBe(403);
    expect((await assign({ assigneeId: saraId }, org)).status).toBe(403);
    expect((await assign({ assigneeId: inactiveId }, mgr)).status).toBe(400);
    expect((await assign({ assigneeId: financeId }, mgr)).status).toBe(400);
    expect(await json(await assign({ assigneeId: saraId }, mgr))).toEqual({ ok: true, leadsMoved: 0 });
    const r = await json(await call(`/requests/${reqId}`, { cookie: mgr }));
    expect(r).toMatchObject({ assigneeId: saraId, assignee: "سارا", status: "in_progress" });
    // شرکت گروه مسئول و وضعیت را می‌بیند ولی تأمین‌کننده را نه
    const mine = await json(await call(`/requests/${reqId}`, { cookie: org }));
    expect(mine).toMatchObject({ assignee: "سارا", status: "in_progress", leadCards: null });
  });

  it("new leads go to the request's assignee and are written to the history", async () => {
    // مدیر (نه مسئول) سرنخ اضافه می‌کند؛ مالک باید سارا باشد
    expect((await json(await call(`/requests/${reqId}/leads`, { method: "POST", cookie: mgr, body: { supplierIds: [supA, supB] } })))).toMatchObject({ added: 2, skipped: 0 });
    const board = await json(await call(`/leads/board?requestId=${reqId}`, { cookie: sara }));
    expect(board.columns.queued.cards.map((c: any) => c.owner)).toEqual(["سارا", "سارا"]);
    const timeline = await json(await call(`/requests/${reqId}/timeline`, { cookie: sara }));
    expect(timeline.filter((t: any) => t.text.startsWith("به پایپ‌لاین اضافه شد"))).toHaveLength(2);
  });

  it("reassigning with cascade moves open leads and records owner changes", async () => {
    const res = await json(await call(`/requests/${reqId}/assign`, { method: "POST", cookie: mgr, body: { assigneeId: aliId, cascadeLeads: true } }));
    expect(res.leadsMoved).toBe(2);
    const board = await json(await call(`/leads/board?requestId=${reqId}`, { cookie: ali }));
    expect(board.columns.queued.cards.map((c: any) => c.owner)).toEqual(["علی", "علی"]);
    const timeline = await json(await call(`/requests/${reqId}/timeline`, { cookie: ali }));
    // دو رویداد سرنخ + یک رویداد سطح نیاز (مهم، بدون تأمین‌کننده)
    expect(timeline.filter((t: any) => t.supplier && t.text.includes("سارا ← علی"))).toHaveLength(2);
    expect(timeline.filter((t: any) => !t.supplier && t.important && t.text === "مسئول نیاز: سارا ← علی")).toHaveLength(1);
  });

  it("lead owners change only for managers; stage moves and calls land in the timeline", async () => {
    const board = await json(await call(`/leads/board?requestId=${reqId}`, { cookie: ali }));
    const lead = board.columns.queued.cards[0];
    const patch = (body: unknown, cookie: string) => call(`/leads/${lead.id}`, { method: "PATCH", cookie, body });
    expect((await patch({ ownerId: saraId }, ali)).status).toBe(403);
    expect((await patch({ stage: "negotiating" }, ali)).status).toBe(200);
    expect((await patch({ ownerId: saraId }, mgr)).status).toBe(200);
    const bulk = await json(await call("/leads/assign", { method: "POST", cookie: mgr, body: { leadIds: board.columns.queued.cards.map((c: any) => c.id), ownerId: saraId } }));
    expect(bulk).toEqual({ moved: 1, unchanged: 1 });
    expect((await call("/leads/assign", { method: "POST", cookie: ali, body: { leadIds: [lead.id], ownerId: aliId } })).status).toBe(403);
    expect((await call("/calls", { method: "POST", cookie: sara, body: { leadId: lead.id, outcome: "talked" } })).status).toBe(404);
    expect((await call(`/requests/${reqId}/timeline`, { cookie: sara })).status).toBe(404);
    await call("/calls", { method: "POST", cookie: mgr, body: { leadId: lead.id, outcome: "talked", note: "گفت فردا" } });
    const texts = (await json(await call(`/requests/${reqId}/timeline`, { cookie: mgr }))).map((t: any) => t.text);
    expect(texts.some((t: string) => t.includes("مرحله: در صف تماس ← در مذاکره"))).toBe(true);
    expect(texts.some((t: string) => t.startsWith("تماس:") && t.includes("گفت فردا"))).toBe(true);
  });

  it("filters requests by assignee and status, and records MCP-less audit as web", async () => {
    const mineSara = await json(await call("/requests?assignee=me", { cookie: sara }));
    expect(mineSara.map((r: any) => r.id)).toEqual([]); // نیاز الان مال علی است
    expect((await json(await call("/requests?assignee=me", { cookie: ali }))).map((r: any) => r.id)).toEqual([reqId]);
    const second = (await json(await call("/requests", { method: "POST", cookie: mgr, body: { title: "چای" } }))).id;
    // کارشناس نیازی که خودش ثبت می‌کند را خودش در دست دارد
    const own = await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "قهوه" } }));
    expect(own.assigneeId).toBe(own.assigneeId && (await json(await call("/auth/me", { cookie: sara }))).id);
    expect((await json(await call("/requests?assignee=me", { cookie: sara }))).map((r: any) => r.id)).toEqual([own.id]);
    expect((await json(await call("/requests?assignee=unassigned", { cookie: mgr }))).map((r: any) => r.id)).toEqual([second]);
    expect((await call(`/requests/${second}`, { method: "PATCH", cookie: sara, body: { status: "cancelled" } })).status).toBe(403);
    expect((await call(`/requests/${second}`, { method: "PATCH", cookie: mgr, body: { status: "cancelled" } })).status).toBe(200);
    expect((await json(await call("/requests?assignee=unassigned", { cookie: mgr }))).length).toBe(0); // لغوشده «بدون مسئول» حساب نمی‌شود
    expect((await json(await call("/requests?status=cancelled", { cookie: mgr }))).map((r: any) => r.id)).toEqual([second]);
    const [a] = await db.execute<{ via: string }>(sql`select via from audit_log where action = 'assign' limit 1`);
    expect(a.via).toBe("web");
    void admin;
  });
});
