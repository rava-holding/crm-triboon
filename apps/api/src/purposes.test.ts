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

describe.skipIf(!url)("request purposes (integration)", () => {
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
  let admin: string;
  let sara: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.insert(users).values({ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") });
    [admin, sara] = await Promise.all([login("admin", "admin-pass-123"), login("sara", "sara-pass-123")]);
  });
  afterAll(async () => { await close(); });

  it("ships the defaults (the fallback «unknown» stays hidden); only admin adds (deduped) and edits; inactive purposes are rejected", async () => {
    const list = await json(await call("/catalog/purposes", { cookie: sara }));
    expect(list.map((p: any) => p.label)).toEqual(["تریبون (روزمره)", "تریبون (مدیا)", "تریبون (هدیه)", "طلاجات", "کوشا کالا", "گپ جی پی تی", "مدیا فکتوری", "آراکو"]);

    expect((await call("/catalog/purposes", { method: "POST", cookie: sara, body: { label: "تبلیغات برند" } })).status).toBe(403);
    const add = await call("/catalog/purposes", { method: "POST", cookie: admin, body: { label: "تبلیغات برند" } });
    expect(add.status).toBe(201);
    const created = await json(add);
    const again = await json(await call("/catalog/purposes", { method: "POST", cookie: admin, body: { label: "تبلیغات  برند" } }));
    expect(again).toMatchObject({ key: created.key, existing: true });

    const r = await call("/requests", { method: "POST", cookie: sara, body: { title: "بنر تبلیغاتی", purpose: created.key } });
    expect(r.status).toBe(201);
    expect((await json(r)).purpose).toBe(created.key);

    expect((await call(`/catalog/purposes/${created.key}`, { method: "PATCH", cookie: sara, body: { active: false } })).status).toBe(403);
    expect((await call(`/catalog/purposes/${created.key}`, { method: "PATCH", cookie: admin, body: { label: "تبلیغات", active: false } })).status).toBe(200);
    expect((await json(await call("/catalog/purposes", { cookie: sara }))).some((p: any) => p.key === created.key)).toBe(false);
    const all = await json(await call("/catalog/purposes?all=1", { cookie: admin }));
    expect(all.find((p: any) => p.key === created.key)).toMatchObject({ active: false, used: 1, label: "تبلیغات" });

    expect((await call("/requests", { method: "POST", cookie: sara, body: { title: "دیگر", purpose: created.key } })).status).toBe(400);
    expect((await call("/catalog/purposes/unknown", { method: "PATCH", cookie: admin, body: { active: false } })).status).toBe(400);
  });

  it("requests default to medium priority and carry kind and due date", async () => {
    const plain = await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "نیاز ساده" } }));
    expect(plain).toMatchObject({ priority: "medium", kind: null, dueDate: null });

    const full = await call("/requests", { method: "POST", cookie: sara, body: { title: "نیاز کامل", priority: "urgent", kind: "both", dueDate: "2026-12-01" } });
    expect(full.status).toBe(201);
    expect(await json(full)).toMatchObject({ priority: "urgent", kind: "both", dueDate: "2026-12-01" });

    expect((await call("/requests", { method: "POST", cookie: sara, body: { title: "بد", priority: "asap" } })).status).toBe(400);
    expect((await call("/requests", { method: "POST", cookie: sara, body: { title: "بد", dueDate: "فردا" } })).status).toBe(400);

    const put = await call(`/requests/${plain.id}/details`, { method: "PUT", cookie: sara, body: { priority: "low", kind: "service", dueDate: "2027-01-05" } });
    expect(put.status).toBe(200);
    const detail = await json(await call(`/requests/${plain.id}`, { cookie: sara }));
    expect(detail).toMatchObject({ priority: "low", kind: "service", dueDate: "2027-01-05" });
    await call(`/requests/${plain.id}/details`, { method: "PUT", cookie: sara, body: { kind: null, dueDate: null } });
    expect(await json(await call(`/requests/${plain.id}`, { cookie: sara }))).toMatchObject({ kind: null, dueDate: null });
  });
});
