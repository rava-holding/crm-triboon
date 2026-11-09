import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";
import { STAGES } from "@triboon/shared";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("pipeline stages, automatic call rules and meetings", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (r: Response) => (await r.json()) as any;
  const login = async (u: string, p: string) => (await call("/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];
  let mgr: string, org: string;
  let n = 0;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [o] = await db.execute<{ id: number }>(sql`select id from organizations limit 1`);
    await db.insert(users).values([
      { username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "org1", name: "شرکت", role: "org_member", organizationId: o.id, passwordHash: await hashPassword("org-pass-123") },
    ]);
    [mgr, org] = await Promise.all([login("mgr", "mgr-pass-123"), login("org1", "org-pass-123")]);
  });
  afterAll(() => close());

  /** یک سرنخ تازه روی نیاز تازه می‌سازد و شناسه‌اش را برمی‌گرداند. */
  async function freshLead() {
    n++;
    const req = (await json(await call("/requests", { method: "POST", cookie: mgr, body: { title: `نیاز ${n}` } }))).id as number;
    const [{ id: sid }] = await db.execute<{ id: string }>(sql`insert into suppliers (name, name_key, domain, source) values (${`ت${n}`}, ${`t${n}`}, ${`t${n}.example`}, 'manual') returning id`);
    expect((await call(`/requests/${req}/leads`, { method: "POST", cookie: mgr, body: { supplierIds: [sid] } })).status).toBe(201);
    const board = await json(await call(`/leads/board?requestId=${req}`, { cookie: mgr }));
    return { req, id: board.columns.queued.cards[0].id as string };
  }
  const stageOf = async (id: string) => (await db.execute<{ stage: string }>(sql`select stage from leads where id = ${id}`))[0].stage;
  const logCall = (leadId: string, body: object = {}) => call("/calls", { method: "POST", cookie: mgr, body: { leadId, outcome: "no_answer", ...body } });
  const moveTo = (id: string, stage: string) => call(`/leads/${id}`, { method: "PATCH", cookie: mgr, body: { stage } });

  it("has exactly the active stages in order and no `new` column", () => {
    expect(STAGES.map((s) => s.id)).toEqual(["queued", "contacted", "negotiating", "meeting", "draft", "won", "lost"]);
  });

  it("creates new leads in queued", async () => {
    const { id } = await freshLead();
    expect(await stageOf(id)).toBe("queued");
  });

  it("moves queued → contacted on the first call even if unanswered, and never lowers a higher stage", async () => {
    const { id } = await freshLead();
    expect((await json(await logCall(id, { note: "اول" }))).stage).toBe("contacted");
    expect((await moveTo(id, "negotiating")).status).toBe(200);
    expect((await json(await logCall(id, { note: "دوم", outcome: "talked" }))).stage).toBe("negotiating");
    expect((await moveTo(id, "meeting")).status).toBe(200);
    expect((await json(await logCall(id, { note: "سوم" }))).stage).toBe("meeting");
  });

  it("is atomic under concurrent calls and ignores an immediate duplicate", async () => {
    const { req, id } = await freshLead();
    const results = await Promise.all([1, 2, 3, 4].map((i) => logCall(id, { note: `هم‌زمان ${i}` })));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(await stageOf(id)).toBe("contacted");
    const [{ stages }] = await db.execute<{ stages: number }>(sql`select count(*)::int stages from lead_events where lead_id = ${id} and type = 'stage'`);
    expect(stages).toBe(1); // فقط یک انتقال queued → contacted
    const [{ calls }] = await db.execute<{ calls: number }>(sql`select count(*)::int calls from call_logs where lead_id = ${id}`);
    expect(calls).toBe(4);
    // ثبت تکراری (همان نتیجه و یادداشت) دوباره ثبت نمی‌شود
    const dup = await logCall(id, { note: "هم‌زمان 1" });
    expect(dup.status).toBe(200);
    expect((await json(dup)).duplicate).toBe(true);
    expect((await db.execute<{ c: number }>(sql`select count(*)::int c from call_logs where lead_id = ${id}`))[0].c).toBe(4);
    // تماس هم‌زمان با جابه‌جایی به مذاکره، مرحلهٔ بالاتر را بازنویسی نمی‌کند
    const other = await freshLead();
    await Promise.all([logCall(other.id, { note: "الف" }), moveTo(other.id, "negotiating")]);
    expect(await stageOf(other.id)).toBe("negotiating");
    expect(req).toBeGreaterThan(0);
  });

  it("maps the legacy `new` stage to queued for old clients and keeps old history readable", async () => {
    const { req, id } = await freshLead();
    expect((await moveTo(id, "new")).status).toBe(200);
    expect(await stageOf(id)).toBe("queued");
    expect((await json(await call("/leads?stage=new", { cookie: mgr }))).items.some((l: any) => l.id === id)).toBe(true);
    // سرنخ و رویداد قدیمیِ `new` نمایش را نمی‌شکنند
    await db.execute(sql`update leads set stage = 'new' where id = ${id}`);
    await db.execute(sql`insert into lead_events (lead_id, request_id, type, from_stage, to_stage) values (${id}, ${req}, 'stage', 'new', 'queued')`);
    const board = await json(await call(`/leads/board?requestId=${req}`, { cookie: mgr }));
    expect(board.columns.queued.total).toBe(1);
    expect(board.columns.new).toBeUndefined();
    const tl = await json(await call(`/requests/${req}/timeline`, { cookie: mgr }));
    expect(tl.some((t: any) => t.text.includes("جدید (قدیمی)"))).toBe(true);
  });

  it("registers meetings without a date, schedules, reschedules, holds and cancels them", async () => {
    const { req, id } = await freshLead();
    const m1 = (await json(await call(`/leads/${id}/meetings`, { method: "POST", cookie: mgr, body: { notes: "توافق شفاهی" } }))).id as number;
    expect(await stageOf(id)).toBe("meeting");
    let list = await json(await call(`/leads/${id}/meetings`, { cookie: mgr }));
    expect(list).toMatchObject([{ id: m1, status: "pending_schedule", scheduledAt: null, notes: "توافق شفاهی" }]);
    const patch = (mid: number, body: unknown) => call(`/leads/${id}/meetings/${mid}`, { method: "PATCH", cookie: mgr, body });
    const t1 = new Date(Date.now() + 3 * 86_400_000).toISOString(), t2 = new Date(Date.now() + 5 * 86_400_000).toISOString();
    expect((await patch(m1, { scheduledAt: t1 })).status).toBe(200);
    expect((await json(await call(`/leads/${id}/meetings`, { cookie: mgr })))[0]).toMatchObject({ status: "scheduled", scheduledAt: t1 });
    expect((await patch(m1, { scheduledAt: t2 })).status).toBe(200);
    expect((await patch(m1, { scheduledAt: null })).status).toBe(200);
    expect((await json(await call(`/leads/${id}/meetings`, { cookie: mgr })))[0].status).toBe("pending_schedule");
    // برگزاری با نتیجه؛ مرحله به پروپوزال نمی‌رود
    expect((await patch(m1, { status: "held", result: "قیمت‌ها بررسی شد" })).status).toBe(200);
    expect(await stageOf(id)).toBe("meeting");
    expect((await patch(m1, { scheduledAt: t1 })).status).toBe(409); // جلسهٔ پایان‌یافته
    // جلسهٔ دوم، اولی را نگه می‌دارد
    const m2 = (await json(await call(`/leads/${id}/meetings`, { method: "POST", cookie: mgr, body: { scheduledAt: t1 } }))).id as number;
    list = await json(await call(`/leads/${id}/meetings`, { cookie: mgr }));
    expect(list.map((m: any) => [m.id, m.status])).toEqual([[m2, "scheduled"], [m1, "held"]]);
    expect(list[1].result).toBe("قیمت‌ها بررسی شد");
    expect((await patch(m2, { status: "cancelled" })).status).toBe(200);
    // برگشت به مذاکره ممکن است
    expect((await moveTo(id, "negotiating")).status).toBe(200);
    expect(await stageOf(id)).toBe("negotiating");
    const tl = (await json(await call(`/requests/${req}/timeline`, { cookie: mgr }))).map((t: any) => t.text);
    expect(tl).toEqual(expect.arrayContaining(["جلسه: جلسه برگزار شد", "جلسه: جلسه لغو شد"]));
  });

  it("only moves earlier stages into «meeting», rejects closed leads and non-operational users", async () => {
    const a = await freshLead();
    expect((await moveTo(a.id, "draft")).status).toBe(200);
    expect((await call(`/leads/${a.id}/meetings`, { method: "POST", cookie: mgr, body: {} })).status).toBe(201);
    expect(await stageOf(a.id)).toBe("draft"); // پروپوزال تکان نمی‌خورد
    const b = await freshLead();
    expect((await call(`/leads/${b.id}`, { method: "PATCH", cookie: mgr, body: { stage: "lost", loseReason: "عدم تمایل به تهاتر" } })).status).toBe(200);
    expect((await call(`/leads/${b.id}/meetings`, { method: "POST", cookie: mgr, body: {} })).status).toBe(409);
    expect((await call(`/leads/${a.id}/meetings`, { cookie: org })).status).toBe(403);
    expect((await call(`/leads/${a.id}/meetings`, { method: "POST", cookie: org, body: {} })).status).toBe(403);
    expect((await call(`/leads/${a.id}/meetings/999999`, { method: "PATCH", cookie: mgr, body: { status: "held" } })).status).toBe(404);
  });

  it("shows the active meeting on board cards", async () => {
    const { req, id } = await freshLead();
    const t = new Date(Date.now() + 86_400_000).toISOString();
    await call(`/leads/${id}/meetings`, { method: "POST", cookie: mgr, body: { scheduledAt: t } });
    const board = await json(await call(`/leads/board?requestId=${req}`, { cookie: mgr }));
    expect(board.columns.meeting.cards[0].meeting).toEqual({ status: "scheduled", scheduledAt: t });
  });

  it("migration 0035 moved old `new` leads to queued and kept a backup table", async () => {
    const [{ exists }] = await db.execute<{ exists: boolean }>(sql`select to_regclass('public.leads_stage_backup_0035') is not null as exists`);
    expect(exists).toBe(true);
  });
});
