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

describe.skipIf(!url)("suppliers with contacts, contacts list, request stages (integration)", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });

  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;
  const login = async (username: string, password: string) =>
    (await call("/auth/login", { method: "POST", body: { username, password } })).headers.get("set-cookie")!.split(";")[0];

  let sara: string;
  let org: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [a] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    await db.insert(users).values([
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: a.id, passwordHash: await hashPassword("org-pass-123") },
    ]);
    [sara, org] = await Promise.all([login("sara", "sara-pass-123"), login("org1", "org-pass-123")]);
  });
  afterAll(() => close());

  it("creates a supplier with several contacts, dropping blanks and duplicate phones", async () => {
    const res = await call("/suppliers", {
      method: "POST", cookie: sara,
      body: {
        name: "گل‌فروشی تست", domain: "https://www.golfroosh.ir/", city: "تهران", notes: "معرفی از نمایشگاه",
        contacts: [
          { name: "آقای احمدی", role: "مدیر فروش", phone: "09121234567", channel: "whatsapp" },
          { name: "تکراری", phone: "۰۹۱۲۱۲۳۴۵۶۷" },
          { name: "", phone: "" },
          { name: "خانم رضایی", role: "حسابداری", phone: "02188776655" },
        ],
      },
    });
    expect(res.status).toBe(201);
    const { id } = await json(res);
    const detail = await json(await call(`/suppliers/${id}`, { cookie: sara }));
    expect(detail.notes).toBe("معرفی از نمایشگاه");
    expect(detail.contacts).toHaveLength(2);
    const ahmadi = detail.contacts.find((c: any) => c.name === "آقای احمدی");
    expect(ahmadi).toMatchObject({ role: "مدیر فروش", channel: "whatsapp", phone: "09121234567" });
  });

  it("allows the same landline with different extensions on one supplier", async () => {
    const res = await call("/suppliers", {
      method: "POST", cookie: sara,
      body: {
        name: "شرکت خط ثابت", contacts: [
          { name: "دفتر مرکزی", phone: "02188776655", phoneExtension: "100", attnName: "خانم الف", role: "مالی" },
          { name: "فروش", phone: "02188776655", phoneExtension: "200", attnName: "آقای ب" },
        ],
      },
    });
    expect(res.status).toBe(201);
    const detail = await json(await call(`/suppliers/${(await json(res)).id}`, { cookie: sara }));
    expect(detail.contacts).toHaveLength(2);
    expect(detail.contacts.map((c: any) => c.phoneExtension).sort()).toEqual(["100", "200"]);
    const dup = await call(`/suppliers/${detail.id}/contacts`, { method: "POST", cookie: sara, body: { phone: "02188776655", phoneExtension: "100", name: "تکراری" } });
    expect((await json(dup)).existing).toBe(true);
  });

  it("still accepts the old single-contact body", async () => {
    const res = await call("/suppliers", { method: "POST", cookie: sara, body: { name: "فروشگاه قدیمی", contactName: "حسین", phone: "09351112233" } });
    expect(res.status).toBe(201);
    const detail = await json(await call(`/suppliers/${(await json(res)).id}`, { cookie: sara }));
    expect(detail.contacts).toHaveLength(1);
  });

  it("keeps an unusable phone as raw text for review and rejects a duplicate domain", async () => {
    const bad = await call("/suppliers", { method: "POST", cookie: sara, body: { name: "شماره ناقص", contacts: [{ name: "ب", phone: "12" }] } });
    expect(bad.status).toBe(201);
    const detail = await json(await call(`/suppliers/${(await json(bad)).id}`, { cookie: sara }));
    expect(detail.contacts[0]).toMatchObject({ phone: null, phoneRaw: "12" });
    const dup = await call("/suppliers", { method: "POST", cookie: sara, body: { name: "دامنهٔ تکراری", domain: "golfroosh.ir" } });
    expect(dup.status).toBe(409);
  });

  it("lists contacts with filters and hides the page from organisation users", async () => {
    const all = await json(await call("/contacts", { cookie: sara }));
    expect(all.total).toBe(6);
    expect(all.items[0]).toHaveProperty("supplierName");
    const search = await json(await call(`/contacts?q=${encodeURIComponent("احمدی")}`, { cookie: sara }));
    expect(search.items.map((c: any) => c.name)).toEqual(["آقای احمدی"]);
    expect((await json(await call("/contacts?channel=whatsapp", { cookie: sara }))).total).toBe(1);
    expect((await json(await call("/contacts?hasPhone=1&limit=1", { cookie: sara }))).items).toHaveLength(1);
    expect((await call("/contacts", { cookie: org })).status).toBe(403);
    expect((await call("/contacts")).status).toBe(401);
  });

  it("reports lead counts per stage on each request", async () => {
    const reqId = (await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "قهوه" } }))).id;
    const sups = await json(await call("/suppliers", { cookie: sara }));
    const ids: string[] = sups.items.slice(0, 3).map((s: any) => s.id);
    expect((await call(`/requests/${reqId}/leads`, { method: "POST", cookie: sara, body: { supplierIds: ids } })).status).toBe(201);
    const board = await json(await call(`/leads/board?requestId=${reqId}`, { cookie: sara }));
    const first = board.columns.queued.cards[0];
    expect((await call(`/leads/${first.id}`, { method: "PATCH", cookie: sara, body: { stage: "contacted" } })).status).toBe(200);
    const list = await json(await call("/requests?status=active", { cookie: sara }));
    const row = list.find((r: any) => r.id === reqId);
    expect(row.stages).toEqual({ queued: 2, contacted: 1 });
    expect(row.leads.total).toBe(3);
    // «درگیر» یعنی مسئول نیاز یا صاحب یکی از سرنخ‌ها؛ برای نمای نیازهای پایپ‌لاین
    const [{ id: saraId }] = await db.execute<{ id: string }>(sql`select id from users where username = 'sara'`);
    const mine = await json(await call(`/requests?involving=${saraId}`, { cookie: sara }));
    expect(mine.map((r: any) => r.id)).toContain(reqId);
    const [{ id: otherId }] = await db.execute<{ id: string }>(sql`select id from users where username = 'org1'`);
    expect(await json(await call(`/requests?involving=${otherId}`, { cookie: sara }))).toEqual([]);
  });

  it("assigns several requests to one person at once, skipping closed ones and moving open leads on request", async () => {
    const admin = await login("admin", "admin-pass-123");
    const [{ id: saraId }] = await db.execute<{ id: string }>(sql`select id from users where username = 'sara'`);
    const mk = async (title: string) => (await json(await call("/requests", { method: "POST", cookie: admin, body: { title } }))).id as number;
    const [a, b, closed] = [await mk("نیاز الف"), await mk("نیاز ب"), await mk("نیاز بسته")];
    expect((await call(`/requests/${closed}`, { method: "PATCH", cookie: admin, body: { status: "done" } })).status).toBe(200);

    // کارشناس اجازهٔ اساین گروهی ندارد
    expect((await call("/requests/assign-bulk", { method: "POST", cookie: sara, body: { requestIds: [a], assigneeId: saraId } })).status).toBe(403);

    const res = await json(await call("/requests/assign-bulk", { method: "POST", cookie: admin, body: { requestIds: [a, b, closed, a], assigneeId: saraId } }));
    expect(res).toMatchObject({ assigned: 2, unchanged: 0, skipped: 1 });
    const rows = await json(await call("/requests?assignee=me&limit=50", { cookie: sara }));
    expect(rows.map((r: any) => r.id)).toEqual(expect.arrayContaining([a, b]));
    expect(rows.some((r: any) => r.id === closed)).toBe(false);

    // دوباره همان کار: چیزی عوض نمی‌شود
    expect(await json(await call("/requests/assign-bulk", { method: "POST", cookie: admin, body: { requestIds: [a, b], assigneeId: saraId } }))).toMatchObject({ assigned: 0, unchanged: 2 });
    // کاربر غیرعملیاتی مسئول نمی‌شود
    const [{ id: orgUser }] = await db.execute<{ id: string }>(sql`select id from users where username = 'org1'`);
    expect((await call("/requests/assign-bulk", { method: "POST", cookie: admin, body: { requestIds: [a], assigneeId: orgUser } })).status).toBe(400);
  });
});
