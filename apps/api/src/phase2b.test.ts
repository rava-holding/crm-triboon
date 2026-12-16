import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";
import { applyCallImport } from "./etl/apply";
import { planCallImport } from "./etl/calls";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("requests, discovery and pipeline API", () => {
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

  let admin: string, sara: string, org: string, org2: string;
  let aviId: number, imajId: number;
  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [a] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    const [i] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'imaj'`);
    aviId = a.id; imajId = i.id;
    await db.insert(users).values([
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: a.id, passwordHash: await hashPassword("org-pass-123") },
      { username: "org2", name: "ایماژ", role: "org_member", organizationId: i.id, passwordHash: await hashPassword("org-pass-123") },
    ]);
    // دو تأمین‌کنندهٔ قهوه (یکی با تماس پاسخ‌داده‌شده) و یکی نامرتبط
    await applyCallImport(db, planCallImport([
      { row: 2, beneficiary: "تریبون", at: new Date(), owner: "هادی", site: "rio.coffee", product: "قهوه", contact: null, phone: null, note: "علاقه داشت" },
      { row: 3, beneficiary: "تریبون", at: new Date(), owner: "هادی", site: "bean.ir", product: "قهوه", contact: null, phone: null, note: "پاسخگو نبودند" },
      { row: 4, beneficiary: "تریبون", at: new Date(), owner: "هادی", site: "pump.ir", product: "پمپ آب", contact: null, phone: null, note: "علاقه داشت" },
    ]));
    [admin, sara, org, org2] = await Promise.all([login("admin", "admin-pass-123"), login("sara", "sara-pass-123"), login("org1", "org-pass-123"), login("org2", "org-pass-123")]);
  });
  afterAll(() => close());

  let reqId: number;
  it("lets a group company create requests only for its own organization", async () => {
    const [prod] = await db.execute<{ id: number }>(sql`select id from products where name = 'قهوه'`);
    const r = await call("/requests", { method: "POST", cookie: org, body: { title: "قهوه برای دفتر", productId: prod.id, purpose: "biz-triboon-daily", organizationId: imajId } });
    expect(r.status).toBe(201);
    const created = await json(r);
    reqId = created.id;
    expect(created.organizationId).toBe(aviId); // organizationId ارسالی نادیده گرفته می‌شود
    expect(created.code).toMatch(/^BTR-\d+$/);
    // نیاز مشابه دوباره ثبت نمی‌شود
    expect((await call("/requests", { method: "POST", cookie: org, body: { title: "دوباره", productId: prod.id, purpose: "biz-triboon-daily" } })).status).toBe(409);
    const second = await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "پمپ برای ایماژ", organizationId: imajId } }));
    expect(second.code).not.toBe(created.code);
  });

  it("scopes request lists and hides suppliers from group companies", async () => {
    expect((await json(await call("/requests", { cookie: org }))).map((r: any) => r.id)).toEqual([reqId]);
    expect((await json(await call("/requests", { cookie: org2 }))).every((r: any) => r.organizationId === imajId)).toBe(true);
    expect((await call(`/requests/${reqId}`, { cookie: org2 })).status).toBe(404);
    expect((await json(await call(`/requests/${reqId}`, { cookie: org }))).leadCards).toBeNull();
    expect((await call(`/requests/${reqId}`, { cookie: sara })).status).toBe(404);
    await db.execute(sql`update barter_requests set assignee_id = (select id from users where username = 'sara') where id = ${reqId}`);
    expect((await json(await call(`/requests/${reqId}`, { cookie: sara }))).leadCards).toEqual([]);
    expect((await call(`/requests/${reqId}/candidates`, { cookie: org })).status).toBe(403);
    expect((await call("/leads/board", { cookie: org })).status).toBe(403);
  });

  it("ranks candidates by real data and adds them to the pipeline once", async () => {
    const cands = await json(await call(`/requests/${reqId}/candidates`, { cookie: sara }));
    expect(cands.map((c: any) => c.name)).toEqual(["rio.coffee", "bean.ir"]); // pump.ir هم‌دسته نیست
    expect(cands[0].score).toBeGreaterThan(cands[1].score);
    // وزن‌ها ۴۰/۳۰/۱۵/۲۰ (تطابق، نرخ پاسخ، تمایل به همکاری، توافق) نسبت به ۱۰۵
    expect(cands[0].breakdown.map((b: any) => b.max)).toEqual([38, 29, 14, 19]);
    expect(cands[0].breakdown.map((b: any) => b.label)).toContain("تمایل به همکاری");
    const add = await json(await call(`/requests/${reqId}/leads`, { method: "POST", cookie: sara, body: { supplierIds: [cands[0].supplierId] } }));
    expect(add).toMatchObject({ added: 1, skipped: 0 });
    expect((await json(await call(`/requests/${reqId}/leads`, { method: "POST", cookie: sara, body: { supplierIds: [cands[0].supplierId] } })))).toMatchObject({ added: 0, skipped: 1 });
    expect((await json(await call(`/requests/${reqId}/candidates`, { cookie: sara }))).map((c: any) => c.name)).toEqual(["bean.ir"]);
  });

  it("moves leads on the board, requires a reason for lost and scopes pending won leads to their owner", async () => {
    const board = await json(await call(`/leads/board?requestId=${reqId}`, { cookie: sara }));
    expect(board.columns.queued.total).toBe(1);
    const lead = board.columns.queued.cards[0];
    const move = (body: unknown) => call(`/leads/${lead.id}`, { method: "PATCH", cookie: sara, body });
    expect((await move({ stage: "won" })).status).toBe(200);
    const pending = async () => json(await call("/deals/pending", { cookie: sara }));
    await db.execute(sql`update leads set owner_id = (select id from users where username = 'admin') where id = ${lead.id}`);
    expect(await pending()).toEqual([]);
    await db.execute(sql`update leads set owner_id = (select id from users where username = 'sara') where id = ${lead.id}`);
    expect(await pending()).toMatchObject([{ leadId: lead.id }]);
    expect((await move({ stage: "lost" })).status).toBe(400);
    expect((await move({ stage: "negotiating" })).status).toBe(200);
    expect((await json(await call(`/leads/${lead.id}`, { cookie: sara }))).stage).toBe("negotiating");
    expect((await move({ stage: "lost", loseReason: "فقط نقدی کار می‌کنند" })).status).toBe(200);
    const after = await json(await call(`/leads/board?requestId=${reqId}`, { cookie: sara }));
    expect(after.columns.lost.cards[0]).toMatchObject({ id: lead.id, loseReason: "فقط نقدی کار می‌کنند" });
  });

  it("lists imported deals needing review, moves them and cleans up orphan suppliers", async () => {
    const [{ sid }] = await db.execute<{ sid: string }>(sql`insert into suppliers (name, name_key, source) values ('قهوه واکا', 'ghahvehvaka', 'import') returning id sid`);
    const [real] = await db.execute<{ id: string }>(sql`select id from suppliers where domain = 'rio.coffee'`);
    const [{ did }] = await db.execute<{ did: string }>(sql`insert into deals (supplier_id, deal_date, period, source, import_key, match_confidence)
      values (${sid}, '2026-08-01', '1405-05', 'import', 'k1', 'new') returning id did`);
    await db.execute(sql`insert into deal_lines (deal_id, kind, amount) values (${did}, 'list_media', 1000000)`);
    await db.execute(sql`insert into credit_ledger (supplier_id, kind, entry_type, amount, deal_id, occurred_on) values (${sid}, 'list_media', 'grant', 1000000, ${did}, '2026-08-01')`);

    const pending = await json(await call("/deals/review", { cookie: admin }));
    expect(await json(await call("/deals/review", { cookie: sara }))).toEqual([]);
    expect((await call(`/deals/${did}/review`, { method: "POST", cookie: sara, body: {} })).status).toBe(404);
    expect(pending.map((d: any) => d.id)).toEqual([did]);
    expect((await call(`/deals/${did}/review`, { method: "POST", cookie: org, body: {} })).status).toBe(403);
    const moved = await json(await call(`/deals/${did}/review`, { method: "POST", cookie: admin, body: { supplierId: real.id } }));
    expect(moved).toMatchObject({ supplierId: real.id, reviewed: true });
    expect(await json(await call("/deals/review", { cookie: admin }))).toEqual([]);
    const bal = await json(await call(`/credits?supplierId=${real.id}`, { cookie: admin }));
    expect(bal.find((b: any) => b.kind === "list_media")?.balance).toBe(1_000_000);
    const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int n from suppliers where id = ${sid}`);
    expect(n).toBe(0); // تأمین‌کنندهٔ یتیم حذف شد
  });

  it("creates suppliers manually with a normalized domain and phone, and refuses duplicates and group companies", async () => {
    const make = (body: unknown, cookie = sara) => call("/suppliers", { method: "POST", cookie, body });
    const ok = await make({ name: "قهوه تازه", domain: "https://www.Fresh-Coffee.ir/shop", city: "تهران", contactName: "خانم الف", phone: "۰۹۱۲ ۳۴۵ ۶۷۸۹" });
    expect(ok.status).toBe(201);
    const { id } = await json(ok);
    const detail = await json(await call(`/suppliers/${id}`, { cookie: sara }));
    expect(detail).toMatchObject({ name: "قهوه تازه", domain: "fresh-coffee.ir", city: "تهران", source: "manual" });
    expect(detail.contacts[0]).toMatchObject({ name: "خانم الف", phone: "09123456789" });
    const dup = await make({ name: "دوباره", domain: "fresh-coffee.ir" });
    expect(dup.status).toBe(409);
    expect((await json(dup)).fields.domain).toBe(id);
    expect((await make({ name: "x" })).status).toBe(400);
    expect((await make({ name: "بدون دامنه معتبر", domain: "not a domain" })).status).toBe(400);
    expect((await make({ name: "شرکت گروه" }, org)).status).toBe(403);
  });
});
