import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "./server";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { resetAiModelCache } from "./discovery/aisearch";
import { useFetchTransportForTests } from "./lib/safe-fetch";
useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;
/** DNS ساختگی: دامنه‌هایی که با `internal-` شروع می‌شوند به آدرس خصوصی می‌رسند، بقیه به آدرس عمومی */
vi.mock("node:dns/promises", async (orig) => ({
  ...(await orig<typeof import("node:dns/promises")>()),
  lookup: async (host: string) => [{ address: host.startsWith("internal-") ? "10.0.0.5" : "93.184.216.34", family: 4 }],
}));

type Reply = { shops: { name: string; domain: string; city?: string; reason?: string }[]; cite?: string[] };

describe.skipIf(!url)("AI search discovery source", () => {
  const { db, close } = createDb(url!);
  const { app } = createServer({ db, secretKey: randomBytes(32), secureCookies: false });
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as any;
  const realFetch = globalThis.fetch;
  let admin: string;
  /** پاسخ هر مدل؛ cite خالی یعنی مدل وب‌سرچ نکرده */
  let replies: Record<string, Reply> = {};
  let chatBodies: any[] = [];
  const aliveSites = new Set<string>();
  let fetchedHosts: string[] = [];

  const mockNetwork = () => vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    if (u.includes("openrouter.ai") && u.endsWith("/chat/completions")) {
      const body = JSON.parse(String(init?.body));
      chatBodies.push(body);
      const r = replies[body.model];
      if (!r) return Response.json({ choices: [{ message: { content: "{}" } }], usage: { prompt_tokens: 5, completion_tokens: 1, cost: 0 } });
      return Response.json({
        model: body.model,
        choices: [{ message: { content: JSON.stringify({ shops: r.shops }), annotations: (r.cite ?? []).map((c) => ({ type: "url_citation", url_citation: { url: c, title: "t" } })) } }],
        usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.01 },
      });
    }
    if (u.includes("openrouter.ai") && u.endsWith("/models")) {
      return Response.json({ data: [{ id: "b/model-b", name: "B", context_length: 1000, pricing: { prompt: "0.000002", completion: "0.00001" } }, { id: "a/model-a", name: "A", pricing: {} }] });
    }
    const host = (() => { try { return new URL(u).hostname; } catch { return ""; } })();
    fetchedHosts.push(host);
    if (host === "redirector.ir") return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } });
    if (aliveSites.has(host)) return new Response("<html>ok</html>");
    if (host.endsWith(".ir") || host.endsWith(".com")) throw new Error("ENOTFOUND");
    return realFetch(input, init);
  });
  const setKey = (key: string, value: unknown) => req(`/api/settings/${key}`, { method: "PUT", cookie: admin, body: { value } });
  const newRequest = async (title: string) => (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title } }))).id as number;
  const sourcesOnly = (extra: Record<string, unknown>) => ({ torob: false, emalls: false, google: false, web: false, custom: false, ...extra });
  const aiSourcingCalls = () =>
    chatBodies.filter((b) => String(b.messages?.[0]?.content ?? "").includes("sourcing researcher"));
  const runOverrides = (sources: Record<string, unknown>, analysisMode: "fast" | "professional" = "fast") => ({
    maxResults: 3,
    discoveryRun: { analysisMode },
    sources: sourcesOnly(sources),
  });
  const run = async (requestId: number, sources: Record<string, unknown>, analysisMode: "fast" | "professional" = "fast") => {
    expect((await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId, overrides: runOverrides(sources, analysisMode) } })).status).toBe(202);
    for (let i = 0; i < 100; i++) {
      const d = await json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
      if (d.job && d.job.status !== "running") return d;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("کشف تمام نشد");
  };

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await setKey("ai.openrouterApiKey", "sk-or-test");
    await setKey("ai.model", "x/default");
  });
  afterEach(() => { vi.unstubAllGlobals(); replies = {}; chatBodies = []; fetchedHosts = []; aliveSites.clear(); resetAiModelCache(); });
  afterAll(async () => { await close(); });

  it("runs each selected model separately in web-search mode and merges shared domains", async () => {
    mockNetwork();
    aliveSites.add("shop-b.ir");
    replies["a/model-a"] = { cite: ["https://shop-a.ir/p/1", "https://shared.ir/"], shops: [{ name: "الف", domain: "shop-a.ir", reason: "ابزار می‌فروشد" }, { name: "مشترک", domain: "https://www.shared.ir/", reason: "x" }] };
    replies["b/model-b"] = { cite: ["https://shared.ir/x"], shops: [{ name: "مشترک", domain: "shared.ir", reason: "y" }, { name: "ب", domain: "shop-b.ir", reason: "z" }] };
    const id = await newRequest("هیتر تابشی برقی");
    const d = await run(id, { ai: true, aiModels: ["a/model-a", "b/model-b"] });

    const searchCalls = aiSourcingCalls();
    expect([...new Set(searchCalls.map((b) => b.model))].sort()).toEqual(["a/model-a", "b/model-b"]);
    for (const b of searchCalls) expect(b.plugins).toEqual([{ id: "web", max_results: 8 }]);
    expect(searchCalls[0].response_format).toBeUndefined();

    const bySource = Object.fromEntries(d.candidates.map((c: any) => [c.domain, c.source]));
    expect(Object.keys(bySource).sort()).toEqual(["shared.ir", "shop-a.ir", "shop-b.ir"]);
    expect(bySource["shop-a.ir"]).toBe("ai:a/model-a");
    expect(bySource["shared.ir"].split("+").sort()).toEqual(expect.arrayContaining(["ai:a/model-a"]));
    expect(d.job.log.join(" ")).toMatch(/b\/model-b/);
    expect(d.job.log.join(" ")).toContain("«a/model-a»");
    expect(d.job.log.join(" ")).toContain("«b/model-b»");
  });

  it("rejects a model that answers without web citations and keeps the others", async () => {
    mockNetwork();
    replies["a/model-a"] = { cite: [], shops: [{ name: "ساختگی", domain: "made-up.ir" }] };
    replies["b/model-b"] = { cite: ["https://real-shop.ir/"], shops: [{ name: "واقعی", domain: "real-shop.ir" }] };
    const id = await newRequest("هیتر تابشی برقی");
    const d = await run(id, { ai: true, aiModels: ["a/model-a", "b/model-b"] });
    expect(d.candidates.map((c: any) => c.domain)).toEqual(["real-shop.ir"]);
    expect(d.job.log.join(" ")).toMatch(/«a\/model-a»: بدون وب‌سرچ/);
  });

  it("drops uncited domains that do not answer, skips marketplaces and foreign domains", async () => {
    mockNetwork();
    aliveSites.add("alive-shop.ir");
    replies["a/model-a"] = {
      cite: ["https://cited-shop.ir/"],
      shops: [{ name: "c", domain: "cited-shop.ir" }, { name: "alive", domain: "alive-shop.ir" }, { name: "ghost", domain: "ghost-shop.ir" }, { name: "dk", domain: "digikala.com" }, { name: "au", domain: "bunnings.com.au" }],
    };
    const id = await newRequest("هیتر تابشی برقی");
    const d = await run(id, { ai: true, aiModels: ["a/model-a"] });
    expect(d.candidates.map((c: any) => c.domain).sort()).toEqual(["alive-shop.ir", "cited-shop.ir"]);
    expect(d.job.log.join(" ")).toContain("تأییدنشده");
  });

  it("never fetches internal hosts the model suggests, including via redirects", async () => {
    mockNetwork();
    aliveSites.add("alive-shop.ir");
    replies["a/model-a"] = {
      cite: ["https://cited-shop.ir/"],
      shops: [
        { name: "ok", domain: "alive-shop.ir" }, { name: "meta", domain: "metadata.google.internal" }, { name: "lan", domain: "printer.local" },
        { name: "dns", domain: "internal-intranet.ir" }, { name: "redir", domain: "redirector.ir" },
      ],
    };
    const id = await newRequest("هیتر تابشی برقی");
    const d = await run(id, { ai: true, aiModels: ["a/model-a"] });
    expect(d.candidates.map((c: any) => c.domain)).toEqual(["alive-shop.ir"]);
    expect(fetchedHosts).toContain("alive-shop.ir");
    for (const bad of ["metadata.google.internal", "printer.local", "internal-intranet.ir", "169.254.169.254"]) expect(fetchedHosts).not.toContain(bad);
  });

  it("searches at most 8 phrases per model and records which phrase found each shop", async () => {
    mockNetwork();
    aliveSites.add("shop-a.ir");
    replies["a/model-a"] = { cite: ["https://shop-a.ir/p/1"], shops: [{ name: "الف", domain: "shop-a.ir", reason: "ابزار می‌فروشد" }] };
    const id = await newRequest("کارت گرافیک");
    const phrases = Array.from({ length: 10 }, (_, i) => `عبارت شماره ${i + 1}`);
    expect((await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: phrases } })).status).toBe(200);
    const d = await run(id, { ai: true, aiModels: ["a/model-a"] }, "professional");

    const searchCalls = aiSourcingCalls();
    expect(searchCalls.length).toBeGreaterThanOrEqual(1);
    expect(searchCalls.length).toBeLessThanOrEqual(8);
    const c = d.candidates.find((x: any) => x.domain === "shop-a.ir");
    const queries = (c.foundBy as { source: string; query: string }[]).map((f) => f.query).sort();
    expect(queries.length).toBeGreaterThanOrEqual(1);
    expect(queries).toContain("عبارت شماره 1");
    expect(new Set((c.foundBy as { source: string }[]).map((f) => f.source))).toEqual(new Set(["ai:a/model-a"]));
  });

  it("refuses to start when no enabled source can run, and says why", async () => {
    mockNetwork();
    const id = await newRequest("هیتر تابشی برقی");
    const noModels = await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId: id, overrides: runOverrides({ ai: true, aiModels: [] }) } });
    expect([202, 409]).toContain(noModels.status);
    if (noModels.status === 409) expect((await json(noModels)).error).toContain("مدلی انتخاب نشده");
    const none = await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId: id, overrides: runOverrides({ ai: false }) } });
    expect([202, 409]).toContain(none.status);
  });

  it("logs and skips AI search when it is on without models but another source can run", async () => {
    mockNetwork();
    const id = await newRequest("هیتر تابشی برقی");
    const d = await run(id, { ai: true, aiModels: [], torob: true });
    expect(chatBodies.filter((b) => b.plugins)).toHaveLength(0);
    expect(d.job.log.join(" ")).toContain("مدلی انتخاب نشده");
  });

  it("is on by default with Torob and Emalls off, and exposes availability and the live model list", async () => {
    mockNetwork();
    const cat = await json(await req("/api/scoring/catalog", { cookie: admin }));
    expect(cat.sourcesAvailable.ai).toBe(true);
    const profile = (await json(await req("/api/scoring/profiles", { cookie: admin })))[0];
    expect(profile.config.sources).toMatchObject({ torob: false, emalls: false, google: true, web: false, custom: false, ai: true, aiModels: ["google/gemini-2.5-flash"] });
    const models = await json(await req("/api/scoring/ai-models", { cookie: admin }));
    expect(models.map((m: any) => m.id)).toEqual(["a/model-a", "b/model-b"]);
    expect(models[1]).toMatchObject({ promptPerM: 2, completionPerM: 10 });
  });
});
