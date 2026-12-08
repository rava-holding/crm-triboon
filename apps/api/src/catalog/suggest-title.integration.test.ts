import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { clearSuggestCacheForTests } from "./suggest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("catalog suggest title changes", () => {
  const secretKey = randomBytes(32);
  const { db, close } = createDb(url!);
  const deps = { db, secretKey, secureCookies: false };
  const { app } = createServer(deps);
  let admin = "";
  let call = 0;

  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (r: Response) => (await r.json()) as Record<string, unknown>;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await req("/api/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "sk-test" } });
    await req("/api/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "openai/gpt-5.6-luna" } });
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      if (!String(input).endsWith("/chat/completions")) throw new Error(String(input));
      call++;
      const body = JSON.parse(String(init?.body ?? "{}"));
      const user = JSON.parse(String(body.messages?.[1]?.content ?? "{}"));
      const title = String(user.request?.title ?? "");
      if (title.includes("مک")) {
        return Response.json({ choices: [{ message: { content: JSON.stringify({ products: [], categoryId: null, uncertain: false, reason: "لپ‌تاپ اپل", newProduct: { name: "مک بوک", categoryId: null } }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
      }
      if (title.includes("کراتین")) {
        return Response.json({ choices: [{ message: { content: JSON.stringify({ products: [], categoryId: null, uncertain: false, reason: "مکمل", newProduct: { name: "کراتین", categoryId: null } }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
      }
      return Response.json({ choices: [{ message: { content: JSON.stringify({ products: [], categoryId: null, uncertain: true, reason: "نامشخص" }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
    });
  });

  afterAll(async () => { vi.unstubAllGlobals(); await close(); });

  it("returns distinct proposals for consecutive titles", async () => {
    call = 0;
    clearSuggestCacheForTests();
    const a = await json(await req("/api/catalog/suggest", { method: "POST", cookie: admin, body: { title: "مک بوک", kind: "goods", attempt: 1 } }));
    const b = await json(await req("/api/catalog/suggest", { method: "POST", cookie: admin, body: { title: "کراتین", kind: "goods", attempt: 2 } }));
    const nameA = (a.proposal as { name: string } | null)?.name ?? (a as { newProduct?: { name: string } }).newProduct?.name;
    const nameB = (b.proposal as { name: string } | null)?.name ?? (b as { newProduct?: { name: string } }).newProduct?.name;
    expect(nameA).toMatch(/مک/i);
    expect(nameB).toMatch(/کراتین/i);
    expect(call).toBeGreaterThanOrEqual(2);
  });
});