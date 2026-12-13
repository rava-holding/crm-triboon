import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("discovery plan smart mode", () => {
  const { db, close } = createDb(url!);
  const { app } = createServer({ db, secretKey: randomBytes(32), secureCookies: false });
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  let admin: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await req("/api/settings/discovery.webSearchKey", { method: "PUT", cookie: admin, body: { value: "sk-test" } });
    await req("/api/settings/discovery.webSearchProvider", { method: "PUT", cookie: admin, body: { value: "serper" } });
  });
  afterAll(async () => { await close(); });

  it("accepts analysisMode smart in plan overrides (no 400 invalid input)", async () => {
    const { id: requestId } = await (await req("/api/requests", { method: "POST", cookie: admin, body: { title: "جعبه پیتزا" } })).json() as { id: number };
    const res = await req(`/api/discovery/${requestId}/plan`, {
      method: "POST",
      cookie: admin,
      body: { overrides: { maxResults: 10, discoveryRun: { analysisMode: "smart" } } },
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { analysisMode: string; estimate: { usdTypical: number } | null };
    expect(body.analysisMode).toBe("smart");
    expect(body.estimate).toBeTruthy();
  });
});