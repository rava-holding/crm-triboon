import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { seedCatalog } from "../db/seed-catalog";
import { ensureDefaultProfile } from "../scoring/profiles";
import { useFetchTransportForTests } from "../lib/safe-fetch";
import { clearSuggestCacheForTests, REQUEST_SUGGEST_SYSTEM } from "../catalog/suggest";

useFetchTransportForTests({ trustHost: () => true });

const url = process.env.TEST_DATABASE_URL;
vi.mock("node:dns/promises", async (orig) => ({
  ...(await orig<typeof import("node:dns/promises")>()),
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
}));

const QUERIES = ["کراتین", "تولید کراتین", "عمده‌فروشی کراتین", "پخش کراتین", "تأمین کراتین", "واردات کراتین", "فروش کراتین"];

describe.skipIf(!url)("creatine discovery e2e", () => {
  const { db, close } = createDb(url!);
  const secretKey = randomBytes(32);
  const deps = { db, secretKey, secureCookies: false };
  const { app } = createServer(deps);
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (r: Response) => (await r.json()) as Record<string, any>;
  let admin = "";
  const bodies: { system: string; effort?: string; model?: string }[] = [];

  beforeAll(async () => {
    process.env.DISCOVERY_HEARTBEAT_MS = "100";
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await seedCatalog(db);
    await ensureDefaultProfile(db);
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    const put = (key: string, value: unknown) => req(`/api/settings/${key}`, { method: "PUT", cookie: admin, body: { value } });
    await put("ai.openrouterApiKey", "sk-or-test");
    await put("ai.model", "gpt-6-luna");
    await put("discovery.webSearchProvider", "serper");
    await put("discovery.webSearchKey", "serper-mock");
    await put("discovery.usdPerSearchCredit", 0.001);
    await put("discovery.paidOperationsEnabled", true);
    await put("discovery.emallsEnabled", false);
    const created = await json(await req("/api/integrations/ai/providers", {
      method: "POST", cookie: admin,
      body: { name: "Starimg", baseUrl: "https://provider.example/v1", apiKey: "sk-mock", models: { main: "gpt-6-luna", search: "gpt-6-luna" }, webSearch: "tools", reasoningEffort: "high", usdPerMillion: 0.15 },
    }));
    expect((await req(`/api/integrations/ai/providers/${created.id}/activate`, { method: "POST", cookie: admin, body: {} })).status).toBe(200);
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input);
      if (u.endsWith("/chat/completions")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const system = String(body.messages?.[0]?.content ?? "");
        const userRaw = String(body.messages?.[1]?.content ?? "");
        const user = (() => { try { return JSON.parse(userRaw); } catch { return {}; } })();
        bodies.push({ system, effort: body.reasoning_effort, model: body.model });
        const chat = (content: unknown, prompt = 200) => Response.json({
          model: body.model,
          choices: [{ message: { content: JSON.stringify(content) } }],
          usage: { prompt_tokens: prompt, completion_tokens: 80 },
        });
        if (system === REQUEST_SUGGEST_SYSTEM || system.includes("classify purchase")) {
          return chat({ products: [], categoryId: null, uncertain: false, reason: "کراتین مکمل ورزشی است", newProduct: { name: "کراتین", categoryId: null }, newCategory: null });
        }
        if (system.includes("INDEPENDENT SUPPLIERS")) return chat({ queries: QUERIES, specific: true, reason: "عبارت‌های تأمین کراتین" });
        if (system.includes("sourcing researcher")) {
          return chat({ shops: [{ name: "پخش کراتین پارس", domain: "creatine.ir", city: "تهران", reason: "فروش عمده کراتین" }] }, 4500);
        }
        if (system.includes("company profile")) return chat({ summary: "پخش‌کننده کراتین", activity: "عمده‌فروشی مکمل", phones: [], socials: [] });
        if (Array.isArray(user.stores)) {
          return chat({ items: user.stores.map((st: { id: number }) => ({ id: st.id, answers: Object.fromEntries((user.criteria ?? []).map((c: { id: string }) => [c.id, { value: 0.9, note: "مرتبط با کراتین" }])) })) });
        }
        return chat({ ok: true });
      }
      if (u.includes("serper.dev")) return Response.json({ organic: [{ link: "https://creatine.ir/creatine", title: "خرید عمده کراتین" }] });
      if (u.startsWith("http")) return new Response("<html><head><title>پخش کراتین</title></head><body><h1>فروش عمده کراتین</h1><p>تأمین و پخش مکمل ورزشی</p></body></html>", { headers: { "content-type": "text/html" } });
      throw new Error(`unexpected fetch ${u}`);
    });
  });

  afterAll(async () => { vi.unstubAllGlobals(); await close(); });

  it("runs creatine from suggest through a budget-covered professional discovery", async () => {
    clearSuggestCacheForTests();
    const created = await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "کراتین", kind: "goods" } }));
    const requestId = created.id as number;
    const suggestRes = await req("/api/catalog/suggest", { method: "POST", cookie: admin, body: { title: "کراتین", kind: "goods", forceAi: true } });
    if (suggestRes.status !== 200) {
      throw new Error(`suggest HTTP ${suggestRes.status}: ${await suggestRes.text()}`);
    }
    type SuggestBody = {
      proposal?: { name?: string } | null;
      categoryProposal?: { name?: string } | null;
      products?: { name?: string }[];
      reason?: string | null;
    };
    const suggest = await suggestRes.json() as SuggestBody;
    const suggestLabel =
      suggest.proposal?.name
      ?? suggest.categoryProposal?.name
      ?? suggest.products?.[0]?.name
      ?? "";
    expect(suggestLabel).toMatch(/کراتین|مکمل/);
    expect(suggest.reason).toBeTruthy();

    const overrides = {
      maxResults: 5,
      sources: { ai: true, aiModels: ["gpt-6-luna"], google: true, torob: false, emalls: false, web: false, custom: false },
      discoveryRun: { analysisMode: "professional" },
    };
    const plan = await json(await req(`/api/discovery/${requestId}/plan`, { method: "POST", cookie: admin, body: { overrides } }));
    expect(plan.analysisMode).toBe("professional");
    expect(plan.queries.length).toBeGreaterThanOrEqual(7);
    expect(plan.queries[0]).toBe("کراتین");
    expect(plan.queries.some((q: string) => q === "دارو")).toBe(false);
    expect(plan.queryUsage.google).toBeGreaterThan(0);
    expect(plan.queryUsage.ai).toBeGreaterThanOrEqual(7);
    expect(plan.needsConfirm).toBe(true);
    const steps = (plan.estimate.items as { step: string; usd: number; calls: number }[]).map((i) => i.step);
    expect(steps.some((s) => s.startsWith("ai_search"))).toBe(true);
    expect(steps.some((s) => s.startsWith("search_"))).toBe(true);
    const ai = (plan.estimate.items as { step: string; usd: number; calls: number }[]).find((i) => i.step.startsWith("ai_search"))!;
    expect(ai.usd / ai.calls).toBeLessThanOrEqual(plan.estimate.usdTypical + 1e-9);
    expect(plan.searchCredits.estimate).toBeGreaterThan(0);
    expect(plan.searchCredits.offpage).toBe(0);

    const started = await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId, acceptedUsd: plan.estimate.usdTypical, overrides } });
    expect(started.status).toBe(202);

    let state: Record<string, any> | null = null;
    for (let t = 0; t < 80_000; t += 100) {
      state = await json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
      const status = state.job?.status;
      if (status && status !== "running" && status !== "queued") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(state?.job?.status).toBe("done");
    expect(state?.job?.extras?.discoveryRun?.analysisMode).toBe("professional");
    const saved = state?.candidates?.length ?? 0;
    expect(saved).toBeGreaterThan(0);
    const stop = state?.job?.progress?.outcome?.stopCode;
    if (stop === "budget") expect(saved).toBeGreaterThan(0);
    expect(state?.job?.progress).toBeTruthy();
    const cand = state!.candidates[0];
    expect(cand.domain).toBe("creatine.ir");
    expect(cand.score != null || cand.discoveryScores || cand.professionalSalesBrief).toBeTruthy();
    expect(bodies.some((b) => (b.system === REQUEST_SUGGEST_SYSTEM || b.system.includes("classify purchase")) && b.model === "gpt-6-luna")).toBe(true);
    expect(bodies.some((b) => b.system.includes("INDEPENDENT SUPPLIERS"))).toBe(true);
    expect(bodies.some((b) => b.system.includes("sourcing researcher") && b.effort === "high")).toBe(true);
  }, 90_000);
});
