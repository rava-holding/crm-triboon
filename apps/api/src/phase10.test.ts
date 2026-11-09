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

describe.skipIf(!url)("MCP: discovery modes, leads in bulk, user management", () => {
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
  const makeToken = async (cookie: string, scope: "read" | "write") => (await json(await req("/api/tokens", { method: "POST", cookie, body: { name: "tok-test", scope } }))).token as string;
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
  /** ابزار پرریسک: اول confirmation_required، بعد با توکن اجرا می‌شود */
  const confirmed = async (client: Client, name: string, args: Record<string, unknown>) => {
    const first = await callTool(client, name, args);
    expect(first.data.status).toBe("confirmation_required");
    return callTool(client, name, { ...args, confirm_token: first.data.confirm_token });
  };

  let admin: string, sara: string, adminTok: string, saraId: string, adminId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.insert(users).values([{ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") }]);
    admin = await login("admin", "admin-pass-123"); sara = await login("sara", "sara-pass-123");
    await req("/api/settings/mcp.enabled", { method: "PUT", cookie: admin, body: { value: true } });
    adminTok = await makeToken(admin, "write");
    saraId = (await db.execute<{ id: string }>(sql`select id from users where username = 'sara'`))[0].id;
    adminId = (await db.execute<{ id: string }>(sql`select id from users where username = 'admin'`))[0].id;
  });
  afterAll(async () => { await close(); });

  it("every role sees only its own tools, and new tools are registered", async () => {
    const a = await connect(adminTok);
    const names = (await a.listTools()).tools.map((t) => t.name);
    for (const n of ["list_users", "create_user", "update_user", "move_leads", "search_leads", "compare_ai_models", "cancel_discovery_task", "add_supplier_contact"]) expect(names).toContain(n);
    const s = await connect(await makeToken(sara, "write"));
    const sn = (await s.listTools()).tools.map((t) => t.name);
    expect(sn).toContain("search_leads");
    for (const n of ["list_users", "create_user", "compare_ai_models", "test_mail"]) expect(sn).not.toContain(n);
    const ro = (await (await connect(await makeToken(admin, "read"))).listTools()).tools.map((t) => t.name);
    expect(ro).not.toContain("create_user");
    expect(ro).toContain("list_users");
  });

  it("discovery mode is chosen per run, and an agent task can be cancelled", async () => {
    const a = await connect(adminTok);
    const reqId = (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "میکروفون" } }))).id as number;
    // تنظیم سراسری builtin است؛ همین اجرا را ایجنتی می‌کنیم
    const started = await callTool(a, "start_discovery", { requestId: reqId, mode: "agent" });
    expect(started.data).toMatchObject({ mode: "agent" });
    const tasks = await callTool(a, "list_discovery_tasks");
    expect(tasks.data).toHaveLength(1);
    expect((await callTool(a, "cancel_discovery_task", { taskId: tasks.data[0].taskId })).isError).toBe(false);
    expect((await callTool(a, "list_discovery_tasks")).data).toHaveLength(0);
    expect((await callTool(a, "cancel_discovery_task", { taskId: tasks.data[0].taskId })).isError).toBe(true);
    const jobs = await callTool(a, "list_discovery_jobs", { requestId: reqId });
    expect(jobs.data[0]).toMatchObject({ kind: "agent", status: "cancelled" });
  });

  it("bulk lead moves need confirmation and search_leads filters", async () => {
    const a = await connect(adminTok);
    const reqId = (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "نیاز دوم" } }))).id as number;
    const ids = (await db.execute<{ id: string }>(sql`insert into suppliers (name, name_key, domain, source) values ('الف','alef','alef.ir','manual'),('ب','be','be.ir','manual') returning id`)).map((r) => r.id);
    await callTool(a, "add_leads", { requestId: reqId, supplierIds: ids });
    const found = await callTool(a, "search_leads", { requestId: reqId, stage: "queued" }); // سرنخ تازه در «در صف تماس» است
    expect(found.data.total).toBe(2);
    expect((await callTool(a, "search_leads", { q: "alef" })).data.total).toBe(1);
    const leadIds = found.data.items.map((l: any) => l.id);
    const noToken = await callTool(a, "move_leads", { leadIds, stage: "contacted" });
    expect(noToken.data.status).toBe("confirmation_required");
    expect((await callTool(a, "search_leads", { requestId: reqId, stage: "contacted" })).data.total).toBe(0);
    const done = await confirmed(a, "move_leads", { leadIds, stage: "contacted" });
    expect(done.data).toMatchObject({ moved: 2, total: 2 });
    expect((await callTool(a, "search_leads", { requestId: reqId, stage: "contacted" })).data.total).toBe(2);
    expect((await callTool(a, "search_leads", { requestId: reqId, stage: "new" })).data.total).toBe(0); // مرحلهٔ قدیمی = در صف تماس (خالی شد)
    const won = await confirmed(a, "move_leads", { leadIds, stage: "lost" });
    expect(won.data.failed).toHaveLength(2); // بدون دلیل شکست رد می‌شود
  });

  it("users: token can invite and edit, but never set passwords or touch admins", async () => {
    const a = await connect(adminTok);
    const list = await callTool(a, "list_users");
    expect(list.data.map((u: any) => u.username)).toContain("sara");
    expect(JSON.stringify(list.data)).not.toMatch(/passwordHash|\$argon|\$2/);

    // بدون ایمیل یا با نقش admin از MCP ساخته نمی‌شود
    expect((await confirmed(a, "create_user", { username: "newbie", name: "تازه", email: "newbie@example.com", role: "specialist" })).isError).toBe(false);
    const rows = await db.execute<{ role: string; is_active: boolean }>(sql`select role, is_active from users where username = 'newbie'`);
    expect(rows[0]).toMatchObject({ role: "specialist", is_active: true });
    const tryAdmin = await a.callTool({ name: "create_user", arguments: { username: "evil", name: "بد", email: "e@example.com", role: "admin" } });
    expect(tryAdmin.isError).toBe(true); // اسکیمای ابزار نقش admin را نمی‌پذیرد

    // مستقیم روی API با توکن هم همین محدودیت‌ها برقرار است
    const withPass = await req("/api/users", { method: "POST", bearer: adminTok, body: { username: "x1234", name: "ایکس", role: "specialist", email: "x@example.com", password: "long-password-1" } });
    expect(withPass.status).toBe(403);
    expect((await req("/api/users", { method: "POST", bearer: adminTok, body: { username: "x1234", name: "ایکس", role: "admin", email: "x@example.com" } })).status).toBe(403);
    expect((await req("/api/users", { method: "POST", bearer: adminTok, body: { username: "x1234", name: "ایکس", role: "specialist" } })).status).toBe(400);
    expect((await req(`/api/users/${saraId}`, { method: "PATCH", bearer: adminTok, body: { password: "long-password-1" } })).status).toBe(403);
    expect((await req(`/api/users/${saraId}`, { method: "PATCH", bearer: adminTok, body: { role: "admin" } })).status).toBe(403);
    expect((await req(`/api/users/${adminId}`, { method: "PATCH", bearer: adminTok, body: { name: "نام جدید" } })).status).toBe(403);
    // ولی از پنل (نشست وب) مثل قبل کار می‌کند
    expect((await req(`/api/users/${saraId}`, { method: "PATCH", cookie: admin, body: { name: "سارا ج" } })).status).toBe(200);

    // غیرفعال‌سازی با تأیید دوتایی
    const off = await confirmed(a, "update_user", { userId: saraId, isActive: false });
    expect(off.isError).toBe(false);
    expect((await db.execute<{ is_active: boolean }>(sql`select is_active from users where id = ${saraId}`))[0].is_active).toBe(false);
    // نام فقط بدون تأیید عوض می‌شود
    expect((await callTool(a, "update_user", { userId: saraId, name: "سارا الف" })).data.status).toBeUndefined();
  });

  it("AI comparison needs a configured key and an existing candidate set", async () => {
    const a = await connect(adminTok);
    const reqId = (await db.execute<{ id: number }>(sql`select id from barter_requests limit 1`))[0].id;
    const r = await callTool(a, "compare_ai_models", { requestId: reqId, models: ["deepseek/deepseek-v4.1-flash"] });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.data)).toContain("OpenRouter");
  });

  it("personal token works inside the URL like a secret-URL connector, and failures are plain 404", async () => {
    const tok = await makeToken(admin, "read");
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://localhost/mcp/t/${tok}`), { fetch: async (input, init) => app.request(String(input), init as RequestInit) }));
    expect((await callTool(client, "whoami")).data).toMatchObject({ username: "admin" });
    // سطح دسترسی توکن در حالت آدرس هم اعمال می‌شود: توکن فقط‌خواندنی ابزار نوشتن ندارد
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("create_user");

    const probe = (t: string) => app.request(`/mcp/t/${t}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    const bad = await probe("tb_pat_" + "x".repeat(40));
    expect(bad.status).toBe(404);
    expect(bad.headers.get("www-authenticate")).toBeNull();
    // لغو توکن آدرس را فوراً می‌بندد
    const row = (await json(await req("/api/tokens", { cookie: admin }))).find((x: any) => tok.startsWith(x.prefix));
    expect((await req(`/api/tokens/${row.id}`, { method: "DELETE", cookie: admin, body: {} })).status).toBeLessThan(300);
    expect((await probe(tok)).status).toBe(404);
  });

  it("AI usage report lists each call with its request and totals", async () => {
    const reqId = (await db.execute<{ id: number }>(sql`select id from barter_requests limit 1`))[0].id;
    await db.execute(sql`insert into ai_usage (purpose, model, prompt_tokens, completion_tokens, cost_usd, request_id) values ('discovery_score','m/a',1000,200,0.0021,${reqId}),('model_compare','m/b',500,100,0.0005,${reqId}),('test','m/a',10,5,0.00001,null)`);
    const r = await json(await req("/api/integrations/ai/usage/report?days=7", { cookie: admin }));
    expect(r.totals).toMatchObject({ calls: 3, promptTokens: 1510, completionTokens: 305 });
    expect(r.totals.costUsd).toBeCloseTo(0.00261, 5);
    expect(r.byModel.find((x: any) => x.model === "m/a")).toMatchObject({ calls: 2 });
    expect(r.rows).toHaveLength(3);
    expect(r.rows.find((x: any) => x.purpose === "discovery_score").requestCode).toMatch(/^BTR-/);
    const one = await json(await req(`/api/integrations/ai/usage/report?requestId=${reqId}&model=m/b`, { cookie: admin }));
    expect(one.totals.calls).toBe(1);
    expect([401, 403]).toContain((await req("/api/integrations/ai/usage/report", { cookie: sara })).status); // سارا در تست قبلی غیرفعال شد؛ مجوز را تست phase6e/روی نقش‌ها می‌پوشاند
    const a = await connect(adminTok);
    expect((await callTool(a, "get_ai_usage_report", { days: 7 })).data.totals.calls).toBe(3);
  });
});
