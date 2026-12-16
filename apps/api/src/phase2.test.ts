import { randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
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

async function xlsx(domains: string[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Query result");
  ws.addRow(["Publisher Website - Website → URL"]);
  for (const d of domains) ws.addRow([d]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe.skipIf(!url)("deals, lists and credits API", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; form?: FormData; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      // مرورگر در POST همیشه Origin می‌فرستد؛ حفاظت CSRF برای فرم‌ها به آن نیاز دارد
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.form ? { origin: "http://localhost" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  const json = async (res: Response) => (await res.json()) as any;
  const login = async (u: string, p: string) => (await call("/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];

  let admin: string, sara: string, fin: string, org: string;
  let supplierId: string, leadId: string, triboonId: number, avishehId: number;
  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [a] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    const [t] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'triboon'`);
    avishehId = a.id; triboonId = t.id;
    await db.insert(users).values([
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "fin", name: "مالی", role: "finance", passwordHash: await hashPassword("fin-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: a.id, passwordHash: await hashPassword("org-pass-123") },
    ]);
    await applyCallImport(db, planCallImport([{
      row: 2, beneficiary: "تریبون", at: new Date(), owner: "هادی", site: "rio.coffee", product: "قهوه", contact: null, phone: null, note: "علاقه داشت",
    }]));
    const [s] = await db.execute<{ sid: string; lid: string }>(sql`select s.id sid, l.id lid from suppliers s join leads l on l.supplier_id = s.id`);
    supplierId = s.sid; leadId = s.lid;
    await db.execute(sql`update leads set owner_id = (select id from users where username = 'sara') where id = ${leadId}`);
    await db.execute(sql`update barter_requests set assignee_id = (select id from users where username = 'sara') where id = (select request_id from leads where id = ${leadId})`);
    [admin, sara, fin, org] = await Promise.all([login("admin", "admin-pass-123"), login("sara", "sara-pass-123"), login("fin", "fin-pass-123"), login("org1", "org-pass-123")]);
  });
  afterAll(() => close());

  it("uploads barter lists, archives the previous version and reports the diff", async () => {
    const send = async (cookie: string, domains: string[], title: string) => {
      const form = new FormData();
      form.set("file", new File([await xlsx(domains)], "list.xlsx"));
      form.set("kind", "reportage"); form.set("title", title); form.set("effectiveFrom", "2026-08-23");
      return call("/barter-lists", { method: "POST", form, cookie });
    };
    expect((await send(sara, ["a.ir"], "x")).status).toBe(403); // فقط admin
    const first = await json(await send(admin, ["https://www.A.ir/", "b.ir", "روغن لادن", "b.ir"], "شهریور"));
    expect(first).toMatchObject({ count: 2, skipped: 1, diff: { previousCount: 0, added: 2, removed: 0 } });
    const second = await json(await send(admin, ["b.ir", "c.ir"], "مهر"));
    expect(second.diff).toMatchObject({ previousCount: 2, added: 1, removed: 1, addedSample: ["c.ir"], removedSample: ["a.ir"] });
    const lists = await json(await call("/barter-lists", { cookie: fin }));
    expect(lists.map((l: any) => [l.title, l.isActive, l.items])).toEqual([["مهر", true, 2], ["شهریور", false, 2]]);
    const bad = new FormData(); bad.set("file", new File([Buffer.from("not excel")], "x.xlsx")); bad.set("kind", "reportage"); bad.set("title", "خراب"); bad.set("effectiveFrom", "2026-08-23");
    expect((await call("/barter-lists", { method: "POST", form: bad, cookie: admin })).status).toBe(400);
  });

  it("restricts deals by role", async () => {
    expect((await call("/deals", { cookie: org })).status).toBe(403);
    expect((await call("/deals", { cookie: fin })).status).toBe(200);
    expect((await call("/deals", { method: "POST", cookie: fin, body: {} })).status).toBe(403);
    expect((await call("/credits", { cookie: org })).status).toBe(403);
  });

  let dealId: string;
  it("creates a deal: period from the date, lead won, credit granted from typed lines", async () => {
    const res = await call("/deals", { method: "POST", cookie: sara, body: {
      supplierId, leadId, dealDate: "2026-07-31", recipientOrgIds: [avishehId], goods: "قهوه", isAsset: true, cashPaidAmount: 5_000,
      lines: [
        { kind: "list_media", amount: 200_000, listKind: "reportage", providerOrgId: triboonId },
        { kind: "yektanet_panel", amount: 50_000 },
        { kind: "cash_received", amount: 10_000 },
      ],
    } });
    expect(res.status).toBe(201);
    const d = await json(res);
    dealId = d.id;
    expect(d).toMatchObject({ period: "1405-05", total: 260_000, specialist: "سارا", recipientOrg: "آویشه", isAsset: true, cashPaidAmount: 5_000 });
    expect(d.lines.find((l: any) => l.kind === "list_media")).toMatchObject({ listKind: "reportage", barterListId: expect.any(Number) });
    const [{ stage }] = await db.execute<{ stage: string }>(sql`select stage from leads where id = ${leadId}`);
    expect(stage).toBe("won");
    const bal = await json(await call(`/credits?supplierId=${supplierId}`, { cookie: fin }));
    expect(bal.map((b: any) => [b.kind, b.balance]).sort()).toEqual([["list_media", 200_000], ["yektanet_panel", 50_000]]); // نقد دریافتی اعتبار نیست
  });

  it("validates deal input", async () => {
    const post = (body: object) => call("/deals", { method: "POST", cookie: sara, body: { supplierId, dealDate: "2026-07-31", lines: [{ kind: "other", amount: 1 }], ...body } });
    expect((await post({ lines: [] })).status).toBe(400);
    expect((await post({ lines: [{ kind: "other", amount: 10.5 }] })).status).toBe(400);
    expect((await post({ lines: [{ kind: "other", amount: -1 }] })).status).toBe(400);
    expect((await post({ lines: [{ kind: "bogus", amount: 1 }] })).status).toBe(400);
    expect((await post({ dealDate: "31/07/2026" })).status).toBe(400);
    expect((await post({ supplierId: "00000000-0000-4000-8000-000000000000" })).status).toBe(400);
    expect((await post({ leadId: "00000000-0000-4000-8000-000000000000" })).status).toBe(400);
  });

  it("editing the date moves the settlement period; replacing lines resyncs the ledger", async () => {
    const moved = await json(await call(`/deals/${dealId}`, { method: "PATCH", cookie: sara, body: { dealDate: "2026-08-24" } }));
    expect(moved).toMatchObject({ dealDate: "2026-08-24", period: "1405-06" });
    expect((await json(await call("/deals?period=1405-05", { cookie: fin }))).total).toBe(0);
    expect((await json(await call("/deals?period=1405-06", { cookie: fin }))).totalAmount).toBe(260_000);

    const re = await json(await call(`/deals/${dealId}`, { method: "PATCH", cookie: sara, body: { lines: [{ kind: "list_media", amount: 120_000, listKind: "backlink" }] } }));
    expect(re.total).toBe(120_000);
    const bal = await json(await call(`/credits?supplierId=${supplierId}`, { cookie: fin }));
    expect(bal.map((b: any) => [b.kind, b.balance])).toEqual([["list_media", 120_000]]); // اعتبار شارژ پنل با حذف خط برداشته شد
    expect((await call("/deals/not-a-uuid", { cookie: fin })).status).toBe(404);
  });

  it("consumes credit up to the balance only; adjustments and the ledger", async () => {
    const consume = (amount: number) => call("/credits", { method: "POST", cookie: sara, body: { supplierId, kind: "list_media", entryType: "consume", amount, note: "رپورتاژ روی ناشر X" } });
    expect((await consume(130_000)).status).toBe(409);
    expect(await json(await consume(100_000))).toMatchObject({ balanceAfter: 20_000 });
    expect((await consume(20_001)).status).toBe(409);
    const adj = await json(await call("/credits", { method: "POST", cookie: sara, body: { supplierId, kind: "list_media", entryType: "adjust", amount: 5_000, increases: false, note: "تصحیح" } }));
    expect(adj.balanceAfter).toBe(15_000);
    const ledger = await json(await call(`/credits/ledger?supplierId=${supplierId}`, { cookie: fin }));
    expect(ledger.filter((e: any) => e.kind === "list_media").map((e: any) => e.entryType).sort()).toEqual(["adjust", "consume", "grant"]);
    expect((await call("/credits", { method: "POST", cookie: fin, body: { supplierId, kind: "list_media", entryType: "consume", amount: 1 } })).status).toBe(403);
  });

  it("audits deal changes", async () => {
    const [r] = await db.execute<{ n: number }>(sql`select count(*)::int n from audit_log where entity = 'deal' and entity_id = ${dealId}`);
    expect(r.n).toBe(3);
  });
});
