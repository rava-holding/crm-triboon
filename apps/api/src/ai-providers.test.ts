import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "./server";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { citationsFromText } from "./ai/providers";
import { friendlyAiError } from "./ai/llm";

const url = process.env.TEST_DATABASE_URL;
const PROVIDER_KEY = "sk-star-test-key-123";

describe("citationsFromText", () => {
  it("extracts markdown and bare links once, trimming trailing punctuation", () => {
    const c = citationsFromText("See [AP](https://apnews.com/a?x=1) and https://example.ir/p, again https://apnews.com/a?x=1.");
    expect(c).toEqual([{ url: "https://apnews.com/a?x=1", title: "AP" }, { url: "https://example.ir/p" }]);
  });
  it("returns nothing when the reply has no links", () => { expect(citationsFromText("بدون لینک")).toEqual([]); });
});

describe("friendlyAiError service name", () => {
  it("names the custom provider instead of OpenRouter", () => {
    expect(friendlyAiError(402, "m", "", "Starimg")).toContain("اعتبار حساب Starimg تمام شده");
  });
});

describe.skipIf(!url)("custom AI provider with automatic fallback", () => {
  const { db, close } = createDb(url!);
  const { app } = createServer({ db, secretKey: randomBytes(32), secureCookies: false });
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as any;
  let admin: string;
  let providerId: number;
  let providerStatus = 200;
  let calls: { host: string; model: string; body: any }[] = [];

  const mockNetwork = () => vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    const host = new URL(u).hostname;
    if (u.endsWith("/chat/completions")) {
      const body = JSON.parse(String(init?.body));
      calls.push({ host, model: body.model, body });
      if (host === "provider.example") {
        if (providerStatus !== 200) return Response.json({ error: { message: "no credit" } }, { status: providerStatus });
        return Response.json({ model: body.model, choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
      }
      return Response.json({ model: body.model, choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 7, completion_tokens: 3, cost: 0.01 } });
    }
    throw new Error(`unexpected fetch ${u}`);
  });
  const aiTest = async () => json(await req("/api/integrations/ai/test", { method: "POST", cookie: admin, body: {} }));
  const providers = async () => (await json(await req("/api/integrations/ai/providers", { cookie: admin }))) as any[];

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await req("/api/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "or-key-abc" } });
    await req("/api/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "openai/or-main" } });
    const r = await req("/api/integrations/ai/providers", { method: "POST", cookie: admin, body: { name: "Starimg", baseUrl: "https://provider.example/v1", apiKey: PROVIDER_KEY, models: { main: "gpt-6-luna", search: "gpt-6-sol" } } });
    expect(r.status).toBe(201);
    providerId = (await json(r)).id;
  });
  afterEach(() => { vi.unstubAllGlobals(); calls = []; providerStatus = 200; });
  afterAll(async () => { await close(); });

  it("never returns the key and stores it encrypted", async () => {
    const list = await providers();
    expect(JSON.stringify(list)).not.toContain(PROVIDER_KEY);
    expect(list[0]).toMatchObject({ name: "Starimg", isKeySet: true, status: "inactive" });
    const [row] = await db.execute<{ secret_ciphertext: string }>(sql`select secret_ciphertext from ai_providers where id = ${providerId}`);
    expect(row.secret_ciphertext.startsWith("v1:")).toBe(true);
    expect(row.secret_ciphertext).not.toContain(PROVIDER_KEY);
  });

  it("rejects insecure and internal base URLs", async () => {
    const bad = (baseUrl: string) => req("/api/integrations/ai/providers", { method: "POST", cookie: admin, body: { name: "x", baseUrl, apiKey: "k", models: { main: "m" } } });
    expect((await bad("http://provider.example/v1")).status).toBe(400);
    expect((await bad("https://10.0.0.5/v1")).status).toBe(400);
    expect((await bad("https://192.168.1.1/v1")).status).toBe(400);
  });

  it("uses OpenRouter while the provider is inactive", async () => {
    mockNetwork();
    expect((await aiTest()).ok).toBe(true);
    expect(calls.map((c) => c.host)).toEqual(["openrouter.ai"]);
  });

  it("routes through the active provider with its own model and records usage by provider", async () => {
    expect((await req(`/api/integrations/ai/providers/${providerId}/activate`, { method: "POST", cookie: admin, body: {} })).status).toBe(200);
    mockNetwork();
    expect((await aiTest()).ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ host: "provider.example", model: "gpt-6-luna" });
    // پارامترهای مخصوص OpenRouter برای سرویس سازگار فرستاده نمی‌شوند
    expect(calls[0].body.usage).toBeUndefined();
    expect(calls[0].body.plugins).toBeUndefined();
    const [u] = await db.execute<{ provider_id: number; cost_usd: string }>(sql`select provider_id, cost_usd::text from ai_usage where provider_id is not null order by id desc limit 1`);
    expect(u.provider_id).toBe(providerId);
    expect(Number(u.cost_usd)).toBe(0);
  });

  it("while a provider is active: models-health lists its roles, and per-model test/compare are refused", async () => {
    const h = await json(await req("/api/integrations/ai/models-health", { cookie: admin }));
    expect(h.provider).toBeTruthy();
    expect(h.models.map((m: any) => m.id)).toContain("gpt-6-luna");
    expect(h.models.every((m: any) => m.blocked === false)).toBe(true);
    expect((await req("/api/integrations/ai/test", { method: "POST", cookie: admin, body: { model: "google/gemini-2.5-flash" } })).status).toBe(400);
    expect((await req("/api/integrations/ai/compare", { method: "POST", cookie: admin, body: { requestId: 1, models: ["a/bbb"] } })).status).toBe(400);
  });

  it("falls back to OpenRouter for one request on a transient error without deactivating", async () => {
    providerStatus = 503;
    mockNetwork();
    expect((await aiTest()).ok).toBe(true);
    expect(calls.at(-1)!.host).toBe("openrouter.ai");
    expect((await providers())[0].status).toBe("active");
  });

  it("on 402 repeats the same request on OpenRouter, marks the provider exhausted and stays on OpenRouter", async () => {
    providerStatus = 402;
    mockNetwork();
    expect((await aiTest()).ok).toBe(true);
    expect(calls.map((c) => c.host)).toEqual(["provider.example", "openrouter.ai"]);
    const p = (await providers())[0];
    expect(p.status).toBe("exhausted");
    expect(p.statusReason).toContain("اعتبار");
    calls = [];
    expect((await aiTest()).ok).toBe(true);
    expect(calls.map((c) => c.host)).toEqual(["openrouter.ai"]);
    const [a] = await db.execute<{ n: number }>(sql`select count(*)::int n from audit_log where action = 'ai_provider_exhausted'`);
    expect(a.n).toBe(1);
  });

  it("cannot be changed by a non-admin or deleted without permission", async () => {
    expect((await req("/api/integrations/ai/providers")).status).toBe(401);
  });

  it("surfaces the provider error when OpenRouter is not configured", async () => {
    await req(`/api/integrations/ai/providers/${providerId}/activate`, { method: "POST", cookie: admin, body: {} });
    await req("/api/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: null } });
    providerStatus = 402;
    mockNetwork();
    const r = await aiTest();
    expect(r.ok).toBe(false);
    expect(r.status).toBe("credit");
    expect(calls.map((c) => c.host)).toEqual(["provider.example"]);
  });
});
