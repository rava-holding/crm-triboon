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
import { scoringProfiles } from "../db/schema";
import { useFetchTransportForTests } from "../lib/safe-fetch";

useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("google-first discovery", () => {
  const secretKey = randomBytes(32);
  const { db, close } = createDb(url!);
  const deps = { db, secretKey, secureCookies: false };
  const { app } = createServer(deps);
  let admin = "";
  let serperCalls = 0;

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
    const prof = await ensureDefaultProfile(db);
    const cfg = sanitizeConfig(prof.config);
    await db.update(scoringProfiles).set({ config: { ...cfg, sources: { ...cfg.sources, google: false, ai: false } } }).where(eq(scoringProfiles.id, prof.id));
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    const put = (key: string, value: unknown) => req(`/api/settings/${key}`, { method: "PUT", cookie: admin, body: { value } });
    await put("discovery.webSearchProvider", "serper");
    await put("discovery.webSearchKey", "serper-mock");
    await put("ai.openrouterApiKey", "sk-or-test");
    await put("ai.model", "google/gemini-2.5-flash");
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input);
      if (u.includes("serper.dev")) {
        serperCalls++;
        return Response.json({ organic: [{ link: "https://shop.ir/p", title: "فروش عمده" }] });
      }
      if (u.endsWith("/chat/completions")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const system = String(body.messages?.[0]?.content ?? "");
        if (system.includes("INDEPENDENT SUPPLIERS")) {
          return Response.json({ choices: [{ message: { content: JSON.stringify({ queries: ["مک بوک", "خرید عمده مک بوک"], specific: true, reason: "ok" }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
        }
        return Response.json({ choices: [{ message: { content: JSON.stringify({ ok: true }) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
      }
      if (u.startsWith("http")) return new Response("<html><title>shop</title><body>فروش</body></html>", { headers: { "content-type": "text/html" } });
      throw new Error(`unexpected ${u}`);
    });
  });

  afterAll(async () => { vi.unstubAllGlobals(); await close(); });

  it("turns on Serper for new runs when profile has google off and user did not opt out", async () => {
    serperCalls = 0;
    const created = await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "مک بوک", kind: "goods" } }));
    const requestId = created.id as number;
    const overrides = { maxResults: 3, sources: { ai: false }, discoveryRun: { analysisMode: "fast" } };
    const plan = await json(await req(`/api/discovery/${requestId}/plan`, { method: "POST", cookie: admin, body: { overrides } }));
    expect((plan.queryUsage as { google: number }).google).toBeGreaterThan(0);

    const started = await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId, acceptedUsd: (plan.estimate as { usdTypical: number }).usdTypical, overrides } });
    expect(started.status).toBe(202);
    await drainQueue(deps, 60_000);
    expect(serperCalls).toBeGreaterThan(0);
    const state = await json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
    expect((state.job as { status: string }).status).toBe("done");
  }, 60_000);

  it("honors explicit google:false opt-out in overrides", async () => {
    const created = await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "مک بوک سازمانی", kind: "goods" } }));
    const requestId = created.id as number;
    const overrides = { maxResults: 3, sources: { google: false, ai: true, aiModels: ["google/gemini-2.5-flash"] }, discoveryRun: { analysisMode: "fast" } };
    const planRes = await req(`/api/discovery/${requestId}/plan`, { method: "POST", cookie: admin, body: { overrides } });
    expect(planRes.status).toBe(200);
    const plan = await json(planRes);
    expect((plan.activeSources as { google: boolean }).google).toBe(false);
    expect((plan.queryUsage as { google: number }).google).toBe(0);
  });
});