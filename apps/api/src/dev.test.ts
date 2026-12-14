import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeEach, beforeAll, vi, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("dev panel (integration)", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const ADMIN = { username: "admin", password: "admin-pass-123", name: "مدیر" };

  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0];
  const login = async (username: string, password: string) =>
    cookieOf(await call("/auth/login", { method: "POST", body: { username, password } }));

  let admin: string;
  let specialistId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, ADMIN);
    admin = await login("admin", ADMIN.password);
    const res = await call("/users", { method: "POST", cookie: admin, body: { username: "sara", name: "سارا", role: "specialist", password: "sara-pass-123" } });
    specialistId = ((await res.json()) as any).id;
  });
  afterAll(() => close());
  beforeEach(() => { vi.stubEnv("DEV_PANEL_ENABLED", undefined); vi.stubEnv("DEV_PANEL_ALLOWED_USERNAMES", undefined); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("is off unless explicitly enabled and allow-listed", async () => {
    expect(((await (await call("/dev/status", { cookie: admin })).json()) as any).enabled).toBe(false);
    expect((await call("/dev/users", { cookie: admin })).status).toBe(403);
    process.env.DEV_PANEL_ENABLED = "1"; // بدون فهرست مجاز هنوز خاموش است
    expect((await call(`/dev/impersonate/${specialistId}`, { method: "POST", cookie: admin, body: {} })).status).toBe(403);
    process.env.DEV_PANEL_ALLOWED_USERNAMES = "someone-else";
    expect(((await (await call("/dev/status", { cookie: admin })).json()) as any).enabled).toBe(false);
  });

  it("impersonates a user and returns to the admin", async () => {
    process.env.DEV_PANEL_ENABLED = "1";
    process.env.DEV_PANEL_ALLOWED_USERNAMES = "admin";
    expect(((await (await call("/dev/status", { cookie: admin })).json()) as any).enabled).toBe(true);

    const start = await call(`/dev/impersonate/${specialistId}`, { method: "POST", cookie: admin, body: {} });
    expect(start.status).toBe(200);
    const sara = cookieOf(start);
    const me = (await (await call("/auth/me", { cookie: sara })).json()) as any;
    expect(me).toMatchObject({ username: "sara", role: "specialist", impersonator: { name: "مدیر" } });
    // نشست قبلی مدیر بسته شده
    expect((await call("/auth/me", { cookie: admin })).status).toBe(401);
    // کاربر جعل‌شده دسترسی مدیریتی ندارد، اما پنل برای مدیر واقعی همچنان فعال است
    expect((await call("/users", { cookie: sara })).status).toBe(403);
    expect(((await (await call("/dev/status", { cookie: sara })).json()) as any)).toMatchObject({ enabled: true, impersonating: true });

    // توکنی که از نشست جعل هویت ساخته شود از سقف ۸ ساعتی فرار می‌کند
    expect((await call("/tokens", { method: "POST", cookie: sara, body: { name: "tok-test", scope: "write" } })).status).toBe(403);

    const stop = await call("/dev/impersonate/stop", { method: "POST", cookie: sara, body: {} });
    expect(stop.status).toBe(200);
    const back = cookieOf(stop);
    expect(((await (await call("/auth/me", { cookie: back })).json()) as any)).toMatchObject({ username: "admin" });
    expect((await call("/auth/me", { cookie: sara })).status).toBe(401);
    admin = back;
  });

  it("a non-allow-listed user cannot use the panel, even when enabled", async () => {
    process.env.DEV_PANEL_ENABLED = "1";
    process.env.DEV_PANEL_ALLOWED_USERNAMES = "admin";
    const sara = await login("sara", "sara-pass-123");
    expect(((await (await call("/dev/status", { cookie: sara })).json()) as any).enabled).toBe(false);
    expect((await call(`/dev/impersonate/${specialistId}`, { method: "POST", cookie: sara, body: {} })).status).toBe(403);
    expect((await call("/dev/impersonate/not-a-uuid", { method: "POST", cookie: admin, body: {} })).status).toBe(404);
  });
});
