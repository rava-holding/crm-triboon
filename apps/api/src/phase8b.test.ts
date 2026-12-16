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

describe.skipIf(!url)("MCP tools for counterparty accounts", () => {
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

  let admin: string, mgr: string, sara: string, master: string;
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
    [{ id: master }] = await db.execute<{ id: string }>(sql`insert into suppliers (name, name_key, domain, source) values ('مسترکالا', 'mastercala', 'mastercala.ir', 'manual') returning id`);
    await req("/api/settings/mcp.enabled", { method: "PUT", cookie: admin, body: { value: true } });
  });
  afterAll(() => close());

  it("walks the verbal-credit story through MCP with confirmation for every money step", async () => {
    const boss = await connect(await makeToken(mgr, "write"));
    const spec = await connect(await makeToken(sara, "write"));
    const names = (await spec.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["get_dashboard", "list_deals"]));
    for (const name of ["list_accounts", "get_account", "create_facility", "record_account_usage", "get_performance_report", "list_commission_entries", "list_settlements"]) {
      expect(names).not.toContain(name);
    }
    expect(names).not.toContain("void_account_entry"); // فقط مدیر
    expect(names).not.toContain("create_account_link");

    const args = { supplierId: master, direction: "received", title: "اعتبار لفظی مسترکالا", amount: 500_000_000, basis: "verbal", evidence: "تلفنی" };
    const ask = await callTool(boss, "create_facility", args);
    expect(ask.data.status).toBe("confirmation_required");
    expect(ask.data.summary).toContain("مسترکالا");
    expect(ask.data.summary).toContain("۵۰۰٬۰۰۰٬۰۰۰");
    expect((await callTool(boss, "get_account", { supplierId: master })).data.facilities).toHaveLength(0); // هنوز اجرا نشده
    const made = await callTool(boss, "create_facility", { ...args, confirm_token: ask.data.confirm_token });
    expect(made.isError).toBe(false);

    const use = { supplierId: master, facilityId: made.data.id, amount: 300_000_000, description: "۱۰ لپ‌تاپ" };
    const askUse = await callTool(boss, "record_account_usage", use);
    expect(askUse.data.status).toBe("confirmation_required");
    expect((await callTool(boss, "record_account_usage", { ...use, confirm_token: askUse.data.confirm_token })).isError).toBe(false);
    const acc = await callTool(boss, "get_account", { supplierId: master });
    expect(acc.data.facilities[0]).toMatchObject({ used: 300_000_000, remaining: 200_000_000 });
    expect(acc.data.summary.net).toBe(300_000_000);

    const overuse = { ...use, amount: 250_000_000 };
    const askOver = await callTool(boss, "record_account_usage", overuse);
    const over = await callTool(boss, "record_account_usage", { ...overuse, confirm_token: askOver.data.confirm_token });
    expect(over.isError).toBe(true); // از مانده بیشتر است

    const askLink = await callTool(boss, "create_account_link", { supplierId: master, label: "آقای احمدی" });
    expect(askLink.data.status).toBe("confirmation_required");
    const link = await callTool(boss, "create_account_link", { supplierId: master, label: "آقای احمدی", confirm_token: askLink.data.confirm_token });
    expect(link.data.token.length).toBeGreaterThan(20);
    const portal = await req(`/api/portal/${link.data.token}`);
    expect(portal.status).toBe(200);
    expect((await callTool(boss, "list_accounts")).data.rows[0].supplier.name).toBe("مسترکالا");
    const [a] = await db.execute<{ via: string; tool: string }>(sql`select via, tool from audit_log where entity = 'facility' and action = 'create' limit 1`);
    expect(a).toMatchObject({ via: "mcp", tool: "create_facility" });
  });
});
