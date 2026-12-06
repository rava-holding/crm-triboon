import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { categories, organizations, users } from "../db/schema";
import { hashPassword } from "../lib/password";
import { findOrCreateCategory } from "./category-resolve";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("category resolve (integration)", () => {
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

  let org: string;
  let topId: number;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [orgCo] = await db.insert(organizations).values({ code: "TST-ORG", name: "شرکت تست" }).returning();
    await db.insert(users).values({ username: "org", name: "شرکت", role: "org_member", organizationId: orgCo.id, passwordHash: await hashPassword("org-pass-123") });
    org = await login("org", "org-pass-123");
    const [top] = await db.insert(categories).values({ name: "الکترونیک" }).returning();
    topId = top.id;
    await db.insert(categories).values({ name: "تجهیزات صدا", parentId: top.id });
  });
  afterAll(async () => { await close(); });

  it("reuses existing category by synonym name instead of inserting duplicate", async () => {
    const a = await findOrCreateCategory(db, { name: "لوازم صوتی", parentId: topId });
    const existing = await db.select().from(categories).where(eq(categories.name, "تجهیزات صدا"));
    expect(a.existing).toBe(true);
    expect(a.id).toBe(existing[0]!.id);
  });

  it("survives duplicate insert in one transaction (savepoint, no abort)", async () => {
    await db.transaction(async (tx) => {
      const first = await findOrCreateCategory(tx, { name: "دسته savepoint", parentId: topId });
      const second = await findOrCreateCategory(tx, { name: "دسته savepoint", parentId: topId });
      expect(first.id).toBe(second.id);
      const rows = await tx.select().from(categories).where(sql`name ilike '%savepoint%'`);
      expect(rows.length).toBe(1);
    });
  });

  it("org_member can create request with newCategory without catalog.manage", async () => {
    const created = await json(await call("/requests", { method: "POST", cookie: org, body: { title: "نیاز عضو سازمان", newCategory: { name: "زیردستهٔ عضو", parentId: topId } } }));
    expect(created.categoryId).toBeTruthy();
    expect((await json(await call("/catalog/categories", { cookie: org }))).some((c: { id: number }) => c.id === created.categoryId)).toBe(true);
  });

  it("rejects invalid parent for newCategory", async () => {
    const [sub] = await db.select().from(categories).where(eq(categories.name, "تجهیزات صدا"));
    const res = await call("/requests", { method: "POST", cookie: org, body: { title: "نیاز بد", newCategory: { name: "دسته بد", parentId: sub.id } } });
    expect(res.status).toBe(400);
  });

  it("does not persist category when request validation fails early", async () => {
    const before = (await db.select().from(categories)).length;
    const res = await call("/requests", { method: "POST", cookie: org, body: { title: "x", newCategory: { name: "دسته حذفی", parentId: topId } } });
    expect(res.status).toBe(400);
    expect((await db.select().from(categories)).length).toBe(before);
  });

  it("rolls back new category when transaction fails after create", async () => {
    const before = (await db.select().from(categories)).length;
    await expect(db.transaction(async (tx) => {
      await findOrCreateCategory(tx, { name: "دسته rollback", parentId: topId });
      throw new Error("fail request");
    })).rejects.toThrow("fail request");
    expect((await db.select().from(categories)).length).toBe(before);
  });
});