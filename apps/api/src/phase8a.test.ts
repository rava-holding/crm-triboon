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
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(32)]);

describe.skipIf(!url)("counterparty accounts and the public portal", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string; form?: FormData; ip?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.form ? { origin: "http://localhost" } : {}), ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}), ...(init.ip ? { "x-forwarded-for": init.ip } : {}) },
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  const json = async (res: Response) => (await res.json()) as any;
  const login = async (u: string, p: string) => (await call("/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];

  let mgr: string, sara: string, fin: string, org: string, master: string, other: string, tribOrg: number;
  const M = 1_000_000;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [o] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    tribOrg = o.id;
    await db.insert(users).values([
      { username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "fin", name: "مالی", role: "finance", passwordHash: await hashPassword("fin-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: o.id, passwordHash: await hashPassword("org-pass-123") },
    ]);
    [mgr, sara, fin, org] = await Promise.all([login("mgr", "mgr-pass-123"), login("sara", "sara-pass-123"), login("fin", "fin-pass-123"), login("org1", "org-pass-123")]);
    [{ id: master }, { id: other }] = await db.execute<{ id: string }>(sql`insert into suppliers (name, name_key, domain, source) values ('مسترکالا', 'mastercala', 'mastercala.ir', 'manual'), ('دیگری', 'digari', 'other.ir', 'manual') returning id`);
  });
  afterAll(() => close());

  const facility = (cookie: string, body: Record<string, unknown> = {}, supplier = master) =>
    call(`/accounts/${supplier}/facilities`, { method: "POST", cookie, body: { direction: "received", assetKind: "goods", title: "خرید کالا از مسترکالا", amount: 500 * M, basis: "verbal", evidence: "تلفنی با آقای احمدی", ...body } });
  const entry = (cookie: string, body: Record<string, unknown>, supplier = master) => call(`/accounts/${supplier}/entries`, { method: "POST", cookie, body });

  let facId: string;

  it("tracks a verbal 500M credit with 300M used and 200M left", async () => {
    const f = await facility(mgr);
    expect(f.status).toBe(201);
    facId = (await json(f)).id;
    expect((await entry(mgr, { facilityId: facId, type: "usage", amount: 300 * M, description: "۱۰ دستگاه لپ‌تاپ", orgIds: [tribOrg, tribOrg + 1] })).status).toBe(201);
    const v = await json(await call(`/accounts/${master}`, { cookie: fin }));
    expect(v.facilities[0]).toMatchObject({ amount: 500 * M, used: 300 * M, remaining: 200 * M, basis: "verbal", overdrawn: false });
    expect(v.summary.received).toMatchObject({ committed: 500 * M, used: 300 * M, remaining: 200 * M, open: 200 * M });
    expect(v.summary.net).toBe(300 * M);
    expect(v.entries[0]).toMatchObject({ description: "۱۰ دستگاه لپ‌تاپ", orgIds: [tribOrg, tribOrg + 1] });
    expect(v.entries[0].orgNames).toHaveLength(2); // چند شرکت ذی‌نفع
    expect((await entry(mgr, { facilityId: facId, type: "usage", amount: 1, orgIds: [99999] })).status).toBe(400);
  });

  it("refuses usage beyond the commitment unless explicitly allowed with a reason, and serialises races", async () => {
    const over = await entry(mgr, { facilityId: facId, type: "usage", amount: 250 * M });
    expect(over.status).toBe(409);
    expect((await json(over)).fields.amount).toBe("بیشتر از مانده");
    expect((await entry(mgr, { facilityId: facId, type: "usage", amount: 250 * M, allowOverdraw: true })).status).toBe(400); // دلیل الزامی
    // دو مصرف هم‌زمان ۱۵۰م روی مانده ۲۰۰م: فقط یکی می‌گذرد
    const [a, b] = await Promise.all([entry(mgr, { facilityId: facId, type: "usage", amount: 150 * M }), entry(mgr, { facilityId: facId, type: "usage", amount: 150 * M })]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const v = await json(await call(`/accounts/${master}`, { cookie: mgr }));
    expect(v.facilities[0].used).toBe(450 * M);
    const forced = await entry(mgr, { facilityId: facId, type: "usage", amount: 100 * M, allowOverdraw: true, overdrawReason: "قول گرفتیم اضافه شود" });
    expect(forced.status).toBe(201);
    const after = await json(await call(`/accounts/${master}`, { cookie: mgr }));
    expect(after.facilities[0]).toMatchObject({ used: 550 * M, remaining: -50 * M, overdrawn: true });
    expect(after.summary.received.overdrawn).toBe(50 * M);
    expect(after.entries[0].description).toContain("بیش از تعهد");
  });

  it("limits who can do what and keeps organisations out", async () => {
    expect((await call(`/accounts/${master}`, { cookie: org })).status).toBe(403);
    expect((await call("/accounts", { cookie: org })).status).toBe(403);
    expect((await facility(sara)).status).toBe(403);
    expect((await call(`/accounts/${master}`, { cookie: sara })).status).toBe(403);
    expect((await facility(fin)).status).toBe(403); // مالی فقط می‌بیند
    const entries = (await json(await call(`/accounts/${master}`, { cookie: mgr }))).entries;
    const id = entries[0].id;
    expect((await call(`/accounts/entries/${id}/void`, { method: "POST", cookie: sara, body: { reason: "اشتباه" } })).status).toBe(403);
    expect((await call(`/accounts/facilities/${facId}/amount`, { method: "POST", cookie: sara, body: { amount: 900 * M, reason: "x y z" } })).status).toBe(403);
    expect((await call(`/accounts/${master}/links`, { method: "POST", cookie: sara, body: {} })).status).toBe(403);
    expect((await entry(sara, { facilityId: facId, type: "adjust", amount: 1, increases: false })).status).toBe(403);
    expect((await entry(mgr, { facilityId: "00000000-0000-4000-8000-000000000000", type: "usage", amount: 1 })).status).toBe(404);
    expect((await entry(mgr, { type: "usage", amount: 1 })).status).toBe(400);
  });

  it("voids entries without deleting them, restoring the remaining credit", async () => {
    const before = await json(await call(`/accounts/${master}`, { cookie: mgr }));
    const last = before.entries.find((e: any) => e.description?.includes("بیش از تعهد"));
    expect((await call(`/accounts/entries/${last.id}/void`, { method: "POST", cookie: mgr, body: { reason: "مبلغ اشتباه بود" } })).status).toBe(200);
    expect((await call(`/accounts/entries/${last.id}/void`, { method: "POST", cookie: mgr, body: { reason: "دوباره" } })).status).toBe(409);
    const after = await json(await call(`/accounts/${master}`, { cookie: mgr }));
    expect(after.facilities[0]).toMatchObject({ used: 450 * M, remaining: 50 * M, overdrawn: false });
    expect(after.entries.find((e: any) => e.id === last.id)).toMatchObject({ voided: true, voidReason: "مبلغ اشتباه بود" });
    const [row] = await db.execute<{ n: number }>(sql`select count(*)::int n from audit_log where action = 'void'`);
    expect(row.n).toBe(1);
  });

  it("nets both directions, cash payments and the legacy credit from deals", async () => {
    const given = await json(await facility(mgr, { direction: "given", assetKind: "media", title: "اعتبار رسانه برای مسترکالا", amount: 400 * M, basis: "contract" }));
    await entry(mgr, { facilityId: given.id, type: "usage", amount: 250 * M, description: "کمپین پاییز" });
    await entry(mgr, { type: "payment_out", amount: 100 * M, description: "تسویه نقدی" });
    await entry(mgr, { type: "payment_in", amount: 30 * M });
    await db.execute(sql`insert into credit_ledger (supplier_id, kind, entry_type, amount, occurred_on) values (${master}, 'list_media', 'grant', ${50 * M}, '2026-10-01'), (${master}, 'list_media', 'consume', ${20 * M}, '2026-10-05')`);
    const v = await json(await call(`/accounts/${master}`, { cookie: mgr }));
    expect(v.summary.given).toMatchObject({ committed: 450 * M, used: 270 * M }); // ۴۰۰ + ۵۰ قدیمی
    expect(v.summary.paymentsOut).toBe(100 * M);
    expect(v.summary.net).toBe(450 * M - 270 * M - 100 * M + 30 * M);
    expect(v.facilities.some((f: any) => f.legacy && f.amount === 50 * M && f.used === 20 * M)).toBe(true);
    const bad = await entry(mgr, { facilityId: facId, type: "payment_out", amount: 1 });
    expect(bad.status).toBe(400);
    const ov = await json(await call("/accounts", { cookie: fin }));
    expect(ov.rows.map((r: any) => r.supplier.name)).toEqual(["مسترکالا"]);
  });

  it("closes, reopens and cancels facilities with the right guards", async () => {
    const f = (await json(await facility(mgr, { title: "اعتبار دوم", amount: 100 * M }))).id;
    expect((await call(`/accounts/facilities/${f}/close`, { method: "POST", cookie: sara, body: { reason: "تمام شد" } })).status).toBe(403);
    await entry(mgr, { facilityId: f, type: "usage", amount: 10 * M });
    expect((await call(`/accounts/facilities/${f}/cancel`, { method: "POST", cookie: mgr, body: { reason: "اشتباه ثبت شد" } })).status).toBe(409); // ریز دارد
    expect((await call(`/accounts/facilities/${f}/amount`, { method: "POST", cookie: mgr, body: { amount: 5 * M, reason: "کاهش" } })).status).toBe(409); // کمتر از مصرف
    expect((await call(`/accounts/facilities/${f}/amount`, { method: "POST", cookie: mgr, body: { amount: 150 * M, reason: "وعدهٔ بیشتر" } })).status).toBe(200);
    expect((await call(`/accounts/facilities/${f}/close`, { method: "POST", cookie: mgr, body: { reason: "کار تمام شد" } })).status).toBe(200);
    expect((await entry(mgr, { facilityId: f, type: "usage", amount: 1 * M })).status).toBe(409); // بسته است
    expect((await call(`/accounts/facilities/${f}/reopen`, { method: "POST", cookie: mgr, body: {} })).status).toBe(200);
    const empty = (await json(await facility(mgr, { title: "اشتباهی", amount: 1 * M }))).id;
    expect((await call(`/accounts/facilities/${empty}/cancel`, { method: "POST", cookie: mgr, body: { reason: "اشتباه ثبت شد" } })).status).toBe(200);
  });

  it("stores evidence images safely and exports an Excel statement", async () => {
    const form = (data: Buffer, type: string) => { const f = new FormData(); f.append("file", new File([new Uint8Array(data)], "چت.png", { type })); return f; };
    expect((await call(`/accounts/facilities/${facId}/attachments`, { method: "POST", cookie: mgr, form: form(Buffer.from("<script>"), "image/png") })).status).toBe(400);
    const ok = await call(`/accounts/facilities/${facId}/attachments`, { method: "POST", cookie: mgr, form: form(PNG, "image/png") });
    expect(ok.status).toBe(201);
    const att = await json(ok);
    const file = await call(`/accounts/attachments/${att.id}`, { cookie: fin });
    expect(file.headers.get("content-security-policy")).toContain("sandbox");
    expect((await call(`/accounts/attachments/${att.id}`, { cookie: org })).status).toBe(403);
    const x = await call(`/accounts/${master}/export`, { cookie: fin });
    expect(x.headers.get("content-type")).toContain("spreadsheetml");
    expect((await x.arrayBuffer()).byteLength).toBeGreaterThan(2000);
  });

  it("serves a read-only portal through a revocable link without leaking internal data", async () => {
    await call(`/accounts/facilities/${facId}`, { method: "PUT", cookie: mgr, body: { internalNote: "فقط داخلی؛ مذاکرهٔ سخت بود", evidenceUrl: "https://t.me/internal-chat" } });
    await entry(mgr, { facilityId: facId, type: "usage", amount: 1 * M, description: "مخفی از طرف‌حساب", visible: false });
    await call(`/accounts/${other}/facilities`, { method: "POST", cookie: mgr, body: { direction: "given", title: "طرف‌حساب دیگر", amount: 77 * M } });

    const made = await json(await call(`/accounts/${master}/links`, { method: "POST", cookie: mgr, body: { label: "برای آقای احمدی", expiresInDays: 7 } }));
    expect(made.token.length).toBeGreaterThan(30);
    const [stored] = await db.execute<{ token_hash: string }>(sql`select token_hash from account_share_links limit 1`);
    expect(stored.token_hash).not.toContain(made.token); // فقط هش ذخیره می‌شود

    const portal = await json(await call(`/portal/${made.token}`));
    expect(portal.supplier.name).toBe("مسترکالا");
    const text = JSON.stringify(portal);
    expect(text).not.toContain("فقط داخلی");
    expect(text).not.toContain("internal-chat");
    expect(text).not.toContain("مخفی از طرف‌حساب");
    expect(text).not.toContain("طرف‌حساب دیگر");
    expect(text).not.toContain("سارا"); // نام کارکنان
    expect(portal.facilities.every((f: any) => f.attachments.length === 0 && f.internalNote === null)).toBe(true);
    // ردیف مخفی (۱م) نه در ردیف‌ها هست نه در جمع‌های پورتال؛ مدیر ۴۶۱م می‌بیند و طرف‌حساب ۴۶۰م
    expect(portal.summary.received.used).toBe(460 * M);
    expect((await json(await call(`/accounts/${master}`, { cookie: mgr }))).summary.received.used).toBe(461 * M);

    // اعتراض از پورتال → ردیف مورد اعتراض + پیام باز + شمارنده
    const e = portal.entries.find((x: any) => x.description === "۱۰ دستگاه لپ‌تاپ");
    expect((await call(`/portal/${made.token}/entries/${e.id}/ack`, { method: "POST", body: { state: "disputed" } })).status).toBe(400);
    expect((await call(`/portal/${made.token}/entries/${e.id}/ack`, { method: "POST", body: { state: "disputed", note: "ما فقط ۸ دستگاه تحویل دادیم", name: "احمدی" } })).status).toBe(200);
    const d = await json(await call("/accounts/disputes", { cookie: mgr }));
    expect(d.count).toBe(1);
    expect(d.items[0]).toMatchObject({ supplier: "مسترکالا", note: "ما فقط ۸ دستگاه تحویل دادیم" });
    expect(d.openMessages).toBe(1);
    expect((await json(await call(`/accounts/${master}`, { cookie: mgr }))).summary.openDisputes).toBe(1);
    // ردیف مخفی یا ردیف طرف‌حساب دیگر قابل تأیید نیست
    const hidden = (await json(await call(`/accounts/${master}`, { cookie: mgr }))).entries.find((x: any) => !x.visible);
    expect((await call(`/portal/${made.token}/entries/${hidden.id}/ack`, { method: "POST", body: { state: "confirmed" } })).status).toBe(404);
    expect((await call(`/portal/${made.token}/comments`, { method: "POST", body: { body: "سلام، لطفاً بررسی کنید" } })).status).toBe(201);

    // لینک نامعتبر، ابطال‌شده و منقضی‌شده همه ۴۰۴ یکسان
    expect((await call(`/portal/not-a-real-token`)).status).toBe(404);
    const links = await json(await call(`/accounts/${master}/links`, { cookie: mgr }));
    expect(links[0]).toMatchObject({ label: "برای آقای احمدی", views: 1, revoked: false });
    expect((await call(`/accounts/links/${links[0].id}`, { method: "DELETE", cookie: mgr, body: {} })).status).toBe(200);
    expect((await call(`/portal/${made.token}`)).status).toBe(404);
    const exp = await json(await call(`/accounts/${master}/links`, { method: "POST", cookie: mgr, body: {} }));
    await db.execute(sql`update account_share_links set expires_at = now() - interval '1 day' where id = ${exp.id}`);
    expect((await call(`/portal/${exp.token}`)).status).toBe(404);
  });

  it("adds a new contact for a supplier during a call and de-duplicates by phone", async () => {
    const a = await call(`/suppliers/${master}/contacts`, { method: "POST", cookie: sara, body: { name: "آقای رضایی", phone: "0912 345 6789" } });
    expect(a.status).toBe(201);
    const first = await json(a);
    expect(first).toMatchObject({ name: "آقای رضایی", phone: "09123456789", existing: false });
    const again = await json(await call(`/suppliers/${master}/contacts`, { method: "POST", cookie: sara, body: { phone: "+98 912 345 6789" } }));
    expect(again).toMatchObject({ id: first.id, existing: true });
    const withExt = await json(await call(`/suppliers/${master}/contacts`, { method: "POST", cookie: sara, body: { phone: "02122334455", phoneExtension: "10", name: "ثابت" } }));
    expect(withExt.existing).toBe(false);
    const dupExt = await json(await call(`/suppliers/${master}/contacts`, { method: "POST", cookie: sara, body: { phone: "02122334455", phoneExtension: "10" } }));
    expect(dupExt).toMatchObject({ id: withExt.id, existing: true });
    expect((await call(`/suppliers/${master}/contacts`, { method: "POST", cookie: sara, body: {} })).status).toBe(400);
    expect((await call(`/suppliers/${master}/contacts`, { method: "POST", cookie: org, body: { name: "x" } })).status).toBe(403);
    const named = await call(`/suppliers/${master}/contacts`, { method: "POST", cookie: sara, body: { name: "فقط نام" } });
    expect((await json(named)).phone).toBeNull();
  });

  it("logs messages and notes on a lead without counting them as calls", async () => {
    const [req] = await db.execute<{ id: number }>(sql`insert into barter_requests (assignee_id, code, title, purpose) values ((select id from users where username = 'sara'), 'BTR-9001', 'نیاز تست', 'unknown') returning id`);
    const [lead] = await db.execute<{ id: string }>(sql`insert into leads (request_id, supplier_id, stage) values (${req.id}, ${master}, 'new') returning id`);
    const post = (body: unknown, cookie = sara) => call(`/leads/${lead.id}/notes`, { method: "POST", cookie, body });
    expect((await post({ kind: "message", channel: "whatsapp", direction: "out", body: "لیست قیمت را فرستادم", followUpDays: 2 })).status).toBe(201);
    expect((await post({ kind: "note", body: "گفتند هفتهٔ بعد مدیر برمی‌گردد" })).status).toBe(201);
    expect((await post({ kind: "note", body: "  " })).status).toBe(400);
    expect((await post({ kind: "note", body: "x" }, org)).status).toBe(403);
    const d = await json(await call(`/leads/${lead.id}`, { cookie: sara }));
    expect(d.activity.map((a: any) => a.kind)).toEqual(["note", "message"]);
    expect(d.activity[1]).toMatchObject({ channel: "whatsapp", direction: "out", text: "لیست قیمت را فرستادم", by: "سارا" });
    expect(d.calls).toBe(0); // پیام و یادداشت تماس حساب نمی‌شوند
    expect(d.nextFollowUpAt).not.toBeNull();
    const tl = await json(await call(`/requests/${req.id}/timeline`, { cookie: mgr }));
    expect(tl.map((t: any) => t.text).join(" ")).toContain("پیام واتساپ");
  });

  it("snoozes a follow-up to a precise time and moves it out of the due-now queue until then", async () => {
    const [req] = await db.execute<{ id: number }>(sql`insert into barter_requests (assignee_id, code, title, purpose) values ((select id from users where username = 'sara'), 'BTR-9002', 'نیاز پیگیری', 'unknown') returning id`);
    const [lead] = await db.execute<{ id: string }>(sql`insert into leads (request_id, supplier_id, stage, owner_id, next_follow_up_at) values (${req.id}, ${other}, 'contacted', (select id from users where username = 'sara'), now() - interval '5 minutes') returning id`);
    const q0 = await json(await call("/calls/queue", { cookie: sara }));
    expect(q0.due.some((l: any) => l.leadId === lead.id)).toBe(true);
    expect((await call(`/leads/${lead.id}/snooze`, { method: "POST", cookie: sara, body: { minutes: 60 } })).status).toBe(200);
    const q1 = await json(await call("/calls/queue", { cookie: sara }));
    expect(q1.due.some((l: any) => l.leadId === lead.id)).toBe(false); // یک ساعت جلوی چشم نیست
    const inLater = q1.later.some((l: any) => l.leadId === lead.id);
    const [{ end_of_day }] = await db.execute<{ end_of_day: boolean }>(sql`select (next_follow_up_at < date_trunc('day', now() at time zone 'Asia/Tehran') at time zone 'Asia/Tehran' + interval '1 day') end_of_day from leads where id = ${lead.id}`);
    expect(inLater).toBe(end_of_day); // امروز → «بعداً»؛ اگر از نیمه‌شب رد شود به روز بعد می‌رود
    await db.execute(sql`update leads set next_follow_up_at = now() - interval '1 minute' where id = ${lead.id}`);
    expect((await json(await call("/calls/queue", { cookie: sara }))).due.some((l: any) => l.leadId === lead.id)).toBe(true); // رسید
    // زمان نامعتبر (گذشته یا خیلی دور) و سرنخ بسته
    expect((await call(`/leads/${lead.id}/snooze`, { method: "POST", cookie: sara, body: { at: new Date(Date.now() - 3600_000).toISOString() } })).status).toBe(400);
    expect((await call(`/leads/${lead.id}/snooze`, { method: "POST", cookie: sara, body: {} })).status).toBe(400);
    expect((await call(`/leads/${lead.id}/snooze`, { method: "POST", cookie: org, body: { minutes: 30 } })).status).toBe(403);
    // پیگیری دقیق هنگام ثبت پیام
    const at = new Date(Date.now() + 90 * 60_000).toISOString();
    expect((await call(`/leads/${lead.id}/notes`, { method: "POST", cookie: sara, body: { kind: "note", body: "یک ساعت و نیم دیگر", followUpAt: at } })).status).toBe(201);
    expect((await json(await call(`/leads/${lead.id}`, { cookie: sara }))).nextFollowUpAt).toBe(at);
  });
});
