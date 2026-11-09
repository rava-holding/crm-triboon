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
// PNG امضای معتبر و یک متن که با پسوند png جعل شده
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(32)]);

describe.skipIf(!url)("request details, attachments and catalog", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string; form?: FormData } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.form ? { origin: "http://localhost" } : {}), ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  const json = async (res: Response) => (await res.json()) as any;
  const login = async (u: string, p: string) => (await call("/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];
  const upload = (id: number, cookie: string, data: Buffer, name: string, type: string) => {
    const form = new FormData();
    form.append("file", new File([new Uint8Array(data)], name, { type }));
    return call(`/requests/${id}/attachments`, { method: "POST", cookie, form });
  };

  let mgr: string, sara: string, ali: string, org: string, orgB: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const orgs = await db.execute<{ id: number; code: string }>(sql`select id, code from organizations where code in ('avisheh','imaj')`);
    const oid = (c: string) => orgs.find((o) => o.code === c)!.id;
    await db.insert(users).values([
      { username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "ali", name: "علی", role: "specialist", passwordHash: await hashPassword("ali-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: oid("avisheh"), passwordHash: await hashPassword("org-pass-123") },
      { username: "org2", name: "ایماژ", role: "org_member", organizationId: oid("imaj"), passwordHash: await hashPassword("org-pass-123") },
    ]);
    [mgr, sara, ali, org, orgB] = await Promise.all([login("mgr", "mgr-pass-123"), login("sara", "sara-pass-123"), login("ali", "ali-pass-123"), login("org1", "org-pass-123"), login("org2", "org-pass-123")]);
  });
  afterAll(() => close());

  it("creates products and organizations on the fly without duplicating near-identical names", async () => {
    const a = await call("/catalog/products", { method: "POST", cookie: sara, body: { name: "مداد  رنگی" } });
    expect(a.status).toBe(201);
    const first = await json(a);
    expect(first.existing).toBe(false);
    const again = await json(await call("/catalog/products", { method: "POST", cookie: ali, body: { name: "مدادرنگی" } }));
    expect(again).toMatchObject({ id: first.id, existing: true });
    expect((await call("/catalog/products", { method: "POST", cookie: org, body: { name: "تخته" } })).status).toBe(201); // شرکت گروه هم محصول می‌سازد
    expect((await call("/catalog/organizations", { method: "POST", cookie: org, body: { name: "شرکت نو" } })).status).toBe(403);
    const o = await json(await call("/catalog/organizations", { method: "POST", cookie: sara, body: { name: "شرکت نو" } }));
    expect(o.existing).toBe(false);
    expect((await json(await call("/catalog/organizations", { method: "POST", cookie: mgr, body: { name: "شرکتنو" } }))).existing).toBe(true);
    const f = await json(await call("/suppliers/filters", { cookie: sara }));
    expect(f.products.some((p: any) => p.id === first.id)).toBe(true);
  });

  it("stores description and links, warns about open duplicates and allows overriding", async () => {
    const prod = (await json(await call("/catalog/products", { method: "POST", cookie: mgr, body: { name: "کاغذ A4" } }))).id;
    const bad = await call("/requests", { method: "POST", cookie: sara, body: { title: "کاغذ", links: [{ url: "javascript:alert(1)" }] } });
    expect(bad.status).toBe(400);
    const r1 = await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "کاغذ دفتر", productId: prod, description: "برند مدنظر: دبل‌ای", links: [{ url: "https://example.com/a4", title: "نمونه" }] } }));
    const d = await json(await call(`/requests/${r1.id}`, { cookie: sara }));
    expect(d).toMatchObject({ description: "برند مدنظر: دبل‌ای", productId: prod, canEdit: true, attachments: [] });
    expect(d.links).toEqual([{ url: "https://example.com/a4", title: "نمونه" }]);
    const dup = await call("/requests", { method: "POST", cookie: sara, body: { title: "کاغذ دوباره", productId: prod } });
    expect(dup.status).toBe(409);
    expect((await json(dup)).duplicate).toMatchObject({ id: r1.id, code: r1.code });
    expect((await call("/requests", { method: "POST", cookie: sara, body: { title: "کاغذ دوباره", productId: prod, allowDuplicate: true } })).status).toBe(201);
  });

  it("limits who can edit details and keeps organizations apart", async () => {
    const mine = await json(await call("/requests", { method: "POST", cookie: org, body: { title: "نیاز آویشه" } }));
    const put = (id: number, cookie: string, body: unknown) => call(`/requests/${id}/details`, { method: "PUT", cookie, body });
    expect((await put(mine.id, org, { description: "توضیح تازه" })).status).toBe(200);
    expect((await put(mine.id, orgB, { description: "هک" })).status).toBe(404); // سازمان دیگر حتی وجودش را نمی‌بیند
    expect((await put(mine.id, ali, { description: "کارشناس غریبه" })).status).toBe(404); // نه مسئول، نه ثبت‌کننده
    expect((await put(mine.id, org, { organizationId: 1 })).status).toBe(403);
    expect((await put(mine.id, mgr, { title: "عنوان مدیر", organizationId: null })).status).toBe(200);
    const after = await json(await call(`/requests/${mine.id}`, { cookie: mgr }));
    expect(after).toMatchObject({ title: "عنوان مدیر", description: "توضیح تازه" });
    const [row] = await db.execute<{ n: number }>(sql`select count(*)::int n from audit_log where action = 'update_details'`);
    expect(row.n).toBeGreaterThanOrEqual(2);
  });

  it("accepts images and PDFs by content, rejects fakes and oversize files, and serves them safely", async () => {
    const r = await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "نیاز با عکس" } }));
    const fake = await upload(r.id, sara, Buffer.from("<script>alert(1)</script>"), "x.png", "image/png");
    expect(fake.status).toBe(400);
    expect((await upload(r.id, sara, Buffer.alloc(5 * 1024 * 1024 + 10, 1), "big.png", "image/png")).status).toBeGreaterThanOrEqual(400);
    const ok = await upload(r.id, sara, PNG, "عکس نمونه.png", "image/png");
    expect(ok.status).toBe(201);
    const att = await json(ok);
    expect(att).toMatchObject({ mime: "image/png" });
    const pdf = await upload(r.id, sara, Buffer.from("%PDF-1.4 test"), "a.pdf", "application/pdf");
    expect(pdf.status).toBe(201);
    const file = await call(`/requests/attachments/${att.id}`, { cookie: mgr });
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/png");
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect(file.headers.get("content-security-policy")).toContain("sandbox");
    expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await call(`/requests/attachments/${att.id}`, { cookie: org })).status).toBe(404); // سازمان نامرتبط
    expect((await upload(r.id, ali, PNG, "z.png", "image/png")).status).toBe(404); // کارشناس نامرتبط
    const d = await json(await call(`/requests/${r.id}`, { cookie: sara }));
    expect(d.attachments.map((a: any) => a.mime)).toEqual(["image/png", "application/pdf"]);
    expect((await call(`/requests/${r.id}/attachments/${att.id}`, { method: "DELETE", cookie: ali, body: {} })).status).toBe(404);
    expect((await call(`/requests/${r.id}/attachments/${att.id}`, { method: "DELETE", cookie: sara, body: {} })).status).toBe(200);
    expect((await json(await call(`/requests/${r.id}`, { cookie: sara }))).attachments).toHaveLength(1);
  });

  it("lets each user set their own profile photo and nobody else's", async () => {
    const put = (who: string, cookie: string, data: Buffer, type = "image/png") => {
      const form = new FormData();
      form.append("file", new File([new Uint8Array(data)], "a.png", { type }));
      return call(`/avatars/${who}`, { method: "PUT", cookie, form });
    };
    expect((await put("me", sara, Buffer.from("not an image"))).status).toBe(400);
    expect((await put("me", sara, PNG)).status).toBe(200);
    const list = await json(await call("/avatars", { cookie: ali }));
    expect(list.map((a: any) => a.name)).toEqual(["سارا"]);
    const id = list[0].id;
    const img = await call(`/avatars/${id}`, { cookie: ali });
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect((await call(`/avatars/${id}`, { cookie: org })).status).toBe(404); // شرکت گروه عکس کارشناسان را نمی‌بیند
    expect((await json(await call("/avatars", { cookie: org }))).length).toBe(0);
    expect((await put(id, ali, PNG)).status).toBe(403); // دیگری نمی‌تواند عوض کند
    expect((await put(id, mgr, PNG)).status).toBe(403); // مدیر تهاتر هم (فقط مدیر سیستم)
    expect((await call("/avatars/me", { method: "DELETE", cookie: sara, body: {} })).status).toBe(200);
    expect((await json(await call("/avatars", { cookie: ali }))).length).toBe(0);
  });

  it("lets a user pick a default avatar, which replaces their photo", async () => {
    const put = (cookie: string, body: unknown) => call("/avatars/me/pick", { method: "PUT", cookie, body });
    expect((await put(sara, { pick: 48 })).status).toBe(400);
    expect((await put(sara, { pick: -1 })).status).toBe(400);
    const form = new FormData();
    form.append("file", new File([new Uint8Array(PNG)], "a.png", { type: "image/png" }));
    expect((await call("/avatars/me", { method: "PUT", cookie: sara, form })).status).toBe(200);
    expect((await put(sara, { pick: 7 })).status).toBe(200);
    let list = await json(await call("/avatars", { cookie: ali }));
    expect(list).toMatchObject([{ name: "سارا", photo: false, pick: 7 }]);
    expect((await json(await call("/avatars", { cookie: org }))).length).toBe(0); // شرکت گروه آواتار کارشناسان را نمی‌بیند
    expect((await put(sara, { pick: null })).status).toBe(200);
    list = await json(await call("/avatars", { cookie: ali }));
    expect(list.length).toBe(0);
  });

  it("archives requests without touching status, hides them everywhere and blocks new work", async () => {
    const mk = async (title: string) => (await json(await call("/requests", { method: "POST", cookie: sara, body: { title } }))).id as number;
    const [a, b, c] = [await mk("آرشیو یک"), await mk("آرشیو دو"), await mk("آرشیو سه")];
    const counts0 = await json(await call("/requests/counts", { cookie: mgr }));
    const patch = (id: number, cookie: string, body: unknown) => call(`/requests/${id}`, { method: "PATCH", cookie, body });
    expect((await patch(a, sara, { archived: true })).status).toBe(403); // فقط مدیر
    expect((await patch(a, mgr, { archived: true })).status).toBe(200);
    const listed = async (qs = "") => (await json(await call(`/requests${qs}`, { cookie: mgr }))).map((r: any) => r.id);
    expect(await listed()).not.toContain(a);
    expect(await listed("?status=active")).not.toContain(a);
    expect(await listed("?status=archived")).toEqual([a]);
    expect((await json(await call("/requests/counts", { cookie: mgr }))).open).toBe(counts0.open - 1);
    const d = await json(await call(`/requests/${a}`, { cookie: mgr }));
    expect(d).toMatchObject({ status: "open" });
    expect(d.archivedAt).toBeTruthy();
    // کار تازه روی نیاز آرشیو‌شده ممنوع است
    const sup = (await json(await call("/suppliers", { method: "POST", cookie: mgr, body: { name: "تأمین آرشیو", domain: "arch-test.example" } }))).id;
    expect((await call(`/requests/${a}/leads`, { method: "POST", cookie: mgr, body: { supplierIds: [sup] } })).status).toBe(409);
    expect((await call(`/requests/${a}/assign`, { method: "POST", cookie: mgr, body: { assigneeId: (await json(await call("/requests/assignees", { cookie: mgr })))[0].id } })).status).toBe(409);
    expect((await call("/discovery/start", { method: "POST", cookie: mgr, body: { requestId: a } })).status).toBe(409);
    // بازگردانی
    expect((await patch(a, mgr, { archived: false })).status).toBe(200);
    expect(await listed()).toContain(a);
    // آرشیو گروهی با شناسهٔ ناموجود و تکراری
    const bulk = await json(await call("/requests/archive-bulk", { method: "POST", cookie: mgr, body: { requestIds: [b, c, c, 999999], archived: true } }));
    expect(bulk).toEqual({ changed: 2, unchanged: 0, skipped: 1 });
    expect(await listed("?status=archived")).toEqual(expect.arrayContaining([b, c]));
    expect((await call("/requests/archive-bulk", { method: "POST", cookie: sara, body: { requestIds: [b], archived: false } })).status).toBe(403);
    expect(await json(await call("/requests/archive-bulk", { method: "POST", cookie: mgr, body: { requestIds: [b, c], archived: false } }))).toMatchObject({ changed: 2 });
    const tl = await json(await call(`/requests/${a}/timeline`, { cookie: mgr }));
    expect(tl.map((t: any) => t.text)).toEqual(expect.arrayContaining(["نیاز آرشیو شد", "نیاز از آرشیو درآمد"]));
  });
});
