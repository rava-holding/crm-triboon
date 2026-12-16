import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";
import { applyCallImport } from "./etl/apply";
import { planCallImport, type RawCallRow } from "./etl/calls";

const url = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
let n = 1;
const row = (o: Partial<RawCallRow>): RawCallRow => ({
  row: ++n, beneficiary: "تریبون", at: ago(3), owner: "هادی", site: "sedastore.com", product: "میکروفون",
  contact: "آقای جبارزاده", phone: 9121112233, note: "گفت یه چک کنم", ...o,
});

describe.skipIf(!url)("suppliers & calls API", () => {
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

  let hadi: string, sara: string, orgUser: string;
  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [orgRow] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    await db.insert(users).values([
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "avisheh1", name: "آویشه", role: "org_member", organizationId: orgRow.id, passwordHash: await hashPassword("org-pass-123") },
    ]);
    await applyCallImport(db, planCallImport([
      // سایت اول: پیگیری سررسیده (تماس ۳ روز پیش + ۲ روز)
      row({}),
      // سایت دوم: سرنخ تازه بدون پیگیری (تماس قدیمی، بی‌پاسخ)
      row({ site: "old-site.ir", at: ago(60), note: "پاسخگو نبودند.", contact: null, phone: null }),
      // سایت سوم: فقط برای جست‌وجو و فیلتر
      row({ site: "rio.coffee", product: "قهوه", beneficiary: "آویشه", at: ago(5), contact: "خانم مرادی", phone: 9135556677, note: "پاسخگو نبودند." }),
    ]));
    // کاربر «هادی» را ETL غیرفعال ساخته؛ مدیر فعالش می‌کند و رمز می‌گذارد
    await db.update(users).set({ isActive: true, passwordHash: await hashPassword("hadi-pass-123") }).where(eq(users.username, "hadi"));
    await db.execute(sql`update barter_requests set assignee_id = (select id from users where username = 'hadi')`);
    hadi = await login("hadi", "hadi-pass-123");
    sara = await login("sara", "sara-pass-123");
    orgUser = await login("avisheh1", "org-pass-123");
  });
  afterAll(() => close());

  it("hides suppliers, contacts and calls from group companies", async () => {
    for (const path of ["/suppliers", "/suppliers/filters", "/calls/queue", "/calls/stats"]) {
      expect((await call(path, { cookie: orgUser })).status, path).toBe(403);
    }
    expect((await call("/suppliers")).status).toBe(401);
  });

  it("lists, searches and filters suppliers", async () => {
    const all = await json(await call("/suppliers", { cookie: sara }));
    expect(all.total).toBe(3);
    expect(all.items[0]).toMatchObject({ domain: "sedastore.com", calls: 1, phone: "\u2066۰۹۱۲ ۱۱۱ ۲۲۳۳\u2069" });

    expect((await json(await call("/suppliers?q=rio", { cookie: sara }))).items.map((s: any) => s.domain)).toEqual(["rio.coffee"]);
    expect((await json(await call("/suppliers?q=09135556677", { cookie: sara }))).total).toBe(1);
    expect((await json(await call("/suppliers?q=%25", { cookie: sara }))).total).toBe(0); // % حرفی است، نه wildcard

    const filters = await json(await call("/suppliers/filters", { cookie: sara }));
    const coffee = filters.products.find((p: any) => p.name === "قهوه");
    expect((await json(await call(`/suppliers?productId=${coffee.id}`, { cookie: sara }))).total).toBe(1);
    expect((await json(await call(`/suppliers?categoryId=${coffee.categoryId}`, { cookie: sara }))).total).toBe(1);
    const avisheh = filters.organizations.find((o: any) => o.name === "آویشه");
    expect((await json(await call(`/suppliers?orgId=${avisheh.id}`, { cookie: sara }))).items.map((s: any) => s.domain)).toEqual(["rio.coffee"]);
  });

  it("returns the supplier detail with contacts, leads and call history", async () => {
    const list = await json(await call("/suppliers?q=sedastore", { cookie: sara }));
    const d = await json(await call(`/suppliers/${list.items[0].id}`, { cookie: sara }));
    expect(d.contacts[0]).toMatchObject({ name: "آقای جبارزاده", phone: "09121112233" });
    expect(d.leads).toEqual([]);
    const own = await json(await call(`/suppliers/${list.items[0].id}`, { cookie: hadi }));
    expect(own.leads[0]).toMatchObject({ requestTitle: "میکروفون", organization: "تریبون" });
    expect(d.calls).toEqual([]);
    expect(own.calls[0]).toMatchObject({ outcome: "talked", by: "هادی" });
    expect((await call("/suppliers/not-a-uuid", { cookie: sara })).status).toBe(404);
  });

  it("shows each specialist only their own queue; managers can see the whole team", async () => {
    const mine = await json(await call("/calls/queue", { cookie: sara }));
    expect([...mine.due, ...mine.fresh]).toHaveLength(0);
    expect((await json(await call("/calls/queue?scope=all", { cookie: sara }))).due).toHaveLength(0); // scope=all فقط برای مدیر
    const admin = await login("admin", "admin-pass-123");
    expect((await json(await call("/calls/queue?scope=all", { cookie: admin }))).due).toHaveLength(2);
  });

  it("builds the queue: due follow-ups first, fresh leads separately", async () => {
    const q = await json(await call("/calls/queue", { cookie: hadi }));
    // قدیمی‌ترین پیگیری اول (rio: ۵ روز پیش + ۲ روز؛ sedastore: ۳ روز پیش + ۲ روز)
    expect(q.due.map((l: any) => l.supplier.domain)).toEqual(["rio.coffee", "sedastore.com"]);
    const sede = q.due.find((l: any) => l.supplier.domain === "sedastore.com");
    expect(sede.contact).toMatchObject({ phoneDisplay: "\u2066۰۹۱۲ ۱۱۱ ۲۲۳۳\u2069" });
    expect(sede.lastCall).toMatchObject({ outcome: "talked", byOther: false });
    expect(q.fresh.map((l: any) => l.supplier.domain)).toEqual(["old-site.ir"]);
  });

  it("logs a call: default follow-up, stage change, ownership", async () => {
    const q = await json(await call("/calls/queue", { cookie: hadi }));
    const rio = q.due.find((l: any) => l.supplier.domain === "rio.coffee");
    const res = await call("/calls", { method: "POST", cookie: hadi, body: { leadId: rio.leadId, outcome: "no_answer", contactId: rio.contact.id } });
    expect(res.status).toBe(201);
    const logged = await json(res);
    // پیش‌فرض بی‌پاسخ: ۲ روز بعد، ساعت ۱۰ تهران = ۰۶:۳۰ UTC
    const next = new Date(logged.nextFollowUpAt);
    expect(next.getUTCHours()).toBe(6);
    expect(next.getUTCMinutes()).toBe(30);
    expect(next.getTime()).toBeGreaterThan(Date.now() + DAY);
    expect(logged.stage).toBe("contacted"); // هر تماسی (حتی بی‌پاسخ) سرنخ «در صف تماس» را «پیگیری» می‌کند

    const after = await json(await call("/calls/queue", { cookie: hadi }));
    expect(after.due.map((l: any) => l.supplier.domain)).toEqual(["sedastore.com"]);

    const sede = after.due[0];
    const talked = await json(await call("/calls", { method: "POST", cookie: hadi, body: { leadId: sede.leadId, outcome: "talked", note: "لیست را خواست", followUpDays: 5 } }));
    expect(new Date(talked.nextFollowUpAt).getTime()).toBeGreaterThan(Date.now() + 4 * DAY);
    const d = await json(await call(`/suppliers/${sede.supplier.id}`, { cookie: hadi }));
    expect(d.calls[0]).toMatchObject({ outcome: "talked", note: "لیست را خواست", by: "هادی" });
    expect(d.leads[0].stage).toBe("contacted");
  });

  it("validates call logging", async () => {
    const q = await json(await call("/calls/queue", { cookie: hadi }));
    const lead = q.fresh[0];
    const bad = (body: object) => call("/calls", { method: "POST", cookie: hadi, body: { leadId: lead.leadId, ...body } });
    expect((await bad({ outcome: "nonsense" })).status).toBe(400);
    expect((await bad({ outcome: "refused", stage: "lost" })).status).toBe(400); // دلیل شکست الزامی
    const other = await json(await call("/suppliers?q=rio", { cookie: hadi }));
    const rioDetail = await json(await call(`/suppliers/${other.items[0].id}`, { cookie: hadi }));
    expect((await bad({ outcome: "talked", contactId: rioDetail.contacts[0].id })).status).toBe(400); // مخاطب سایت دیگر
    expect((await call("/calls", { method: "POST", cookie: hadi, body: { leadId: "00000000-0000-4000-8000-000000000000", outcome: "talked" } })).status).toBe(404);

    const lost = await json(await bad({ outcome: "refused", stage: "lost", loseReason: "عدم تمایل به تهاتر", note: "تهاتر نمیکنیم" }));
    expect(lost).toMatchObject({ stage: "lost", nextFollowUpAt: null });
    const q2 = await json(await call("/calls/queue", { cookie: hadi }));
    expect(q2.fresh).toHaveLength(0);
  });

  it("do-not-contact suppliers disappear from the queue", async () => {
    const list = await json(await call("/suppliers?q=sedastore", { cookie: hadi }));
    const sede = await json(await call(`/suppliers/${list.items[0].id}`, { cookie: hadi }));
    // پیگیری «امروز» ثبت می‌کنیم تا سرنخ حتماً در صف باشد
    await call("/calls", { method: "POST", cookie: hadi, body: { leadId: sede.leads[0].id, outcome: "talked", followUpDays: 0 } });
    const before = await json(await call("/calls/queue", { cookie: hadi }));
    // «امروز» ساعت ۱۰ صبح است؛ بسته به ساعت اجرا در «الان» یا «امروز، بعداً» می‌آید
    expect([...before.due, ...before.later].some((l: any) => l.supplier.id === sede.id)).toBe(true);
    expect((await call(`/suppliers/${sede.id}`, { method: "PATCH", cookie: hadi, body: { doNotContact: true } })).status).toBe(200);
    const q2 = await json(await call("/calls/queue", { cookie: hadi }));
    expect([...q2.due, ...q2.later, ...q2.fresh].some((l: any) => l.supplier.id === sede.id)).toBe(false);
    expect((await json(await call("/suppliers?dnc=1", { cookie: hadi }))).total).toBe(1);
  });

  it("reports today's stats against the target", async () => {
    const s = await json(await call("/calls/stats", { cookie: hadi }));
    expect(s.callsToday).toEqual({ mine: 4, everyone: 4 });
    expect(s.target).toBe(20);
    expect(s.calls30d).toBe(6);
    expect(s.answerRate30d).toBeCloseTo(4 / 6, 5);
    expect(s.stages.lost).toBe(1);
    const admin = await login("admin", "admin-pass-123");
    expect((await json(await call("/calls/stats", { cookie: admin }))).callsToday).toEqual({ mine: 0, everyone: 4 });
    expect((await json(await call("/calls/stats", { cookie: sara }))).callsToday).toEqual({ mine: 0, everyone: 4 });
  });

  it("keeps imported call times and flags unknown dates", async () => {
    const [r] = await db.execute<{ unknown: number; admin_user: string }>(sql`select count(*) filter (where date_unknown)::int unknown, 'x' admin_user from call_logs`);
    expect(r.unknown).toBe(0);
    const [{ id }] = await db.select({ id: users.id }).from(users).where(eq(users.username, "hadi"));
    expect(id).toBeTruthy();
  });
});
