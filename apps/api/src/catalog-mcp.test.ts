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

describe.skipIf(!url)("MCP: multi-product requests and product suggestions", () => {
  const { db, close } = createDb(url!);
  const { app } = createServer({ db, secretKey: randomBytes(32), secureCookies: false });
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as any;
  const login = async (u: string, p: string) => (await req("/api/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];
  let admin: string;
  let client: Client;
  const callTool = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const t = (r.content as { text: string }[])[0].text;
    let data: any = t; try { data = JSON.parse(t); } catch { /* متن ساده */ }
    return { isError: !!r.isError, data };
  };

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.insert(users).values({ username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") });
    admin = await login("admin", "admin-pass-123");
    const mgr = await login("mgr", "mgr-pass-123");
    await req("/api/settings/mcp.enabled", { method: "PUT", cookie: admin, body: { value: true } });
    const tr = await req("/api/tokens", { method: "POST", cookie: mgr, body: { name: "توکن آزمایشی", scope: "write" } });
    if (tr.status !== 201) throw new Error(`token ${tr.status} ${await tr.text()}`);
    const token = (await json(tr)).token as string;
    client = new Client({ name: "test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
      fetch: async (input, init) => app.request(String(input), init as RequestInit), requestInit: { headers: { authorization: `Bearer ${token}` } },
    }));
  });
  afterAll(async () => { await client.close(); await close(); });

  it("create_request takes product names, update replaces them; review_product_suggestions lists and decides", async () => {
    const made = await callTool("create_request", { title: "لوازم اداری ماهانه", products: ["کاغذ", "منگنه"] });
    expect(made.isError).toBe(false);
    const got = await callTool("get_request", { requestId: made.data.id });
    expect(got.data.products.map((p: any) => p.name)).toEqual(["کاغذ", "منگنه"]);
    const upd = await callTool("update_request_details", { requestId: made.data.id, products: ["منگنه"] });
    expect(upd.isError).toBe(false);
    expect((await callTool("get_request", { requestId: made.data.id })).data.products.map((p: any) => p.name)).toEqual(["منگنه"]);

    const sup = await callTool("create_supplier", { name: "اداری‌سرا", domain: "edari-sara.ir" });
    expect((await callTool("add_leads", { requestId: made.data.id, supplierIds: [sup.data.id] })).isError).toBe(false);
    const list = await callTool("review_product_suggestions", { action: "list" });
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).toMatchObject({ supplierId: sup.data.id, name: "منگنه", source: "lead" });
    const bySupplier = await callTool("review_product_suggestions", { action: "list", supplierId: sup.data.id });
    expect(bySupplier.data).toHaveLength(1);
    expect((await callTool("review_product_suggestions", { action: "accept", supplierId: sup.data.id, productId: list.data[0].productId })).isError).toBe(false);
    expect((await callTool("get_supplier", { supplierId: sup.data.id })).data.productItems.map((p: any) => p.name)).toEqual(["منگنه"]);
    expect((await callTool("review_product_suggestions", { action: "accept", supplierId: sup.data.id })).isError).toBe(true); // productId لازم است
  });
});
