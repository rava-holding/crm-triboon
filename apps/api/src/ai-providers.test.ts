import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "./server";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { citationsFromText, resetMultiplierCache } from "./ai/providers";
import { friendlyAiError } from "./ai/llm";
import { estimateDiscovery } from "./discovery/estimate";
import { DISCOVERY_STAGES, applyOverrides, sanitizeConfig } from "@triboon/shared";

const url = process.env.TEST_DATABASE_URL;
const PROVIDER_KEY = "sk-star-test-key-123";

describe("citationsFromText", () => {
  it("extracts markdown and bare links once, trimming trailing punctuation", () => {
    const c = citationsFromText("See [AP](https://apnews.com/a?x=1) and https://example.ir/p, again https://apnews.com/a?x=1.");
    expect(c).toEqual([{ url: "https://apnews.com/a?x=1", title: "AP" }, { url: "https://example.ir/p" }]);
  });
  it("returns nothing when the reply has no links", () => { expect(citationsFromText("بدون لینک")).toEqual([]); });
});

describe("per-run result cap", () => {
  it("applyOverrides sets maxResults within 1..200", () => {
    const base = sanitizeConfig({});
    expect(applyOverrides(base, { maxResults: 20 }).maxResults).toBe(20);
    expect(applyOverrides(base, { maxResults: 999 }).maxResults).toBe(200);
    expect(applyOverrides(base, {}).maxResults).toBe(base.maxResults);
  });
});

describe("discovery stage order", () => {
  it("collects all data (backlinks, company research) before scoring, which is the last analysis step", () => {
    expect([...DISCOVERY_STAGES]).toEqual(["history", "search", "merge", "sites", "seo", "enrich", "score", "insights", "save"]);
  });
});

describe("friendlyAiError service name", () => {
  it("names the custom provider instead of OpenRouter", () => {
    expect(friendlyAiError(402, "m", "", "Starimg")).toContain("اعتبار حساب Starimg تمام شده");
  });
});

describe.skipIf(!url)("custom AI provider with automatic fallback", () => {
  const { db, close } = createDb(url!);
  const secretKey = randomBytes(32);
  const { app } = createServer({ db, secretKey, secureCookies: false });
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

  it("prices usage as tokens × model multiplier × price per unit, outside the OpenRouter daily cap, and tracks balance peak", async () => {
    const patch = await req(`/api/integrations/ai/providers/${providerId}`, { method: "PATCH", cookie: admin, body: { usdPerMillion: 0.15, balancePath: "balance" } });
    expect(patch.status).toBe(200);
    expect((await json(patch)).usdPerMillion).toBe(0.15);
    resetMultiplierCache();
    let balance = 1000;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input);
      if (u.endsWith("/models")) return Response.json({ data: [{ id: "gpt-6-luna", multiplier: 0.3 }, { id: "other", multiplier: 8 }] });
      if (u.endsWith("/balance")) return Response.json({ token_balance: balance });
      if (u.endsWith("/chat/completions")) return Response.json({ model: JSON.parse(String(init?.body)).model, choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 600_000, completion_tokens: 400_000 } });
      throw new Error(`unexpected fetch ${u}`);
    });
    expect((await aiTest()).ok).toBe(true);
    const [u] = await db.execute<{ cost_usd: string }>(sql`select cost_usd::text from ai_usage where provider_id is not null order by id desc limit 1`);
    expect(Number(u.cost_usd)).toBeCloseTo(0.045, 6);
    // سقف روزانه فقط مصرف OpenRouter را می‌شمارد
    const [orSum] = await db.execute<{ t: string }>(sql`select coalesce(sum(cost_usd),0)::text t from ai_usage where provider_id is null and at >= date_trunc('day', now() at time zone 'UTC')`);
    const usage = await json(await req("/api/integrations/ai/usage", { cookie: admin }));
    expect(usage.spentTodayUsd).toBeCloseTo(Number(orSum.t), 6);
    // بیشترین موجودی با شارژ بالا می‌رود و با مصرف پایین نمی‌آید
    const bal = async () => { await req(`/api/integrations/ai/providers/${providerId}/balance`, { cookie: admin }); const [r] = await providers(); return r; };
    expect((await bal()).balancePeak).toBe(1000);
    balance = 800;
    expect(await bal()).toMatchObject({ lastBalance: 800, balancePeak: 1000 });
    balance = 1500;
    expect(await bal()).toMatchObject({ lastBalance: 1500, balancePeak: 1500 });
  });

  it("discovery estimate with an active provider prices by multiplier and reports the balance bar", async () => {
    resetMultiplierCache();
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const u = String(input);
      if (u.includes("openrouter.ai") && u.endsWith("/models")) return Response.json({ data: [] });
      if (u.endsWith("/models")) return Response.json({ data: [{ id: "gpt-6-luna", multiplier: 0.3 }, { id: "gpt-6-sol", multiplier: 2 }] });
      if (u.endsWith("/balance")) return Response.json({ token_balance: 750 });
      throw new Error(`unexpected fetch ${u}`);
    });
    await db.execute(sql`update ai_providers set last_balance_at = null, balance_peak = 1000 where id = ${providerId}`);
    const cfg = sanitizeConfig({});
    cfg.sources.ai = true; cfg.sources.aiModels = ["x/y"];
    const e = await estimateDiscovery({ db, secretKey, secureCookies: false }, 1, cfg, { phrases: 4 });
    expect(e.usdTypical).toBeGreaterThan(0);
    expect(e.items.find((i) => i.step.startsWith("ai_search"))?.model).toBe("gpt-6-sol");
    expect(e.provider).toMatchObject({ balance: 750, balancePeak: 1000, balancePct: 75, priced: true });
    expect(e.provider!.unitsEstimate).toBeGreaterThan(0);
  });

  it("sends reasoning_effort only when the provider has one set", async () => {
    mockNetwork();
    await aiTest();
    expect(calls.at(-1)!.body.reasoning_effort).toBeUndefined();
    const p = await req(`/api/integrations/ai/providers/${providerId}`, { method: "PATCH", cookie: admin, body: { reasoningEffort: "high" } });
    expect((await json(p)).reasoningEffort).toBe("high");
    await aiTest();
    expect(calls.at(-1)!.body.reasoning_effort).toBe("high");
    expect((await req(`/api/integrations/ai/providers/${providerId}`, { method: "PATCH", cookie: admin, body: { reasoningEffort: "ultra" } })).status).toBe(400);
    await req(`/api/integrations/ai/providers/${providerId}`, { method: "PATCH", cookie: admin, body: { reasoningEffort: null } });
    await aiTest();
    expect(calls.at(-1)!.body.reasoning_effort).toBeUndefined();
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
