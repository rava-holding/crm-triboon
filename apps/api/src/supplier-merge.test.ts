import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { suppliers } from "./db/schema";
import { eq } from "drizzle-orm";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("supplier merge (integration)", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;
  let admin: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
  });
  afterAll(async () => { await close(); });

  it("moves contacts (deduped by phone), leads, calls, products, flags and brand name into the target, then removes the source", async () => {
    const prod = await json(await call("/catalog/products", { method: "POST", cookie: admin, body: { name: "آجیل خشکبار" } }));
    const target = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "asletabriz.com", domain: "asletabriz.com", phone: "09399212266", contactName: "آقای الف" } }));
    const source = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "اصل تبریز", yektanetBarter: true, phone: "09399212266", productIds: [prod.id], notes: "از فایل یکتانت" } }));
    const r1 = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "آجیل برای همکاران" } }));
    const r2 = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "شکلات برای نوروز" } }));
    await call(`/requests/${r1.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [target.id] } });
    await call(`/requests/${r2.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [source.id] } });

    const res = await call(`/suppliers/${source.id}/merge`, { method: "POST", cookie: admin, body: { intoId: target.id } });
    expect(res.status).toBe(200);
    const merged = await json(await call(`/suppliers/${target.id}`, { cookie: admin }));
    expect(merged).toMatchObject({ name: "اصل تبریز", domain: "asletabriz.com", yektanetBarter: true, notes: "از فایل یکتانت" });
    expect(merged.barterWith).toContain("yektanet");
    expect(merged.products).toEqual(["آجیل خشکبار"]);
    expect(merged.contacts).toHaveLength(1); // شمارهٔ یکسان یک مخاطب شد
    expect(merged.leads.map((l: any) => l.requestId).sort()).toEqual([r1.id, r2.id].sort());
    expect((await call(`/suppliers/${source.id}`, { cookie: admin })).status).toBe(404);
    expect(await db.select().from(suppliers).where(eq(suppliers.id, source.id))).toHaveLength(0);
  });

  it("refuses when both records already have a lead on the same request, and changes nothing", async () => {
    const a = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "الف یک", domain: "alef-1.ir" } }));
    const b = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "الف دو", domain: "alef-2.ir" } }));
    const r = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "نیاز مشترک" } }));
    await call(`/requests/${r.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [a.id, b.id] } });
    const res = await call(`/suppliers/${b.id}/merge`, { method: "POST", cookie: admin, body: { intoId: a.id } });
    expect(res.status).toBe(409);
    expect((await call(`/suppliers/${b.id}`, { cookie: admin })).status).toBe(200);
    expect((await call(`/suppliers/${a.id}/merge`, { method: "POST", cookie: admin, body: { intoId: a.id } })).status).toBe(400);
  });

  it("deletes a supplier with no history (with its contacts and product tags) but refuses one that has leads", async () => {
    const prod = await json(await call("/catalog/products", { method: "POST", cookie: admin, body: { name: "محصول حذف" } }));
    const clean = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "بدون سابقه", domain: "clean-one.ir", phone: "09121110000", productIds: [prod.id] } }));
    const busy = await json(await call("/suppliers", { method: "POST", cookie: admin, body: { name: "پرسابقه", domain: "busy-one.ir" } }));
    const r = await json(await call("/requests", { method: "POST", cookie: admin, body: { title: "نیاز حذف" } }));
    await call(`/requests/${r.id}/leads`, { method: "POST", cookie: admin, body: { supplierIds: [busy.id] } });
    const refused = await call(`/suppliers/${busy.id}`, { method: "DELETE", cookie: admin, body: {} });
    expect(refused.status).toBe(409);
    expect((await json(refused)).error).toContain("سرنخ");
    expect((await call(`/suppliers/${busy.id}`, { cookie: admin })).status).toBe(200);
    expect((await call(`/suppliers/${clean.id}`, { method: "DELETE", cookie: admin, body: {} })).status).toBe(200);
    expect((await call(`/suppliers/${clean.id}`, { cookie: admin })).status).toBe(404);
    expect((await call(`/suppliers/${clean.id}`, { method: "DELETE", cookie: admin, body: {} })).status).toBe(404);
  });
});
