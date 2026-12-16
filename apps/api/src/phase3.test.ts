import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { periodOfInstant, periodRange, nextPeriod, tehranIsoDate } from "@triboon/shared";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("commissions and settlements API", () => {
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

  const today = tehranIsoDate(new Date());
  const period = periodOfInstant(new Date());
  let admin: string, sara: string, mgr: string, fin: string, saraId: string, supplierId: string, dealId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const inserted = await db.insert(users).values([
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "mgr", name: "مدیر تهاتر", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "fin", name: "مالی", role: "finance", passwordHash: await hashPassword("fin-pass-123") },
    ]).returning({ id: users.id, username: users.username });
    saraId = inserted.find((u) => u.username === "sara")!.id;
    [admin, sara, mgr, fin] = await Promise.all([login("admin", "admin-pass-123"), login("sara", "sara-pass-123"), login("mgr", "mgr-pass-123"), login("fin", "fin-pass-123")]);
    [{ id: supplierId }] = await db.execute<{ id: string }>(sql`insert into suppliers (name, name_key, domain, source) values ('rio.coffee', 'riocoffee', 'rio.coffee', 'manual') returning id`);
  });
  afterAll(() => close());

  it("seeds the Hadi-sheet rules and creates entries when a deal is registered", async () => {
    const rules = await json(await call("/commissions/rules", { cookie: mgr }));
    expect(rules.triboon.rules.map((r: any) => r.ratePct)).toEqual(["0", "0", "3.5", "2"]);
    expect((await call("/commissions/rules", { cookie: sara })).status).toBe(403);

    const res = await call("/deals", { method: "POST", cookie: sara, body: { supplierId, dealDate: today, lines: [{ kind: "list_media", listKind: "reportage", amount: 10_000_000 }, { kind: "cash_received", amount: 2_000_000 }] } });
    expect(res.status).toBe(201);
    dealId = (await json(res)).id;
    const entries = await json(await call(`/commissions/entries?period=${period}`, { cookie: fin }));
    const tri = entries.find((e: any) => e.payer === "triboon");
    expect(tri).toMatchObject({ base: 12_000_000, suggested: "200000.000", final: "200000.000", override: null });
    expect(tri.breakdown.map((b: any) => b.ruleLabel)).toEqual(["از لیست (غیردارایی)", "نقد، شارژ پنل و سایر (خارج از لیست)"]);
  });

  it("isolates specialist deals and dashboard even with a different specialist filter", async () => {
    await db.insert(users).values({ username: "mina", name: "مینا", role: "specialist", passwordHash: await hashPassword("mina-pass-123") });
    const cookie = await login("mina", "mina-pass-123");
    for (const path of ["/accounts", "/reports/performance", "/commissions/periods", `/commissions/entries?period=${period}`, `/settlements?period=${period}`]) {
      expect((await call(path, { cookie: sara })).status).toBe(403);
    }
    expect(await json(await call(`/deals?specialistId=${saraId}&supplierId=${supplierId}`, { cookie })))
      .toMatchObject({ items: [], total: 0, totalAmount: 0, specialists: [] });
    expect((await call(`/deals/${dealId}`, { cookie })).status).toBe(404);
    expect((await call(`/deals/${dealId}`, { cookie, method: "PATCH", body: { note: "تغییر" } })).status).toBe(404);
    expect((await call(`/deals/${dealId}/review`, { cookie, method: "POST", body: {} })).status).toBe(404);
    expect((await call(`/deals/${dealId}`, { cookie: sara })).status).toBe(200);
    expect(await json(await call("/dashboard", { cookie }))).toMatchObject({ kpis: { monthDeals: 0, monthDealsValue: 0 }, activity: [] });
    expect(await json(await call("/dashboard", { cookie: sara }))).toMatchObject({ kpis: { monthDeals: 1, monthDealsValue: 12_000_000 } });
  });

  it("requires a reason for overrides, and the override replaces the suggestion", async () => {
    const [tri] = (await json(await call(`/commissions/entries?period=${period}`, { cookie: mgr }))).filter((e: any) => e.payer === "triboon");
    const patch = (body: unknown, cookie = fin) => call(`/commissions/entries/${tri.id}`, { method: "PATCH", cookie, body });
    expect((await patch({ amount: 250_000.5 })).status).toBe(400);
    expect((await patch({ amount: 250_000.5, reason: "توافق ویژه" }, sara)).status).toBe(403);
    expect((await patch({ amount: 250_000.5, reason: "توافق ویژه" })).status).toBe(200);
    const after = (await json(await call(`/commissions/entries?period=${period}`, { cookie: mgr }))).find((e: any) => e.id === tri.id);
    expect(after).toMatchObject({ suggested: "200000.000", override: "250000.500", final: "250000.500", overrideReason: "توافق ویژه" });
    expect((await patch({ amount: null })).status).toBe(200);
    expect((await json(await call(`/commissions/entries?period=${period}`, { cookie: mgr }))).find((e: any) => e.id === tri.id).final).toBe("200000.000");
  });

  let settlementId: number;
  it("generates a draft settlement for finance", async () => {
    expect((await call("/settlements/generate", { method: "POST", cookie: sara, body: { period } })).status).toBe(403);
    expect(await json(await call("/settlements/generate", { method: "POST", cookie: fin, body: { period } }))).toEqual({ generated: 1, skipped: 0 });
    const list = await json(await call(`/settlements?period=${period}`, { cookie: fin }));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ payee: "سارا", status: "draft", total: "200000.000", roundedTotal: 200_000 });
    settlementId = list[0].id;
    const mine = await json(await call(`/settlements?period=${period}`, { cookie: mgr }));
    expect(mine).toHaveLength(1);
    // خط دستی
    const add = await call(`/settlements/${settlementId}/lines`, { method: "POST", cookie: fin, body: { type: "reimbursement", payer: "kousha", amount: 3_169_410, label: "کوشا زودتر پرداخت کرده" } });
    expect(add.status).toBe(201);
    expect((await json(await call(`/settlements?period=${period}`, { cookie: fin })))[0].total).toBe("3369410.000");
    // ساخت دوباره خطوط دستی را نگه می‌دارد
    await call("/settlements/generate", { method: "POST", cookie: fin, body: { period } });
    expect((await json(await call(`/settlements?period=${period}`, { cookie: fin })))[0].lines.filter((l: any) => l.manual)).toHaveLength(1);
  });

  it("walks the approval workflow in order with the right roles", async () => {
    const act = (action: string, cookie: string) => call(`/settlements/${settlementId}/${action}`, { method: "POST", cookie, body: {} });
    expect((await act("finance-approve", fin)).status).toBe(409); // اول مدیر
    expect((await act("manager-approve", fin)).status).toBe(403);
    expect((await act("manager-approve", mgr)).status).toBe(200);
    expect((await act("finance-approve", mgr)).status).toBe(403);
    expect((await act("finance-approve", fin)).status).toBe(200);
    expect((await call(`/settlements/${settlementId}/lines`, { method: "POST", cookie: fin, body: { type: "advance", amount: -1000, label: "x y" } })).status).toBe(409);
    expect((await act("pay", fin)).status).toBe(200);
    expect((await act("reopen", mgr)).status).toBe(400); // دلیل الزامی است
    expect((await call(`/settlements/${settlementId}/reopen`, { method: "POST", cookie: mgr, body: { reason: "اشتباه" } })).status).toBe(409); // پرداخت‌شده برنمی‌گردد
  });

  it("never changes a closed month: a later deal edit becomes an adjustment in the next open period", async () => {
    // ویرایش مبلغ توافق ماه بسته‌شده: ۱۰ میلیون → ۲۰ میلیون (کمیسیون ۲۰۰٬۰۰۰ → ۴۰۰٬۰۰۰)
    const edit = await call(`/deals/${dealId}`, { method: "PATCH", cookie: sara, body: { lines: [{ kind: "list_media", listKind: "reportage", amount: 20_000_000 }, { kind: "cash_received", amount: 2_000_000 }] } });
    expect(edit.status).toBe(200);
    const closed = (await json(await call(`/settlements?period=${period}`, { cookie: fin })))[0];
    expect(closed).toMatchObject({ status: "paid", total: "3369410.000" }); // دست نخورده
    const next = nextPeriod(period);
    const open = (await json(await call(`/settlements?period=${next}`, { cookie: fin })))[0];
    expect(open.status).toBe("draft");
    expect(open.lines).toHaveLength(1);
    expect(open.lines[0]).toMatchObject({ type: "adjustment", payer: "triboon", amount: "200000.000", sourceSettlementId: closed.id });
    expect(open.total).toBe("200000.000");
    // ویرایش دوباره، اصلاحیه را به‌جای تکرار، به‌روز می‌کند
    await call(`/deals/${dealId}`, { method: "PATCH", cookie: sara, body: { lines: [{ kind: "list_media", listKind: "reportage", amount: 30_000_000 }] } });
    const again = (await json(await call(`/settlements?period=${next}`, { cookie: fin })))[0];
    expect(again.lines.filter((l: any) => l.type === "adjustment")).toHaveLength(1);
    expect(again.lines[0].amount).toBe("400000.000");
  });

  it("versions rules from an effective date and refuses dates inside closed months", async () => {
    const rules = [{ priority: 1, label: "همه ۵٪", conditions: {}, ratePct: "5", fixedAmount: null }];
    const early = await call("/commissions/rules/triboon", { method: "PUT", cookie: mgr, body: { effectiveFrom: today, rules } });
    expect(early.status).toBe(400); // ماه جاری بسته شده است
    const future = periodRangeStart(nextPeriod(nextPeriod(period)));
    const ok = await call("/commissions/rules/triboon", { method: "PUT", cookie: mgr, body: { effectiveFrom: future, rules } });
    expect(ok.status).toBe(201);
    const versions = (await json(await call("/commissions/rules", { cookie: mgr }))).triboon.versions;
    expect(versions).toHaveLength(2);
    const preview = await json(await call("/commissions/rules/preview", { method: "POST", cookie: mgr, body: { payer: "triboon", period, rules } }));
    expect(preview).toMatchObject({ deals: 1, proposed: "1500000.000" });
  });

  it("simulates pay schemes on manual numbers and on a real month", async () => {
    const scheme = { mode: "salary", salary: 30_000_000, baseKinds: ["list_media"], floor: 1_000_000_000, belowFloor: "prorate", tierMethod: "total", draw: "none",
      tiers: [{ from: 1_200_000_000, ratePct: "0.5" }, { from: 1_400_000_000, ratePct: "1" }] };
    const manual = await json(await call("/commissions/simulate", { method: "POST", cookie: mgr, body: { scheme, sales: 1_400_000_000 } }));
    expect(manual).toMatchObject({ total: "44000000.000", rounded: 44_000_000 });
    expect(manual.lines.map((l: any) => l.type)).toEqual(["tier_commission", "salary"]);
    const real = await json(await call("/commissions/simulate", { method: "POST", cookie: mgr, body: { scheme: { ...scheme, mode: "commission", salary: 0, tiers: [] }, real: { period, payeeId: saraId } } }));
    expect(real.inputs.sales).toBe(30_000_000);
    expect(real.inputs.triboon).toBe("600000.000");
    expect((await call("/commissions/simulate", { method: "POST", cookie: sara, body: { scheme } })).status).toBe(403);
    // ذخیرهٔ طرح و اعمال در تسویه‌های بعدی
    const save = await call(`/commissions/schemes/${saraId}`, { method: "PUT", cookie: mgr, body: { effectiveFrom: periodRangeStart(nextPeriod(nextPeriod(period))), config: { ...scheme, tiers: scheme.tiers } } });
    expect(save.status).toBe(201);
  });

  it("exports the month as an Excel file for finance only", async () => {
    const res = await call(`/settlements/export?period=${period}`, { cookie: fin });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    expect((await call(`/settlements/export?period=${period}`, { cookie: sara })).status).toBe(403);
    void admin;
  });

  it("keeps an event ledger, requires reasons, guards stale totals, forbids self-approval and allows reversing a payment", async () => {
    const next = nextPeriod(nextPeriod(period));
    await db.execute(sql`insert into settlements (period, payee_id, status, rounded_total, total_milli) values (${next}, (select id from users where username = 'mgr'), 'draft', 5000000, 5000000000), (${next}, ${saraId}, 'draft', 7000000, 7000000000)`);
    const [mine, hers] = await db.execute<{ id: number; payee_id: string }>(sql`select id, payee_id from settlements where period = ${next} order by (payee_id = ${saraId}) asc`);
    const act = (id: number, action: string, cookie: string, body: unknown = {}) => call(`/settlements/${id}/${action}`, { method: "POST", cookie, body });
    // کسی تسویهٔ خودش را تأیید نمی‌کند (مدیر خودش دریافت‌کننده است)
    expect((await act(mine.id, "manager-approve", mgr)).status).toBe(403);
    // مبلغ کهنه
    expect((await act(hers.id, "manager-approve", mgr, { expectedTotal: 1 })).status).toBe(409);
    expect((await act(hers.id, "manager-approve", mgr, { expectedTotal: 7_000_000, note: "با گزارش ماه تطبیق دادم" })).status).toBe(200);
    // بازگشت به پیش‌نویس بدون دلیل نمی‌شود
    expect((await act(hers.id, "reopen", mgr)).status).toBe(400);
    expect((await act(hers.id, "reopen", mgr, { reason: "یک پیش‌پرداخت جا افتاده" })).status).toBe(200);
    expect((await act(hers.id, "manager-approve", mgr)).status).toBe(200);
    // دو نفر جدا (تنظیم)
    await call("/settings/settlements.separateApprovers", { method: "PUT", cookie: admin, body: { value: true } });
    expect((await act(hers.id, "finance-approve", mgr)).status).toBe(403); // مدیر به‌خاطر نقش هم رد می‌شود
    await db.execute(sql`update settlements set manager_approved_by = (select id from users where username = 'fin') where id = ${hers.id}`);
    expect((await act(hers.id, "finance-approve", fin)).status).toBe(403); // همان تأییدکنندهٔ مدیر
    await call("/settings/settlements.separateApprovers", { method: "PUT", cookie: admin, body: { value: false } });
    expect((await act(hers.id, "finance-approve", fin)).status).toBe(200);
    expect((await act(hers.id, "pay", fin, { paidOn: today, method: "bank", reference: "TRK-1234", note: "فیش ضمیمه شد" })).status).toBe(200);
    const paid = (await json(await call(`/settlements?period=${next}`, { cookie: fin }))).find((x: any) => x.id === hers.id);
    expect(paid.payment).toMatchObject({ paidOn: today, method: "انتقال بانکی", reference: "TRK-1234" });
    expect(paid.events.map((e: any) => e.type)).toEqual(["manager_approve", "reopen", "manager_approve", "finance_approve", "pay"]);
    expect(paid.events[0]).toMatchObject({ note: "با گزارش ماه تطبیق دادم", by: "مدیر تهاتر" });
    // برگشت پرداخت: فقط با دلیل و فقط مالی
    expect((await act(hers.id, "reverse-payment", fin)).status).toBe(400);
    expect((await act(hers.id, "reverse-payment", mgr, { reason: "فیش برگشت خورد" })).status).toBe(403);
    expect((await act(hers.id, "reverse-payment", fin, { reason: "فیش برگشت خورد" })).status).toBe(200);
    const back = (await json(await call(`/settlements?period=${next}`, { cookie: fin }))).find((x: any) => x.id === hers.id);
    expect(back).toMatchObject({ status: "finance_approved", payment: null });
    expect(back.events.at(-1)).toMatchObject({ type: "reverse_payment", note: "فیش برگشت خورد", from: "paid", to: "finance_approved" });
    expect((await call(`/settlements/${hers.id}/notes`, { method: "POST", cookie: mgr, body: { body: "فردا دوباره پرداخت می‌شود" } })).status).toBe(201);
  });

});
const periodRangeStart = (p: string) => periodRange(p).start;
