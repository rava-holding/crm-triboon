import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";
import { passwordResetRoutes } from "./routes/password-reset";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("بازیابی رمز با ایمیل", () => {
  const { db, close } = createDb(url!);
  const sent: { to: string; subject: string; text: string }[] = [];
  const send = vi.fn(async (m: { to: string; subject: string; text: string }) => { sent.push(m); });
  const deps = { db, secretKey: randomBytes(32), secureCookies: false };
  // مسیرهای بازیابی با ارسال‌کنندهٔ جعلی؛ مسیرهای دیگر از createApp
  const reset = new Hono().route("/api/auth", passwordResetRoutes(deps, { send }));
  const app = createApp(deps);
  const post = (r: { request: typeof app.request }, path: string, body: unknown) =>
    r.request(`/api${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const tokenFrom = (text: string) => new URL(text.match(/https?:\/\/\S+/)![0]).searchParams.get("token")!;

  beforeAll(async () => {
    process.env.SMTP_HOST = "smtp.test"; process.env.SMTP_USER = "a@test.com"; process.env.SMTP_PASS = "x";
    process.env.APP_BASE_URL = "https://crm.example.test/";
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.insert(users).values([
      { username: "sara", email: "sara@example.com", name: "سارا", role: "specialist", passwordHash: await hashPassword("old-pass-123") },
      { username: "off", email: "off@example.com", name: "غیرفعال", role: "specialist", isActive: false, passwordHash: await hashPassword("old-pass-123") },
    ]);
  });
  afterAll(() => close());

  const loginStatus = async (username: string, password: string) =>
    (await post(app, "/auth/login", { username, password })).status;

  it("پاسخ فراموشی برای ایمیل موجود و ناموجود یکسان است", async () => {
    const a = await post(reset, "/auth/forgot", { email: "nobody@example.com" });
    const b = await post(reset, "/auth/forgot", { email: "Sara@Example.com" });
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual(await b.json());
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("sara@example.com");
    expect(sent[0].text).toContain("https://crm.example.test/reset-password?token=");
  });

  it("کاربر غیرفعال ایمیلی نمی‌گیرد", async () => {
    sent.length = 0;
    await post(reset, "/auth/forgot", { email: "off@example.com" });
    expect(sent).toHaveLength(0);
  });

  it("با لینک رمز عوض می‌شود، لینک یک‌بار مصرف است و رمز قبلی کار نمی‌کند", async () => {
    sent.length = 0;
    // محدودیت ۳ درخواست در ساعت برای هر ایمیل؛ این درخواست دومین درخواست است و هنوز مجاز
    await post(reset, "/auth/forgot", { email: "sara@example.com" });
    const token = tokenFrom(sent.at(-1)!.text);

    expect((await post(reset, "/auth/reset", { token, password: "short" })).status).toBe(400);
    const ok = await post(reset, "/auth/reset", { token, password: "brand-new-pass-1" });
    expect(ok.status).toBe(200);
    expect(await loginStatus("sara", "old-pass-123")).toBe(401);
    expect(await loginStatus("sara", "brand-new-pass-1")).toBe(200);

    const again = await post(reset, "/auth/reset", { token, password: "another-pass-123" });
    expect(again.status).toBe(400);
  });

  it("توکن نامعتبر یا منقضی رد می‌شود", async () => {
    expect((await post(reset, "/auth/reset", { token: "x".repeat(43), password: "brand-new-pass-2" })).status).toBe(400);
    await db.execute(sql`update password_resets set expires_at = now() - interval '1 minute'`);
    sent.length = 0;
    await post(reset, "/auth/forgot", { email: "sara@example.com" });
    const fresh = tokenFrom(sent.at(-1)!.text);
    await db.execute(sql`update password_resets set expires_at = now() - interval '1 minute'`);
    expect((await post(reset, "/auth/reset", { token: fresh, password: "brand-new-pass-3" })).status).toBe(400);
  });

  it("ایمیل کاربران یکتاست", async () => {
    const login = await post(app, "/auth/login", { username: "admin", password: "admin-pass-123" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const res = await app.request("/api/users", {
      method: "POST", headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ username: "dup", name: "تکراری", role: "specialist", password: "dup-pass-1234", email: "sara@example.com" }),
    });
    expect(res.status).toBe(409);
  });
});
