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

/** ریویوی UX: فهرست صفحه‌بندی‌شدهٔ نیازها، شمار منو، محصولات برای شرکت گروه، ویرایش تأمین‌کننده و مخاطب. */
describe.skipIf(!url)("UX review: request list, menu counts, supplier and contact editing", () => {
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

  let mgr: string, sara: string, fin: string, org: string, saraId: string, orgId: number, supplier: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [o] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    orgId = o.id;
    const [s] = await db.insert(users).values([
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "fin", name: "مالی", role: "finance", passwordHash: await hashPassword("fin-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: o.id, passwordHash: await hashPassword("org-pass-123") },
    ]).returning({ id: users.id });
    saraId = s.id;
    [mgr, sara, fin, org] = await Promise.all([login("mgr", "mgr-pass-123"), login("sara", "sara-pass-123"), login("fin", "fin-pass-123"), login("org1", "org-pass-123")]);
    // ۳۵ نیاز: ۳ تا سپرده به سارا، ۲ تا بسته، یکی برای آویشه
    for (let i = 1; i <= 35; i++) {
      const res = await call("/requests", { method: "POST", cookie: mgr, body: { title: `نیاز آزمایشی ${i}`, purpose: "biz-triboon-daily", organizationId: i === 35 ? orgId : null, allowDuplicate: true } });
      expect(res.status).toBe(201);
    }
    await db.execute(sql`update barter_requests set assignee_id = ${saraId}, status = 'in_progress' where title in ('نیاز آزمایشی 1', 'نیاز آزمایشی 2', 'نیاز آزمایشی 3')`);
    await db.execute(sql`update barter_requests set status = 'done' where title in ('نیاز آزمایشی 4', 'نیاز آزمایشی 5')`);
    [{ id: supplier }] = await db.execute<{ id: string }>(sql`insert into suppliers (name, name_key, domain, source) values ('فروشگاه نمونه', 'frvshgahnmvnh', 'sample.ir', 'manual') returning id`);
    await db.execute(sql`insert into suppliers (name, name_key, domain, source) values ('دیگری', 'digari', 'other.ir', 'manual')`);
  });
  afterAll(() => close());

  it("pages the request list with a total, and filters active ones", async () => {
    const p1 = await json(await call("/requests?paged=1&limit=30", { cookie: mgr }));
    expect(p1.total).toBe(35);
    expect(p1.items).toHaveLength(30);
    const p2 = await json(await call("/requests?paged=1&limit=30&offset=30", { cookie: mgr }));
    expect(p2.items).toHaveLength(5);
    expect(new Set([...p1.items, ...p2.items].map((r: { id: number }) => r.id)).size).toBe(35);
    const active = await json(await call("/requests?paged=1&status=active", { cookie: mgr }));
    expect(active.total).toBe(33);
    // بدون paged همان آرایهٔ قبلی برمی‌گردد (جست‌وجوی سراسری و MCP)
    expect(Array.isArray(await json(await call("/requests?q=" + encodeURIComponent("آزمایشی 3") + "&limit=4", { cookie: mgr })))).toBe(true);
  });

  it("counts open work for the menu badges, scoped by role", async () => {
    expect(await json(await call("/requests/counts", { cookie: mgr }))).toEqual({ open: 33, unassigned: 30, mine: 0 });
    expect(await json(await call("/requests/counts", { cookie: sara }))).toMatchObject({ mine: 3 });
    // شرکت گروه فقط نیازهای سازمان خودش را می‌شمارد
    expect(await json(await call("/requests/counts", { cookie: org }))).toMatchObject({ open: 1 });
    expect((await call("/requests/counts", { cookie: fin })).status).toBe(403);
  });

  it("lets a group company search the product catalog to pick a product", async () => {
    await call("/catalog/products", { method: "POST", cookie: org, body: { name: "میکروفون استودیویی" } });
    const list = await call("/catalog/products", { cookie: org });
    expect(list.status).toBe(200);
    expect((await json(list)).map((p: { name: string }) => p.name)).toContain("میکروفون استودیویی");
    expect((await call("/catalog/products", { cookie: fin })).status).toBe(403);
  });

  it("edits supplier name and domain with normalisation and duplicate guard", async () => {
    expect((await call(`/suppliers/${supplier}`, { method: "PATCH", cookie: sara, body: { name: "فروشگاه نمونهٔ تازه", domain: "https://www.Sample-Shop.ir/" } })).status).toBe(200);
    const [row] = await db.execute<{ name: string; name_key: string; domain: string }>(sql`select name, name_key, domain from suppliers where id = ${supplier}`);
    expect(row).toMatchObject({ name: "فروشگاه نمونهٔ تازه", domain: "sample-shop.ir" });
    expect(row.name_key).not.toBe("frvshgahnmvnh");
    const dup = await call(`/suppliers/${supplier}`, { method: "PATCH", cookie: sara, body: { domain: "other.ir" } });
    expect(dup.status).toBe(409);
    expect((await json(dup)).error).toContain("دیگری");
    expect((await call(`/suppliers/${supplier}`, { method: "PATCH", cookie: sara, body: { domain: "یک اسم" } })).status).toBe(400);
    expect((await call(`/suppliers/${supplier}`, { method: "PATCH", cookie: sara, body: { domain: null } })).status).toBe(200);
  });

  it("edits and deletes contacts without breaking call history", async () => {
    const a = await json(await call(`/suppliers/${supplier}/contacts`, { method: "POST", cookie: sara, body: { name: "احمدی", phone: "09121112233" } }));
    const b = await json(await call(`/suppliers/${supplier}/contacts`, { method: "POST", cookie: sara, body: { name: "رضایی", phone: "09124445566" } }));
    // شمارهٔ اشتباه اصلاح می‌شود؛ تکراری با مخاطب دیگر پذیرفته نمی‌شود
    const fixed = await call(`/suppliers/${supplier}/contacts/${a.id}`, { method: "PATCH", cookie: sara, body: { phone: "۰۹۱۲ ۷۷۷ ۸۸۹۹", role: "فروش" } });
    expect(fixed.status).toBe(200);
    expect((await json(fixed)).phone).toBe("09127778899");
    expect((await call(`/suppliers/${supplier}/contacts/${a.id}`, { method: "PATCH", cookie: sara, body: { phone: "09124445566" } })).status).toBe(409);
    expect((await call(`/suppliers/${supplier}/contacts/${a.id}`, { method: "PATCH", cookie: sara, body: { name: null, phone: null } })).status).toBe(400);
    // مخاطبی که در تاریخچهٔ تماس آمده حذف نمی‌شود
    await db.execute(sql`insert into call_logs (supplier_id, contact_id, user_id, called_at, outcome) values (${supplier}, ${b.id}, ${saraId}, now(), 'talked')`);
    const blocked = await call(`/suppliers/${supplier}/contacts/${b.id}`, { method: "DELETE", cookie: sara, body: {} });
    expect(blocked.status).toBe(409);
    expect((await json(blocked)).error).toContain("ویرایش");
    expect((await call(`/suppliers/${supplier}/contacts/${a.id}`, { method: "DELETE", cookie: sara, body: {} })).status).toBe(200);
    const detail = await json(await call(`/suppliers/${supplier}`, { cookie: sara }));
    expect(detail.contacts.map((c: { name: string }) => c.name)).toEqual(["رضایی"]);
    // مخاطب تأمین‌کنندهٔ دیگری با این مسیر دیده یا حذف نمی‌شود
    const [{ id: otherSup }] = await db.execute<{ id: string }>(sql`select id from suppliers where domain = 'other.ir'`);
    expect((await call(`/suppliers/${otherSup}/contacts/${b.id}`, { method: "DELETE", cookie: sara, body: {} })).status).toBe(404);
  });

  it("searches deals by supplier name or domain", async () => {
    const [{ id: other }] = await db.execute<{ id: string }>(sql`select id from suppliers where domain = 'other.ir'`);
    for (const sid of [supplier, other]) {
      const res = await call("/deals", { method: "POST", cookie: sara, body: { supplierId: sid, dealDate: "2026-07-31", lines: [{ kind: "other", amount: 1_000_000 }] } });
      expect(res.status).toBe(201);
    }
    const byName = await json(await call(`/deals?q=${encodeURIComponent("نمونه")}`, { cookie: mgr }));
    expect(byName.total).toBe(1);
    expect(byName.items[0].supplierId).toBe(supplier);
    const byDomain = await json(await call("/deals?q=other.ir", { cookie: mgr }));
    expect(byDomain.items.map((d: { supplierId: string }) => d.supplierId)).toEqual([other]);
    expect((await json(await call("/deals?q=100%25", { cookie: mgr }))).total).toBe(0);
  });

  it("marks inactive people in the team report so the dashboard can hide them", async () => {
    await db.execute(sql`update users set is_active = false where username = 'fin'`);
    await db.execute(sql`insert into users (username, name, role, password_hash, is_active) values ('old', 'قدیمی', 'specialist', 'x', false)`);
    const [{ id: oldId }] = await db.execute<{ id: string }>(sql`select id from users where username = 'old'`);
    await db.execute(sql`insert into call_logs (supplier_id, user_id, called_at, outcome) values (${supplier}, ${oldId}, now(), 'no_answer')`);
    const r = await json(await call("/reports/performance?range=day", { cookie: mgr }));
    const byName = Object.fromEntries(r.users.map((u: { name: string; active: boolean }) => [u.name, u.active]));
    expect(byName["سارا"]).toBe(true);
    expect(byName["قدیمی"]).toBe(false);
    expect(r.totals).not.toHaveProperty("active");
  });
});
