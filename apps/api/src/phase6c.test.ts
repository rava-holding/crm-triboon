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

describe.skipIf(!url)("personal tokens and the MCP server", () => {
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

  let admin: string, mgr: string, sara: string, org: string, saraId: string, supplierId: string, requestId: number;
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
    const ins = await db.insert(users).values([
      { username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: a.id, passwordHash: await hashPassword("org-pass-123") },
    ]).returning({ id: users.id, username: users.username });
    saraId = ins.find((u) => u.username === "sara")!.id;
    [admin, mgr, sara, org] = await Promise.all([login("admin", "admin-pass-123"), login("mgr", "mgr-pass-123"), login("sara", "sara-pass-123"), login("org1", "org-pass-123")]);
    [{ id: supplierId }] = await db.execute<{ id: string }>(sql`insert into suppliers (name, name_key, domain, source) values ('قهوه الف', 'ghahvehalef', 'alef.ir', 'manual') returning id`);
    requestId = (await json(await req("/api/requests", { method: "POST", cookie: mgr, body: { title: "قهوه" } }))).id;
  });
  afterAll(() => close());

  it("opens a GET/SSE channel that immediately announces a changed tool list, so clients refresh tools after a deploy", async () => {
    await req("/api/settings/mcp.enabled", { method: "PUT", cookie: admin, body: { value: true } });
    const t = await makeToken(sara, "write");
    const ac = new AbortController();
    const res = await app.request("/mcp", { method: "GET", headers: { authorization: `Bearer ${t}`, accept: "text/event-stream" }, signal: ac.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const chunk = new TextDecoder().decode((await res.body!.getReader().read()).value);
    expect(chunk).toContain("notifications/tools/list_changed");
    ac.abort();
    expect((await app.request("/mcp", { method: "GET", headers: { accept: "text/event-stream" } })).status).toBe(401);
    await req("/api/settings/mcp.enabled", { method: "PUT", cookie: admin, body: { value: false } }); // بقیهٔ آزمون‌ها از حالت خاموش شروع می‌کنند
  });

  it("keeps tokens and MCP off until enabled, then accepts only valid bearer tokens", async () => {
    const t = await makeToken(sara, "write");
    expect(t).toMatch(/^tb_pat_/);
    expect((await req("/api/auth/me", { bearer: t })).status).toBe(401); // MCP هنوز خاموش
    expect((await req("/mcp", { method: "POST", body: {}, bearer: t })).status).toBe(404);
    await req("/api/settings/mcp.enabled", { method: "PUT", cookie: admin, body: { value: true } });
    await req("/api/settings/app.publicUrl", { method: "PUT", cookie: admin, body: { value: "https://triboon.example.ir" } });
    expect((await json(await req("/api/auth/me", { bearer: t }))).username).toBe("sara");
    expect((await req("/api/auth/me", { bearer: "tb_pat_bad" })).status).toBe(401);
    const noAuth = await req("/mcp", { method: "POST", body: {} });
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers.get("www-authenticate")).toContain("https://triboon.example.ir/.well-known/oauth-protected-resource");
  });

  it("blocks sensitive areas for tokens, restricts read tokens to GET, and lets users revoke tokens", async () => {
    const w = await makeToken(admin, "write"), r = await makeToken(admin, "read", "فقط خواندنی");
    expect((await req("/api/users", { bearer: w })).status).toBe(200); // کاربران برای مدیر با توکن هم هست، ولی بدون رمز و بدون دست‌زدن به مدیر سیستم (phase9)
    expect((await req("/api/tokens", { bearer: w })).status).toBe(403);
    expect((await req("/api/settings/ai.openrouterApiKey", { method: "PUT", bearer: w, body: { value: "k" } })).status).toBe(403);
    expect((await req("/api/requests", { method: "POST", bearer: r, body: { title: "x y" } })).status).toBe(403);
    expect((await req("/api/requests", { bearer: r })).status).toBe(200);
    const list = await json(await req("/api/tokens", { cookie: admin }));
    expect(list.every((x: any) => x.prefix.startsWith("tb_pat_") && !("token" in x))).toBe(true);
    const del = await req(`/api/tokens/${list.find((x: any) => x.name === "فقط خواندنی").id}`, { method: "DELETE", cookie: admin, body: {} });
    expect(del.status, await del.clone().text()).toBe(200);
    expect((await req("/api/requests", { bearer: r })).status).toBe(401);
    expect((await req("/api/tokens", { cookie: org })).status).toBe(403); // شرکت گروه توکن نمی‌سازد
  });

  it("lists only the tools a role may use, and hides write tools from read tokens", async () => {
    const spec = await connect(await makeToken(sara, "write"));
    const names = (await spec.listTools()).tools.map((t) => t.name);
    expect(names).toContain("log_call");
    expect(names).toContain("create_deal");
    expect(names).not.toContain("assign_request"); // فقط مدیر
    expect(names).not.toContain("put_commission_rules");
    const boss = await connect(await makeToken(mgr, "write"));
    expect((await boss.listTools()).tools.map((t) => t.name)).toEqual(expect.arrayContaining(["assign_request", "put_commission_rules", "get_audit_log", "settlement_manager_approve"]));
    const ro = await connect(await makeToken(mgr, "read"));
    const roTools = (await ro.listTools()).tools;
    expect(roTools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
    expect(roTools.map((t) => t.name)).toContain("get_performance_report");
    expect((await ro.readResource({ uri: "triboon://guide" })).contents[0]).toMatchObject({ mimeType: "text/markdown" });
  });

  it("runs read and write tools as the user, labels audit rows as MCP, and enforces RBAC", async () => {
    const boss = await connect(await makeToken(mgr, "write"));
    const reqs = await callTool(boss, "list_requests", { assignee: "unassigned" });
    expect(reqs.data.map((r: any) => r.id)).toContain(requestId);
    // مدیر بدون نیاز به تأیید (cascade=false) اساین می‌کند
    expect((await callTool(boss, "assign_request", { requestId, assigneeId: saraId })).data).toEqual({ ok: true, leadsMoved: 0 });
    const [a] = await db.execute<{ via: string; tool: string }>(sql`select via, tool from audit_log where action = 'assign' order by id desc limit 1`);
    expect(a).toEqual({ via: "mcp", tool: "assign_request" });
    // API وب همان کار را با via=web ثبت می‌کند
    await req(`/api/requests/${requestId}/assign`, { method: "POST", cookie: mgr, body: { assigneeId: saraId } });
    const [b] = await db.execute<{ via: string }>(sql`select via from audit_log where action = 'assign' order by id desc limit 1`);
    expect(b.via).toBe("web");
    // خطای API عیناً برمی‌گردد
    const bad = await callTool(boss, "assign_request", { requestId: 99999, assigneeId: saraId });
    expect(bad.isError).toBe(true);
    expect(bad.data.status).toBe(404);
    // تأمین‌کننده و سرنخ
    expect((await callTool(boss, "add_leads", { requestId, supplierIds: [supplierId] })).data).toMatchObject({ added: 1, skipped: 0 });
    const board = await callTool(boss, "get_board", { requestId, stage: "queued" });
    expect(board.data.columns.queued.cards[0]).toMatchObject({ supplierName: "قهوه الف", owner: "سارا" });
  });

  it("asks for confirmation on risky tools: nothing runs before the token, the token is bound to the arguments and single-use", async () => {
    const boss = await connect(await makeToken(mgr, "write"));
    const args = { supplierId, dealDate: "2026-10-20", lines: [{ kind: "list_media", listKind: "reportage", amount: 12_000_000 }, { kind: "cash_received", amount: 1_000_000 }] };
    const first = await callTool(boss, "create_deal", args);
    expect(first.isError).toBe(false);
    expect(first.data.status).toBe("confirmation_required");
    expect(first.data.summary).toContain("قهوه الف");
    expect(first.data.summary).toContain("۱۲٬۰۰۰٬۰۰۰");
    const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int n from deals`);
    expect(n).toBe(0); // هنوز اجرا نشده
    const token = first.data.confirm_token as string;
    // آرگومان دستکاری‌شده رد می‌شود
    const tampered = await callTool(boss, "create_deal", { ...args, lines: [{ kind: "list_media", listKind: "reportage", amount: 99_000_000 }], confirm_token: token });
    expect(tampered.isError).toBe(true);
    // توکن کاربر دیگر رد می‌شود
    const other = await connect(await makeToken(sara, "write"));
    expect((await callTool(other, "create_deal", { ...args, confirm_token: token })).isError).toBe(true);
    // تأیید درست اجرا می‌کند و سپس منقضی می‌شود
    const done = await callTool(boss, "create_deal", { ...args, confirm_token: token });
    expect(done.isError).toBe(false);
    expect(done.data).toMatchObject({ supplierName: "قهوه الف", total: 13_000_000 });
    expect((await callTool(boss, "create_deal", { ...args, confirm_token: token })).isError).toBe(true);
    const [{ n: n2 }] = await db.execute<{ n: number }>(sql`select count(*)::int n from deals`);
    expect(n2).toBe(1);
    const [au] = await db.execute<{ via: string; tool: string }>(sql`select via, tool from audit_log where entity = 'deal' and action = 'create'`);
    expect(au).toEqual({ via: "mcp", tool: "create_deal" });
  });

  it("covers the money and reporting surface through tools", async () => {
    const boss = await connect(await makeToken(mgr, "write"));
    const entries = await callTool(boss, "list_commission_entries", { period: (await callTool(boss, "list_commission_periods")).data[0] });
    expect(entries.data.find((e: any) => e.payer === "triboon").final).toBe("240000.000"); // ۲٪ از ۱۲ میلیون
    const credits = await callTool(boss, "get_credits", { supplierId });
    expect(credits.data[0]).toMatchObject({ kind: "list_media", balance: 12_000_000 });
    // اصلاح دستی کمیسیون تأیید می‌خواهد
    const entryId = entries.data.find((e: any) => e.payer === "triboon").id;
    const ask = await callTool(boss, "override_commission", { entryId, amount: 300_000, reason: "توافق ویژه" });
    expect(ask.data.status).toBe("confirmation_required");
    expect(ask.data.summary).toContain("۳۰۰٬۰۰۰");
    const rep = await callTool(boss, "get_performance_report", { range: "all" });
    expect(rep.data.totals.deals).toBe(1);
    const audit = await callTool(boss, "get_audit_log", { via: "mcp", limit: 5 });
    expect(audit.data.length).toBeGreaterThan(0);
    expect(audit.data.every((x: any) => x.via === "mcp")).toBe(true);
    const sup = await callTool(boss, "check_domain_in_lists", { domain: "https://www.alef.ir/x" });
    expect(sup.data).toEqual({ domain: "alef.ir", inLists: [], inAnyList: false });
  });
});
