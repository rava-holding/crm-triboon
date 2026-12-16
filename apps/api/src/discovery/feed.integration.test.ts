/**
 * فید کشف: محدودهٔ سازمانی برای نقش‌های بدون pipeline.work
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { barterRequests, discoveryJobs, organizations, users } from "../db/schema";
import { hashPassword } from "../lib/password";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("discovery feed org scope", () => {
  const { db, close } = createDb(url!);
  const deps = { db, secretKey: randomBytes(32), secureCookies: false };
  const { app } = createServer(deps);
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (r: Response) => (await r.json()) as { runs?: { requestId: number; title: string }[] };
  const login = async (username: string, password: string) =>
    (await call("/auth/login", { method: "POST", body: { username, password } })).headers.get("set-cookie")!.split(";")[0];

  let adminCookie = "";
  let orgACookie = "";

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [orgA] = await db.insert(organizations).values({ code: "FEED-A-ORG", name: "سازمان الف" }).returning({ id: organizations.id });
    const [orgB] = await db.insert(organizations).values({ code: "FEED-B-ORG", name: "سازمان ب" }).returning({ id: organizations.id });
    const [spec] = await db.insert(users).values({
      username: "spec-a",
      name: "کارشناس الف",
      role: "specialist",
      organizationId: orgA!.id,
      passwordHash: await hashPassword("spec-pass-123"),
    }).returning({ id: users.id });
    [adminCookie, orgACookie] = await Promise.all([
      login("admin", "admin-pass-123"),
      login("spec-a", "spec-pass-123"),
    ]);

    const [adminRow] = await db.select({ id: users.id }).from(users).where(eq(users.username, "admin"));
    const [reqA] = await db.insert(barterRequests).values({
      code: "FEED-A", assigneeId: spec.id,
      title: "نیاز سازمان الف",
      status: "open",
      organizationId: orgA!.id,
      createdBy: adminRow!.id,
    }).returning({ id: barterRequests.id });
    const [reqB] = await db.insert(barterRequests).values({
      code: "FEED-B", assigneeId: spec.id,
      title: "نیاز سازمان ب",
      status: "open",
      organizationId: orgB!.id,
      createdBy: adminRow!.id,
    }).returning({ id: barterRequests.id });
    await db.insert(discoveryJobs).values([
      { requestId: reqA!.id, status: "done", query: "q", finishedAt: new Date() },
      { requestId: reqB!.id, status: "done", query: "q", finishedAt: new Date() },
    ]);
  });

  afterAll(async () => { await close(); });

  it("org specialist sees only their organization runs", async () => {
    const body = await json(await call("/discovery/feed", { cookie: orgACookie }));
    const titles = (body.runs ?? []).map((r) => r.title);
    expect(titles).toContain("نیاز سازمان الف");
    expect(titles).not.toContain("نیاز سازمان ب");
  });

  it("admin with pipeline.work sees all organizations", async () => {
    const body = await json(await call("/discovery/feed", { cookie: adminCookie }));
    const titles = (body.runs ?? []).map((r) => r.title);
    expect(titles).toContain("نیاز سازمان الف");
    expect(titles).toContain("نیاز سازمان ب");
  });
});