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

describe.skipIf(!url)("performance reports", () => {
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
  let mgr: string, sara: string, ali: string, fin: string, org: string, saraId: string, aliId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [a] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    const ins = await db.insert(users).values([
      { username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "ali", name: "علی", role: "specialist", passwordHash: await hashPassword("ali-pass-123") },
      { username: "fin", name: "مالی", role: "finance", passwordHash: await hashPassword("fin-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: a.id, passwordHash: await hashPassword("org-pass-123") },
    ]).returning({ id: users.id, username: users.username });
    saraId = ins.find((u) => u.username === "sara")!.id; aliId = ins.find((u) => u.username === "ali")!.id;
    [mgr, sara, ali, fin, org] = await Promise.all([login("mgr", "mgr-pass-123"), login("sara", "sara-pass-123"), login("ali", "ali-pass-123"), login("fin", "fin-pass-123"), login("org1", "org-pass-123")]);
    const [{ sid }] = await db.execute<{ sid: string }>(sql`insert into suppliers (name, name_key, domain, source) values ('الف', 'alef', 'alef.ir', 'manual') returning id sid`);
    const [{ rid }] = await db.execute<{ rid: number }>(sql`insert into barter_requests (created_by, code, title, source) values (${saraId}, 'BTR-9001', 'قهوه', 'manual') returning id rid`);
    const [{ lid }] = await db.execute<{ lid: string }>(sql`insert into leads (request_id, supplier_id, owner_id, stage) values (${rid}, ${sid}, ${saraId}, 'contacted') returning id lid`);
    // تماس‌ها (UTC): ۲۳:۵۹ تهرانِ جمعه ۱ آبان؛ نیمه‌شب دقیق شنبه ۲ آبان؛ یک تماس بی‌پاسخ؛ یک تماس علی
    const callAt = (iso: string, uid: string, outcome: string) => db.execute(sql`insert into call_logs (lead_id, supplier_id, user_id, called_at, outcome, source) values (${lid}, ${sid}, ${uid}, ${iso}::timestamptz, ${outcome}::call_outcome, 'manual')`);
    await callAt("2026-10-23T20:29:00Z", saraId, "talked");
    await callAt("2026-10-23T20:30:00Z", saraId, "talked");
    await callAt("2026-10-24T09:00:00Z", saraId, "no_answer");
    await callAt("2026-10-25T09:00:00Z", aliId, "interested");
    for (const [date, user, amount] of [["2026-10-24", sara, 10_000_000], ["2026-10-26", sara, 5_000_000], ["2026-10-26", ali, 7_000_000]] as const) {
      await call("/deals", { method: "POST", cookie: mgr, body: { supplierId: sid, dealDate: date, lines: [{ kind: "list_media", listKind: "reportage", amount }] } });
      void user;
    }
    // سرنخ‌های اساین‌شده در بازه
    await db.execute(sql`update deals set specialist_id = ${saraId} where deal_date in ('2026-10-24','2026-10-26') and id in (select id from deals order by created_at limit 2)`);
    await db.execute(sql`update deals set specialist_id = ${aliId} where deal_date = '2026-10-26' and specialist_id <> ${saraId}`);
  });
  afterAll(() => close());

  const report = async (q: string, cookie = mgr) => json(await call(`/reports/performance?${q}`, { cookie }));
  const row = (r: any, id: string) => r.users.find((u: any) => u.userId === id);

  it("splits days and Saturday-based weeks at Tehran midnight", async () => {
    const day = await report("range=day&at=2026-10-24");
    expect(day.from).toBe("2026-10-24");
    expect(row(day, saraId)).toMatchObject({ calls: 2, answered: 1, answerRate: 0.5 });
    const prevDay = await report("range=day&at=2026-10-23");
    expect(row(prevDay, saraId).calls).toBe(1); // ۲۳:۵۹ تهران هنوز جمعه است
    const week = await report("range=week&at=2026-10-28");
    expect(week).toMatchObject({ from: "2026-10-24", to: "2026-10-31", granularity: "day" });
    expect(row(week, saraId)).toMatchObject({ calls: 2, suppliers: 1 });
    expect(row(week, aliId)).toMatchObject({ calls: 1, answered: 1 });
    expect(week.totals).toMatchObject({ calls: 3, answered: 2 });
  });

  it("counts deals by deal date and value per person, and aggregates long ranges by month", async () => {
    const week = await report("range=week&at=2026-10-26");
    expect(row(week, saraId)).toMatchObject({ deals: 2, dealsValue: 15_000_000 });
    expect(row(week, aliId)).toMatchObject({ deals: 1, dealsValue: 7_000_000 });
    expect(week.totals).toMatchObject({ deals: 3, dealsValue: 22_000_000 });
    const all = await report("range=all");
    expect(all.granularity).toBe("month"); // بازهٔ «همه» ماهانه تجمیع می‌شود
    expect(all.totals.calls).toBe(4);
    expect(all.series.map((x: any) => x.key)).toEqual(["1405-08"]);
    expect(all.series.reduce((s: number, x: any) => s + x.calls, 0)).toBe(4);
    const custom = await report("range=custom&from=2026-10-26&to=2026-10-26");
    expect(custom.totals).toMatchObject({ deals: 2, calls: 0 });
    expect((await call("/reports/performance?range=custom&from=2026-10-26", { cookie: mgr })).status).toBe(400);
  });

  it("keeps activity, funnel, totals and supplier deals personal", async () => {
    for (const [cookie, calls, count, amount, active] of [[sara, 3, 2, 15_000_000, 1], [ali, 0, 1, 7_000_000, 0]] as const) {
      const dash = await json(await call("/dashboard", { cookie }));
      expect(dash.activity.filter((a: any) => a.kind === "call")).toHaveLength(calls);
      expect(dash.activity.filter((a: any) => a.kind === "deal")).toHaveLength(count);
      expect(dash.funnel.map((f: any) => f.n)).toEqual([active, active, 0, count]);
      const list = await json(await call(`/deals?specialistId=${aliId}`, { cookie }));
      expect(list).toMatchObject({ total: count, totalAmount: amount, specialists: [] });
      expect(list.items).toHaveLength(count);
      expect(list.items.every((d: any) => d.specialistId === (cookie === sara ? saraId : aliId))).toBe(true);
    }
  });

  it("protects deal details in lead and credit views without hiding supplier balances", async () => {
    const [lead] = await db.execute<{ id: string; supplier_id: string }>(sql`select id, supplier_id from leads where owner_id = ${saraId}`);
    await db.execute(sql`update deals set lead_id = ${lead.id} where specialist_id = ${saraId}`);
    expect((await call(`/leads/${lead.id}`, { cookie: ali })).status).toBe(404);
    expect((await json(await call(`/leads/${lead.id}`, { cookie: sara }))).deals).toHaveLength(2);
    const ledger = await json(await call(`/credits/ledger?supplierId=${lead.supplier_id}`, { cookie: ali }));
    expect(ledger).toMatchObject([{ amount: 7_000_000 }]);
    expect(await json(await call(`/credits?supplierId=${lead.supplier_id}`, { cookie: ali }))).toMatchObject([{ balance: 22_000_000 }]);
  });

  it("blocks specialists and group companies while preserving finance access", async () => {
    expect((await call("/reports/performance", { cookie: sara })).status).toBe(403);
    expect((await report("range=week&at=2026-10-28", fin)).users.length).toBeGreaterThan(2);
    expect((await call("/reports/performance", { cookie: org })).status).toBe(403);
    const one = await report(`range=week&at=2026-10-28&userId=${aliId}`);
    expect(one.users.map((u: any) => u.userId)).toEqual([aliId]);
    expect(one.totals.calls).toBe(1);
  });

  it("exports Excel for managers only and reports request health", async () => {
    const res = await call("/reports/performance/export?range=week&at=2026-10-28", { cookie: mgr });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    expect((await call("/reports/performance/export?range=week", { cookie: sara })).status).toBe(403);
    const r = await report("range=all");
    expect(r.requests.unassigned).toBe(1);
    expect(r.funnel.find((f: any) => f.stage === "contacted").n).toBe(1);
  });

  it("transfers request visibility across lists, direct routes, dashboard, pipeline and queue", async () => {
    const [lead] = await db.execute<{id: string; request_id: number}>(sql`select id, request_id from leads where owner_id = ${saraId}`);
    const id = lead.request_id;
    const get = async (path: string, cookie: string) => json(await call(path, { cookie }));
    const assign = (assigneeId: string, cascadeLeads: boolean) => call(`/requests/${id}/assign`, { method: "POST", cookie: mgr, body: { assigneeId, cascadeLeads } });
    expect(await get("/requests/counts", sara)).toMatchObject({ open: 1, unassigned: 1 });
    expect(await get("/requests", ali)).toEqual([]);
    expect((await assign(aliId, false)).status).toBe(200);
    for (const path of [`/requests/${id}`, `/requests/${id}/timeline`, `/requests/${id}/candidates`, `/discovery/${id}`, `/leads/${lead.id}`]) {
      expect((await call(path, { cookie: sara })).status, path).toBe(404);
    }
    expect((await call(`/requests/${id}/details`, { method: "PUT", cookie: sara, body: {title: "ویرایش"} })).status).toBe(404);
    expect((await call("/calls", { method: "POST", cookie: sara, body: {leadId: lead.id, outcome: "talked"} })).status).toBe(404);
    expect(await get(`/requests?assignee=${aliId}&q=BTR-9001`, sara)).toEqual([]);
    expect(await get("/requests/counts", sara)).toMatchObject({ open: 0 });
    expect((await get("/dashboard", sara)).requests).toEqual([]);
    expect((await get("/leads/board", sara)).columns.contacted.total).toBe(0);
    expect((await get("/leads", sara)).total).toBe(0);
    expect(await get("/requests", ali)).toMatchObject([{ id }]);
    expect(await get("/requests", mgr)).toMatchObject([{ id }]);
    expect((await assign(aliId, true)).status).toBe(200);
    await db.execute(sql`update leads set next_follow_up_at = now() where id = ${lead.id}`);
    expect((await get("/calls/queue?scope=all", sara)).due).toEqual([]);
    expect((await get("/calls/queue", ali)).due).toMatchObject([{ leadId: lead.id }]);
    await db.execute(sql`update barter_requests set archived_at = now() where id = ${id}`);
    expect(await get("/requests?status=archived", sara)).toEqual([]);
    expect(await get("/requests?status=archived", ali)).toMatchObject([{ id }]);
  });
});
