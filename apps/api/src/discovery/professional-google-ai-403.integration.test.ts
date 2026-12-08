import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { sanitizeConfig } from "@triboon/shared";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { ensureDefaultProfile } from "../scoring/profiles";
import { drainQueue } from "./runner";
import { scoringProfiles, searchUsage } from "../db/schema";
import { useFetchTransportForTests } from "../lib/safe-fetch";

useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("professional discovery: Serper ok, AI search 403", () => {
  const secretKey = randomBytes(32);
  const { db, close } = createDb(url!);
  const deps = { db, secretKey, secureCookies: false };
  const { app } = createServer(deps);
  let admin = "";
  let serperCalls = 0;
  let aiSearchCalls = 0;

  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (r: Response) => (await r.json()) as Record<string, unknown>;

  beforeAll(async () => {
    process.env.DISCOVERY_HEARTBEAT_MS = "100";
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const prof = await ensureDefaultProfile(db);
    const cfg = sanitizeConfig(prof.config);
    await db.update(scoringProfiles).set({ config: { ...cfg, sources: { ...cfg.sources, google: false, ai: true, aiModels: ["google/gemini-2.5-flash"] } } }).where(eq(scoringProfiles.id, prof.id));
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    const put = (key: string, value: unknown) => req(`/api/settings/${key}`, { method: "PUT", cookie: admin, body: { value } });
    await put("discovery.webSearchProvider", "serper");
    await put("discovery.webSearchKey", "serper-mock");
    await put("discovery.paidOperationsEnabled", true);
    await put("discovery.usdPerSearchCredit", 0.001);
    await put("ai.openrouterApiKey", "sk-or-test");
    await put("ai.model", "google/gemini-2.5-flash");
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input);
      if (u.includes("serper.dev")) {
        serperCalls++;
        return Response.json({ organic: [{ link: "https://wholesale.ir/mac", title: "خرید عمده مک بوک" }] });
      }
      if (u.endsWith("/chat/completions")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const system = String(body.messages?.[0]?.content ?? "");
        if (system.includes("INDEPENDENT SUPPLIERS")) {
          return Response.json({ choices: [{ message: { content: JSON.stringify({ queries: ["مک بوک", "خرید عمده مک بوک"], specific: true, reason: "ok" }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
        }
        if (body.plugins?.some((p: { id: string }) => p.id === "web")) {
          aiSearchCalls++;
          return new Response(JSON.stringify({ error: { message: "Access denied by security policy." } }), { status: 403 });
        }
        return Response.json({ choices: [{ message: { content: JSON.stringify({ ok: true }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
      }
      if (u.startsWith("http")) {
        return new Response("<html><head><title>عمده</title></head><body>فروش سازمانی مک بوک</body></html>", { headers: { "content-type": "text/html" } });
      }
      throw new Error(`unexpected ${u}`);
    });
  });

  afterAll(async () => { vi.unstubAllGlobals(); await close(); });

  it("finds suppliers via Serper, continues after AI 403, finishes with candidates", async () => {
    serperCalls = 0;
    aiSearchCalls = 0;
    const created = await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "مک بوک", kind: "goods" } }));
    const requestId = created.id as number;
    const overrides = {
      maxResults: 3,
      sources: { ai: true, aiModels: ["google/gemini-2.5-flash"] },
      discoveryRun: { analysisMode: "fast" },
    };
    const plan = await json(await req(`/api/discovery/${requestId}/plan`, { method: "POST", cookie: admin, body: { overrides } }));
    expect((plan.activeSources as { google: boolean }).google).toBe(true);
    const started = await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId, acceptedUsd: (plan.estimate as { usdTypical: number }).usdTypical, overrides } });
    expect(started.status).toBe(202);
    await drainQueue(deps, 90_000);
    expect(serperCalls).toBeGreaterThan(0);
    expect(aiSearchCalls).toBeGreaterThan(0);
    const state = await json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
    expect((state.job as { status: string }).status).toBe("done");
    expect(((state.candidates as { domain: string }[]) ?? []).some((c) => c.domain.includes("wholesale"))).toBe(true);
    const usages = await db.select().from(searchUsage).where(eq(searchUsage.requestId, requestId));
    expect(usages.some((u) => u.ok && u.provider === "serper")).toBe(true);
  }, 120_000);
});