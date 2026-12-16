import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { auditLog, organizations, settings } from "./db/schema";
import { readSecret } from "./routes/settings";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("api (integration)", () => {
  const { db, close } = createDb(url!);
  const deps = { db, secretKey: randomBytes(32), secureCookies: false };
  const app = createApp(deps);
  const ADMIN = { username: "admin", password: "admin-pass-123", name: "مدیر" };

  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...init.headers,
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

  const login = async (username: string, password: string) => {
    const res = await call("/auth/login", { method: "POST", body: { username, password } });
    expect(res.status).toBe(200);
    return res.headers.get("set-cookie")!.split(";")[0];
  };

  let admin: string;
  let orgId: number;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, ADMIN);
    admin = await login("admin", ADMIN.password);
    [{ id: orgId }] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.code, "avisheh"));
  });
  afterAll(() => close());

  it("rejects bad credentials and unauthenticated calls", async () => {
    expect((await call("/auth/login", { method: "POST", body: { username: "admin", password: "nope" } })).status).toBe(401);
    expect((await call("/auth/login", { method: "POST", body: { username: "ghost", password: "nope" } })).status).toBe(401);
    expect((await call("/auth/me")).status).toBe(401);
  });

  it("returns the session user, case-insensitive username", async () => {
    const cookie = await login("ADMIN", ADMIN.password);
    const me = (await (await call("/auth/me", { cookie })).json()) as any;
    expect(me).toMatchObject({ username: "admin", role: "admin" });
  });

  it("logout invalidates the session", async () => {
    const cookie = await login("admin", ADMIN.password);
    expect((await call("/auth/logout", { method: "POST", cookie, body: {} })).status).toBe(204);
    expect((await call("/auth/me", { cookie })).status).toBe(401);
  });

  it("enforces RBAC on users and settings", async () => {
    const created = await call("/users", { method: "POST", cookie: admin, body: { username: "hadi", name: "هادی", role: "specialist", password: "hadi-pass-1" } });
    expect(created.status).toBe(201);
    const hadi = await login("hadi", "hadi-pass-1");
    expect((await call("/users", { cookie: hadi })).status).toBe(403);
    expect((await call("/settings", { cookie: hadi })).status).toBe(403);

    await call("/users", { method: "POST", cookie: admin, body: { username: "kousha", name: "کوشا", role: "manager", password: "kousha-pass-1" } });
    const kousha = await login("kousha", "kousha-pass-1");
    expect((await call("/settings", { cookie: kousha })).status).toBe(200);
    expect((await call("/settings/calls.dailyTarget", { method: "PUT", cookie: kousha, body: { value: 30 } })).status).toBe(403);
  });

  it("validates user input", async () => {
    const dup = await call("/users", { method: "POST", cookie: admin, body: { username: "hadi", name: "هادی ۲", role: "specialist", password: "another-pass" } });
    expect(dup.status).toBe(409);
    const noOrg = await call("/users", { method: "POST", cookie: admin, body: { username: "avisheh1", name: "کاربر آویشه", role: "org_member", password: "avisheh-pass" } });
    expect(noOrg.status).toBe(400);
    expect(((await noOrg.json()) as any).fields.organizationId).toBeTruthy();
    const ok = await call("/users", { method: "POST", cookie: admin, body: { username: "avisheh1", name: "کاربر آویشه", role: "org_member", password: "avisheh-pass", organizationId: orgId } });
    expect(ok.status).toBe(201);
    const weak = await call("/users", { method: "POST", cookie: admin, body: { username: "x1", name: "کاربر", role: "finance", password: "short" } });
    expect(weak.status).toBe(400);
  });

  it("deactivating a user kills their sessions; admin cannot lock themselves out", async () => {
    const res = await call("/users", { method: "POST", cookie: admin, body: { username: "temp", name: "موقت", role: "finance", password: "temp-pass-1" } });
    const temp = (await res.json()) as any;
    const tempCookie = await login("temp", "temp-pass-1");
    await call(`/users/${temp.id}`, { method: "PATCH", cookie: admin, body: { isActive: false } });
    expect((await call("/auth/me", { cookie: tempCookie })).status).toBe(401);
    expect((await call("/auth/login", { method: "POST", body: { username: "temp", password: "temp-pass-1" } })).status).toBe(401);

    const me = (await (await call("/auth/me", { cookie: admin })).json()) as any;
    expect((await call(`/users/${me.id}`, { method: "PATCH", cookie: admin, body: { isActive: false } })).status).toBe(400);
    expect((await call(`/users/${me.id}`, { method: "PATCH", cookie: admin, body: { role: "specialist" } })).status).toBe(400);
  });

  it("orders active users first and safely removes inactive accounts from management", async () => {
    const make = async (username: string) => {
      const res = await call("/users", { method: "POST", cookie: admin, body: { username, name: "کاربر آزمایشی", role: "specialist", password: "delete-test-pass" } });
      expect(res.status).toBe(201);
      return (await res.json()) as { id: string };
    };
    const target = await make("delete-target");
    const targetCookie = await login("delete-target", "delete-test-pass");
    const later = await make("delete-later");
    const me = (await (await call("/auth/me", { cookie: admin })).json()) as { id: string };
    const del = (id: string, cookie = admin) => call(`/users/${id}`, { method: "DELETE", cookie, body: {} });
    expect((await del(target.id, targetCookie)).status).toBe(403);
    expect((await del(me.id)).status).toBe(400);
    expect((await del(target.id)).status).toBe(409);
    expect((await call(`/users/${target.id}`, { method: "PATCH", cookie: admin, body: { isActive: false } })).status).toBe(200);
    const list = async () => (await (await call("/users", { cookie: admin })).json()) as { id: string; isActive: boolean }[];
    const ordered = await list();
    expect(ordered.findIndex(u => u.id === later.id)).toBeLessThan(ordered.findIndex(u => u.id === target.id));
    expect(ordered.map(u => Number(u.isActive))).toEqual(ordered.map(u => Number(u.isActive)).sort((a, b) => b - a));
    expect((await del(target.id)).status).toBe(204);
    expect((await list()).some(u => u.id === target.id)).toBe(false);
    expect((await del(target.id)).status).toBe(404);
    expect((await call(`/users/${target.id}`, { method: "PATCH", cookie: admin, body: { isActive: true } })).status).toBe(404);
    expect((await call(`/users/${target.id}/send-password-link`, { method: "POST", cookie: admin, body: {} })).status).toBe(404);
    expect((await call("/auth/me", { cookie: targetCookie })).status).toBe(401);
    expect((await call("/auth/login", { method: "POST", body: { username: "delete-target", password: "delete-test-pass" } })).status).toBe(401);
    const [stored] = await db.execute<{ is_active: boolean; deleted_at: Date | string }>(sql`select is_active, deleted_at from users where id = ${target.id}`);
    expect(stored.is_active).toBe(false);
    expect(stored.deleted_at).toBeTruthy();
    const logs = await db.select().from(auditLog).where(eq(auditLog.entityId, target.id));
    expect(logs.some(l => l.action === "login" && l.actorId === target.id)).toBe(true);
    expect(logs.some(l => l.action === "delete" && l.actorId === me.id)).toBe(true);
    expect(JSON.stringify(logs)).not.toContain("passwordHash");
  });

  it("stores secrets encrypted and never returns or audits them", async () => {
    const plain = "sk-or-v1-supersecret";
    expect((await call("/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: plain } })).status).toBe(200);

    const list = (await (await call("/settings", { cookie: admin })).json()) as any;
    const row = list.find((s: { def: { key: string } }) => s.def.key === "ai.openrouterApiKey");
    expect(row).toMatchObject({ value: null, isSet: true });
    expect(JSON.stringify(list)).not.toContain(plain);

    const [stored] = await db.select().from(settings).where(eq(settings.key, "ai.openrouterApiKey"));
    expect(stored.secretCiphertext).not.toContain(plain);
    expect(await readSecret(deps, "ai.openrouterApiKey")).toBe(plain);

    const logs = await db.select().from(auditLog).where(eq(auditLog.entity, "setting"));
    expect(JSON.stringify(logs)).not.toContain(plain);

    await call("/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: null } });
    expect(await readSecret(deps, "ai.openrouterApiKey")).toBeNull();
  });

  it("validates setting values", async () => {
    expect((await call("/settings/calls.dailyTarget", { method: "PUT", cookie: admin, body: { value: "lots" } })).status).toBe(400);
    expect((await call("/settings/nope", { method: "PUT", cookie: admin, body: { value: 1 } })).status).toBe(404);
    expect((await call("/settings/calls.dailyTarget", { method: "PUT", cookie: admin, body: { value: 25 } })).status).toBe(200);
    const list = (await (await call("/settings", { cookie: admin })).json()) as any;
    expect(list.find((s: { def: { key: string } }) => s.def.key === "calls.dailyTarget").value).toBe(25);
  });

  it("keeps the OpenPageRank key out of responses and limits changes to admins", async () => {
    await call("/users", { method: "POST", cookie: admin, body: { username: "opr-mgr", name: "مدیر کشف", role: "manager", password: "opr-mgr-pass-1" } });
    const mgr = await login("opr-mgr", "opr-mgr-pass-1");
    const plain = "opr-panel-key-sample";
    expect((await call("/settings/seo.openPageRankKey", { method: "PUT", cookie: mgr, body: { value: plain } })).status).toBe(403);
    expect((await call("/settings/seo.openPageRankKey", { method: "PUT", cookie: admin, body: { value: "کلید فارسی" } })).status).toBe(400);
    expect((await call("/settings/seo.openPageRankKey", { method: "PUT", cookie: admin, body: { value: plain } })).status).toBe(200);

    const list = (await (await call("/settings", { cookie: admin })).json()) as { def: { key: string }; value: unknown; isSet: boolean }[];
    const row = list.find((s) => s.def.key === "seo.openPageRankKey");
    expect(row).toMatchObject({ value: null, isSet: true });
    expect(JSON.stringify(list)).not.toContain(plain);
    const [stored] = await db.select().from(settings).where(eq(settings.key, "seo.openPageRankKey"));
    expect(stored.secretCiphertext).not.toContain(plain);
    expect(await readSecret(deps, "seo.openPageRankKey")).toBe(plain);
    const logs = await db.select().from(auditLog).where(eq(auditLog.entityId, "seo.openPageRankKey"));
    expect(JSON.stringify(logs)).not.toContain(plain);

    const seen: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      seen.push(href);
      expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${plain}`);
      expect(href).not.toContain(plain);
      return Response.json({ results: [{ domain: "example.com", found: true, open_page_rank: 5 }] });
    });
    try {
      expect((await call("/integrations/open-pagerank/test", { method: "POST", cookie: mgr, body: {} })).status).toBe(403);
      const ok = await call("/integrations/open-pagerank/test", { method: "POST", cookie: admin, body: {} });
      expect(ok.status).toBe(200);
      const body = await ok.json() as { ok: boolean };
      expect(body.ok).toBe(true);
      expect(JSON.stringify(body)).not.toContain(plain);
      expect(seen.some((u) => u.includes("openpagerank.keywordseverywhere.com"))).toBe(true);

      const managerHub = await call("/integrations/seo-tools", { cookie: mgr });
      expect(managerHub.status).toBe(200);
      expect(await managerHub.text()).not.toContain(plain);
      const hub = await call("/integrations/seo-tools", { cookie: admin });
      expect(hub.status).toBe(200);
      const hubBody = await hub.json() as { tools: { id: string }[] };
      expect(hubBody.tools.some((t) => t.id === "open_pagerank")).toBe(true);
      expect((await call("/integrations/seo-tools/open_pagerank/test", { method: "POST", cookie: mgr, body: {} })).status).toBe(403);

      await call("/settings/seo.openPageRankKey", { method: "PUT", cookie: admin, body: { value: null } });
      seen.length = 0;
      const missing = await (await call("/integrations/open-pagerank/test", { method: "POST", cookie: admin, body: {} })).json() as { ok: boolean; configured: boolean };
      expect(missing).toMatchObject({ ok: false, configured: false });
      expect(seen).toHaveLength(0);
      const after = (await (await call("/settings", { cookie: mgr })).json()) as { def: { key: string }; value: unknown; isSet: boolean }[];
      expect(after.find((s) => s.def.key === "seo.openPageRankKey")).toMatchObject({ value: null, isSet: false });
      expect(JSON.stringify(after)).not.toContain(plain);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects cross-site form posts and non-JSON bodies", async () => {
    const form = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" },
      body: "username=admin&password=x",
    });
    expect(form.status).toBe(403);
    const text = await app.request("/api/users", { method: "POST", headers: { "content-type": "text/plain", cookie: admin }, body: "{}" });
    expect([403, 415]).toContain(text.status);
  });
});
