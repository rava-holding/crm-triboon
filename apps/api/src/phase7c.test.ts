import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createServer } from "./server";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("MCP tools for request details and scoring profiles", () => {
  const { db, close } = createDb(url!);
  const { app } = createServer({ db, secretKey: randomBytes(32), secureCookies: false });
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string; bearer?: string } = {}) =>
    app.request(path, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}), ...(init.bearer ? { authorization: `Bearer ${init.bearer}` } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (r: Response) => (await r.json()) as any;
  const login = async (u: string, p: string) => (await req("/api/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];

  let admin: string, mgr: string, sara: string, requestId: number;
  const makeToken = async (cookie: string, scope: "read" | "write", name = "توکن آزمایشی") => {
    const r = await req("/api/tokens", { method: "POST", cookie, body: { name, scope } });
    if (r.status !== 201) throw new Error(`token create ${r.status}: ${await r.text()}`);
    return (await json(r)).token as string;
  };
  const connect = async (token: string) => {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
      fetch: async (input, init) => app.request(String(input), init as RequestInit), requestInit: { headers: { authorization: `Bearer ${token}` } },
    }));
    return client;
  };
  const callTool = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const t = (r.content as { text: string }[])[0].text;
    let data: any = t; try { data = JSON.parse(t); } catch { /* متن ساده */ }
    return { isError: !!r.isError, data };
  };

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [a] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    await db.insert(users).values([
      { username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: a.id, passwordHash: await hashPassword("org-pass-123") },
    ]);
    [admin, mgr, sara] = await Promise.all([login("admin", "admin-pass-123"), login("mgr", "mgr-pass-123"), login("sara", "sara-pass-123")]);
    requestId = (await json(await req("/api/requests", { method: "POST", cookie: sara, body: { title: "قهوه" } }))).id;
    await req("/api/settings/mcp.enabled", { method: "PUT", cookie: admin, body: { value: true } });
  });
  afterAll(() => close());

  it("creates products and requests with description and links, and edits details", async () => {
    const boss = await connect(await makeToken(mgr, "write"));
    const p1 = await callTool(boss, "create_product", { name: "کاغذ  رنگی" });
    expect(p1.data).toMatchObject({ existing: false });
    expect((await callTool(boss, "create_product", { name: "کاغذرنگی" })).data).toMatchObject({ id: p1.data.id, existing: true });
    const r = await callTool(boss, "create_request", { title: "کاغذ دفتر", productId: p1.data.id, description: "۱۰ بسته A4", links: [{ url: "https://example.com/a4", title: "نمونه" }] });
    expect(r.isError).toBe(false);
    const upd = await callTool(boss, "update_request_details", { requestId: r.data.id, description: "۲۰ بسته", quantity: "۲۰ بسته" });
    expect(upd.isError).toBe(false);
    const got = await callTool(boss, "get_request", { requestId: r.data.id });
    expect(got.data).toMatchObject({ description: "۲۰ بسته", quantity: "۲۰ بسته", canEdit: true });
    expect(got.data.links).toEqual([{ url: "https://example.com/a4", title: "نمونه" }]);
    const bad = await callTool(boss, "create_request", { title: "بد", links: [{ url: "javascript:alert(1)" }] });
    expect(bad.isError).toBe(true);
  });

  it("exposes scoring tools by role, saves profiles, and guards default and archive behind confirmation", async () => {
    const boss = await connect(await makeToken(mgr, "write"));
    const spec = await connect(await makeToken(sara, "write"));
    const names = (await spec.listTools()).tools.map((t) => t.name);
    expect(names).toContain("list_scoring_profiles");
    expect(names).toContain("test_scoring");
    expect(names).not.toContain("save_scoring_profile"); // فقط مدیر
    const list = await callTool(spec, "list_scoring_profiles");
    expect(list.data).toHaveLength(1);

    const saved = await callTool(boss, "save_scoring_profile", { name: "ایجنت", templateKey: "history" });
    expect(saved.isError).toBe(false);
    const upd = await callTool(boss, "save_scoring_profile", { profileId: saved.data.id, config: { criteria: [{ kind: "keyword", id: "w", label: "عمده", weight: 70, params: { keywords: ["عمده"] } }], minScore: 20 } });
    expect(upd.data).toMatchObject({ version: 2 });
    expect(upd.data.config.minScore).toBe(20);

    const ask = await callTool(boss, "set_default_scoring_profile", { profileId: saved.data.id });
    expect(ask.data.status).toBe("confirmation_required");
    expect(ask.data.summary).toContain("ایجنت");
    expect((await json(await req("/api/scoring/profiles", { cookie: mgr }))).filter((p: any) => p.isDefault)[0].name).toBe("استاندارد"); // هنوز عوض نشده
    expect((await callTool(boss, "set_default_scoring_profile", { profileId: saved.data.id, confirm_token: ask.data.confirm_token })).isError).toBe(false);
    expect((await json(await req("/api/scoring/profiles", { cookie: mgr }))).filter((p: any) => p.isDefault)[0].name).toBe("ایجنت");

    const preview = await callTool(spec, "test_scoring", { requestId, config: upd.data.config });
    expect(preview.isError).toBe(false);
    const [a] = await db.execute<{ via: string; tool: string }>(sql`select via, tool from audit_log where entity = 'scoring_profile' and action = 'update' limit 1`);
    expect(a).toMatchObject({ via: "mcp", tool: "save_scoring_profile" });
  });
});
