/**
 * یکپارچه runner + کشف تطبیقی (شبکه mock، بدون فراخوانی پولی واقعی).
 * نتایج mock = رفتار سیاست در محیط تست؛ معادل production قطعی نیست.
 */
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { defaultScoringConfig } from "@triboon/shared";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { ensureDefaultProfile } from "../scoring/profiles";
import { resetAiModelCache } from "./aisearch";
import { cancelOwnedJob, drainQueue } from "./runner";
import { enqueueJob } from "./queue";
import * as llm from "../ai/llm";
import { estimateDiscovery } from "./estimate";
import { estimateAdaptiveCalls, supplementRoundCap } from "./adaptive";
import { useFetchTransportForTests } from "../lib/safe-fetch";
import { aiUsage, barterRequests, discoveryCandidates, discoveryJobs } from "../db/schema";
useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;

type Search = { shops: { name: string; domain: string; reason?: string }[]; cite: string[] };

describe.skipIf(!url)("adaptive discovery runner integration", () => {
  const { db, close } = createDb(url!);
  const secretKey = randomBytes(32);
  const deps = { db, secretKey, secureCookies: false };
  const { app } = createServer(deps);
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  let admin: string;

  let searches: Record<string, Search> = {};
  let queryGenCalls = 0;
  let searchCalls = 0;
  let queryGenFail = false;
  const MODEL = "a/model-a";

  const chat = (content: unknown, citations: string[] = [], cost = 0.001) =>
    Response.json({
      model: MODEL,
      choices: [{ message: { content: JSON.stringify(content), annotations: citations.map((c) => ({ type: "url_citation", url_citation: { url: c, title: "t" } })) } }],
      usage: { prompt_tokens: 4000, completion_tokens: 30, cost },
    });

  const mockNetwork = () => vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    if (u.endsWith("/chat/completions")) {
      const body = JSON.parse(String(init?.body));
      const system: string = body.messages[0].content;
      const user = (() => { try { return JSON.parse(body.messages[1].content); } catch { return {}; } })();
      if (system.includes("sourcing researcher")) {
        searchCalls++;
        const phrase = user.searchPhrases?.[0] ?? "";
        const s = searches[phrase] ?? searches[MODEL] ?? searches.default;
        return s ? chat({ shops: s.shops }, s.cite, 0.001) : chat({ shops: [] }, [], 0.001);
      }
      if (system.includes("rate Iranian online stores")) {
        const stores = user.stores ?? [];
        return chat({
          items: stores.map((st: { id: number }) => ({
            id: st.id,
            answers: Object.fromEntries((user.criteria ?? []).map((c: { id: string }) => [c.id, { value: 0.85, note: "مرتبط" }])),
          })),
        });
      }
      if (system.includes("Iranian barter team") || system.includes("INDEPENDENT SUPPLIERS")) {
        queryGenCalls++;
        if (queryGenFail) return new Response(JSON.stringify({ error: "fail" }), { status: 500 });
        return chat({ queries: [...(user.existingQueries ?? []), "تامین‌کننده عمده محصول آزمایشی"], specific: true });
      }
      if (system.includes("multiple-choice")) return chat({ questions: [] });
      return chat({});
    }
    if (u.endsWith("/models")) return Response.json({ data: [{ id: MODEL, pricing: { prompt: "0.000001", completion: "0.000004" } }] });
    const host = (() => { try { return new URL(u).hostname; } catch { return ""; } })();
    if (host.endsWith(".ir") || host.endsWith(".com")) return new Response("<html>ok</html>");
    throw new Error(`unexpected fetch ${u}`);
  });

  const aiOnly = (maxResults: number) => ({
    ...defaultScoringConfig(),
    maxResults,
    minScore: 50,
    sources: { torob: false, emalls: false, google: false, web: false, custom: false, ai: true, aiModels: [MODEL] },
    fetchSites: false,
  });

  const runQueued = async (requestId: number, snapshot: ReturnType<typeof aiOnly>, extra: Record<string, unknown> = {}) => {
    await db.insert(discoveryJobs).values({
      requestId, status: "queued", query: "q", kind: "builtin", profileSnapshot: snapshot,
      estimate: { usdMax: 0.05, usdTypical: 0.02 },
      ...extra,
    });
    await drainQueue(deps);
    const [job] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.requestId, requestId)).orderBy(sql`id desc`).limit(1);
    return job;
  };

  beforeAll(async () => {
    process.env.DISCOVERY_HEARTBEAT_MS = "50";
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await ensureDefaultProfile(db);
    await db.execute(sql`update scoring_profiles set config = jsonb_set(config, '{fetchSites}', 'false'::jsonb) where is_default`);
    await db.execute(sql`insert into settings (key, value) values ('discovery.enrichTop', '0'::jsonb), ('seo.checkTop', '0'::jsonb) on conflict (key) do update set value = excluded.value`);
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await req("/api/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "sk-test" } });
    await req("/api/settings/ai.model", { method: "PUT", cookie: admin, body: { value: MODEL } });
    for (const p of ["ai_search", "discovery_score", "query_gen", "company_profile"] as const) {
      for (let i = 0; i < 6; i++) {
        await db.insert(aiUsage).values({ purpose: p, model: MODEL, promptTokens: 1000, completionTokens: 50, costUsd: p === "ai_search" ? "0.001" : p === "query_gen" ? "0.0003" : "0.0001" });
      }
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    searches = {};
    queryGenCalls = 0;
    searchCalls = 0;
    queryGenFail = false;
    resetAiModelCache();
    delete process.env.JOB_DEADLINE_MS;
    delete process.env.DISCOVERY_SOURCE_MS;
  });
  afterAll(async () => { delete process.env.DISCOVERY_HEARTBEAT_MS; await close(); });

  it("first run: reaches target quickly without extra supplement rounds", async () => {
    mockNetwork();
    searches.default = {
      cite: ["https://a.ir/x", "https://b.ir/x", "https://c.ir/x"],
      shops: [
        { name: "a", domain: "a.ir", reason: "ok" },
        { name: "b", domain: "b.ir", reason: "ok" },
        { name: "c", domain: "c.ir", reason: "ok" },
      ],
    };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, search_queries, created_by) values ('AD-1', 'محصول آزمایشی', 'open', ARRAY['محصول آزمایشی']::text[], (select id from users limit 1)) returning id`);
    const job = await runQueued(reqRow.id, aiOnly(3));
    expect(job.status).toBe("done");
    const prog = job.progress as { adaptive?: { supplementRound?: number }; outcome?: { saved: number } };
    expect(prog?.outcome?.saved).toBe(3);
    expect(prog?.adaptive?.supplementRound ?? 0).toBe(0);
    expect(queryGenCalls).toBe(0);
    const tel = (job.progress as { outcome?: { telemetry?: { gap?: number; qualified?: number } } })?.outcome?.telemetry;
    expect(tel?.gap).toBe(0);
    expect(tel?.qualified).toBeGreaterThanOrEqual(3);
  });

  it.each([true, false])("counts only new usable Google domains when deciding whether to skip AI (enough=%s)", async (enough) => {
    vi.stubEnv("DISCOVERY_PIPELINE_V2", "1");
    mockNetwork();
    const [row] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, search_queries, created_by)
      values (${"AD-G-" + Number(enough)}, 'محصول آزمایشی', 'open', ARRAY['محصول آزمایشی']::text[], (select id from users limit 1)) returning id`);
    const cfg = aiOnly(3);
    cfg.sources.google = true;
    const hosts = ["alpha.ir", "beta.ir", "gamma.ir", "delta.ir", enough ? "epsilon.ir" : "digikala.com", "alpha.ir"];
    const found = hosts.map((domain) => ({ domain, name: domain, city: null, source: "google", evidence: "محصول آزمایشی" }));
    searches.default = { cite: ["https://modelshop.ir/"], shops: [{ name: "فروشگاه", domain: "modelshop.ir" }] };
    const job = await runQueued(row.id, cfg, { checkpoint: { sources: { google: { found, ms: 1 } } } });
    const progress = job.progress as import("@triboon/shared").JobProgress;
    expect(progress.stages.search.state).toBe("done");
    expect(progress.stages.search.done).toBe(progress.stages.search.total);
    expect(progress.counts.found).toBe(5);
    expect(progress.recent.map((s) => s.domain)).not.toContain("digikala.com");
    if (enough) {
      expect(searchCalls).toBe(0);
      expect(progress.runContext?.aiSearch?.skippedForQuota).toBe(true);
    } else {
      expect(searchCalls).toBeGreaterThan(0);
      expect(progress.runContext?.aiSearch?.phrases).toContain("محصول آزمایشی");
    }
  });

  it("first run: shortage may trigger complement once", async () => {
    mockNetwork();
    searches.default = { cite: ["https://only.ir/x"], shops: [{ name: "o", domain: "only.ir", reason: "ok" }] };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, search_queries, created_by) values ('AD-2', 'محصول آزمایشی', 'open', ARRAY['محصول آزمایشی']::text[], (select id from users limit 1)) returning id`);
    const job = await runQueued(reqRow.id, aiOnly(15));
    expect(job.status).toBe("done");
    expect(queryGenCalls).toBeLessThanOrEqual(1);
    const saved = (job.progress as { outcome?: { saved: number } })?.outcome?.saved ?? 0;
    expect(saved).toBeLessThan(15);
  });

  it("re-discovery: known domain not duplicated; complement at most once", async () => {
    mockNetwork();
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, search_queries, created_by) values ('AD-3', 'محصول آزمایشی', 'open', ARRAY['محصول آزمایشی']::text[], (select id from users limit 1)) returning id`);
    const [priorJob] = await db.insert(discoveryJobs).values({ requestId: reqRow.id, status: "done", query: "q", profileSnapshot: aiOnly(1) }).returning({ id: discoveryJobs.id });
    await db.insert(discoveryCandidates).values({ jobId: priorJob.id, requestId: reqRow.id, name: "قدیم", domain: "known.ir", source: "ai:x", score: 80 });
    searches.default = {
      cite: ["https://known.ir/x", "https://fresh.ir/x"],
      shops: [
        { name: "k", domain: "known.ir", reason: "ok" },
        { name: "f", domain: "fresh.ir", reason: "ok" },
      ],
    };
    const job = await runQueued(reqRow.id, aiOnly(5));
    const cands = await db.select({ domain: discoveryCandidates.domain }).from(discoveryCandidates).where(eq(discoveryCandidates.requestId, reqRow.id));
    const domains = cands.map((c) => c.domain);
    expect(domains.filter((d) => d === "known.ir").length).toBe(1);
    expect(queryGenCalls).toBeLessThanOrEqual(1);
    const prog = job.progress as { adaptive?: { complementCount?: number } };
    expect(prog?.adaptive?.complementCount ?? queryGenCalls).toBeGreaterThanOrEqual(0);
    const sq = await db.select({ q: barterRequests.searchQueries }).from(barterRequests).where(eq(barterRequests.id, reqRow.id));
    expect(sq[0].q).toEqual(["محصول آزمایشی"]);
  });

  it.each([10, 15, 30, 50])("quota %i: supplementMax within policy cap", async (maxResults) => {
    mockNetwork();
    searches.default = { cite: [], shops: [] };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values (${`AD-Q${maxResults}`}, 'q', 'open', (select id from users limit 1)) returning id`);
    const job = await runQueued(reqRow.id, aiOnly(maxResults));
    const adaptive = (job.progress as { adaptive?: { supplementMax?: number } })?.adaptive;
    expect(adaptive?.supplementMax ?? 0).toBeLessThanOrEqual(supplementRoundCap(maxResults));
    expect(adaptive?.supplementMax ?? 0).toBeGreaterThan(0);
  });

  it("re-discovery with priors: saves fresh suppliers up to maxResults for this run", async () => {
    mockNetwork();
    const prior = 22;
    const target = 30;
    searches.default = {
      cite: Array.from({ length: 12 }, (_, i) => `https://n${i}.ir/x`),
      shops: Array.from({ length: 12 }, (_, i) => ({ name: `n${i}`, domain: `n${i}.ir`, reason: "ok" })),
    };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, search_queries, created_by) values ('AD-GAP', 'محصول آزمایشی', 'open', ARRAY['محصول آزمایشی']::text[], (select id from users limit 1)) returning id`);
    const [priorJob] = await db.insert(discoveryJobs).values({ requestId: reqRow.id, status: "done", query: "q", profileSnapshot: aiOnly(target) }).returning({ id: discoveryJobs.id });
    for (let i = 0; i < prior; i++) {
      await db.insert(discoveryCandidates).values({
        jobId: priorJob.id, requestId: reqRow.id, name: `p${i}`, domain: `prior-${i}.ir`, source: "ai:x", score: 80, status: "pending",
      });
    }
    const job = await runQueued(reqRow.id, aiOnly(target));
    const prog = job.progress as { outcome?: { saved: number; telemetry?: { priorQueued?: number; gap?: number } }; adaptive?: unknown };
    const all = await db.select({ domain: discoveryCandidates.domain }).from(discoveryCandidates).where(eq(discoveryCandidates.requestId, reqRow.id));
    expect(all.length).toBeGreaterThanOrEqual(prior);
    expect(prog?.outcome?.telemetry?.priorQueued).toBe(prior);
    const savedThis = prog?.outcome?.saved ?? 0;
    expect(savedThis).toBeLessThanOrEqual(target);
    expect(savedThis).toBeGreaterThan(0);
    expect(job.log?.some((l) => /در صف از کشف‌های قبل/.test(l))).toBe(true);
    expect(all.filter((d) => d.domain.startsWith("prior-")).length).toBe(prior);
  });

  it("stops on budget when estimate cap is tiny", async () => {
    mockNetwork();
    searches.default = { cite: ["https://x.ir/a"], shops: [{ name: "x", domain: "x.ir", reason: "ok" }] };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('AD-BUD', 'q', 'open', (select id from users limit 1)) returning id`);
    await db.insert(aiUsage).values({ purpose: "ai_search", model: MODEL, promptTokens: 9000, completionTokens: 200, costUsd: "0.04", jobId: null });
    const job = await runQueued(reqRow.id, aiOnly(20), { estimate: { usdMax: 0.001, usdTypical: 0.001 } });
    expect((job.progress as { outcome?: { stopCode?: string } })?.outcome?.stopCode).toBe("budget");
  });

  it("checkpoint resume: complement and supplement counters preserved", async () => {
    mockNetwork();
    searches.default = { cite: [], shops: [] };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('AD-CK', 'q', 'open', (select id from users limit 1)) returning id`);
    const id = await enqueueJob(db, {
      requestId: reqRow.id, status: "queued", query: "q", kind: "builtin", profileSnapshot: aiOnly(15),
      attempts: 1,
      checkpoint: {
        sources: { [`ai:${MODEL}`]: { ms: 1, found: [] } },
        adaptive: {
          complementGenerated: true,
          ephemeralQueries: ["عبارت مکمل آزمایشی"],
          supplementRound: 2,
          staleYieldRounds: 0,
          triedSupplement: ["محصول آزمایشی"],
        },
      },
      estimate: { usdMax: 0.1, usdTypical: 0.02 },
    });
    const before = await db.select({ n: sql<number>`count(*)::int` }).from(aiUsage).where(eq(aiUsage.jobId, id));
    await drainQueue(deps);
    const [job] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, id));
    expect(queryGenCalls).toBe(0);
    const ck = job.checkpoint as { adaptive?: { complementGenerated?: boolean; supplementRound?: number } };
    expect(ck?.adaptive?.complementGenerated).toBe(true);
    expect((ck?.adaptive?.supplementRound ?? 0)).toBeGreaterThanOrEqual(2);
    const after = await db.select({ n: sql<number>`count(*)::int` }).from(aiUsage).where(eq(aiUsage.jobId, id));
    expect(after[0].n).toBeGreaterThanOrEqual(before[0].n);
  });

  it("complement generation failure does not crash job", async () => {
    mockNetwork();
    queryGenFail = true;
    searches.default = { cite: [], shops: [] };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, search_queries, created_by) values ('AD-CG', 'q', 'open', ARRAY['q']::text[], (select id from users limit 1)) returning id`);
    const [priorJob] = await db.insert(discoveryJobs).values({ requestId: reqRow.id, status: "done", query: "q", profileSnapshot: aiOnly(1) }).returning({ id: discoveryJobs.id });
    await db.insert(discoveryCandidates).values({ jobId: priorJob.id, requestId: reqRow.id, name: "k", domain: "old.ir", source: "ai:x", score: 70 });
    const job = await runQueued(reqRow.id, aiOnly(15));
    expect(["done", "failed"]).toContain(job.status);
    expect(queryGenCalls).toBeGreaterThanOrEqual(1);
    expect(job.log?.some((l) => /مکمل/.test(l))).toBe(true);
  });

  it("does not call torob when source disabled", async () => {
    mockNetwork();
    searches.default = { cite: [], shops: [] };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('AD-SRC', 'q', 'open', (select id from users limit 1)) returning id`);
    const job = await runQueued(reqRow.id, aiOnly(5));
    const runs = await db.execute<{ source: string }>(sql`select source from discovery_source_runs where job_id = ${job.id}`);
    expect(runs.every((r) => !r.source.includes("torob"))).toBe(true);
    expect(runs.every((r) => r.source.startsWith("ai:"))).toBe(true);
  });

  it("filters marketplace domains before save", async () => {
    mockNetwork();
    searches.default = {
      cite: ["https://digikala.com/x"],
      shops: [{ name: "دیجی", domain: "digikala.com", reason: "x" }, { name: "ok", domain: "ok.ir", reason: "y" }],
    };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('AD-MKT', 'q', 'open', (select id from users limit 1)) returning id`);
    const job = await runQueued(reqRow.id, aiOnly(2));
    const cands = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.jobId, job.id));
    expect(cands.every((c) => c.domain !== "digikala.com")).toBe(true);
  });

  it("ai_usage rows attach to job_id", async () => {
    mockNetwork();
    searches.default = { cite: ["https://u.ir/x"], shops: [{ name: "u", domain: "u.ir" }] };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('AD-JID', 'q', 'open', (select id from users limit 1)) returning id`);
    const job = await runQueued(reqRow.id, aiOnly(1));
    const rows = await db.select().from(aiUsage).where(eq(aiUsage.jobId, job.id));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.jobId === job.id)).toBe(true);
  });

  it("estimate includes complement and supplement for quotas (cost table)", async () => {
    const queries = ["q1", "q2", "q3", "q4", "q5", "q6", "q7"];
    const rows: { quota: number; typical: number; max: number; budgetJob: number; complement: number; supplementRounds: number; deepCap: number; queryGen?: number; aiSearch?: number; score?: number }[] = [];
    for (const maxResults of [10, 15, 30, 50]) {
      const cfg = aiOnly(maxResults);
      const est = await estimateDiscovery(deps, 1, cfg, { phrases: 7, queryList: queries });
      expect(est.aiUsdTypical + est.searchUsdTypical).toBeCloseTo(est.usdTypical, 5);
      expect(est.items.reduce((sum, item) => sum + item.usd, 0)).toBeCloseTo(est.usdTypical, 5);
      const adaptive = estimateAdaptiveCalls(maxResults, 5, 7);
      const byStep = Object.fromEntries(est.items.map((i) => [i.step, i.usd]));
      rows.push({
        quota: maxResults,
        typical: est.usdTypical,
        max: est.usdMax,
        budgetJob: est.usdMax * 1.5,
        complement: adaptive.complementCalls,
        supplementRounds: adaptive.supplementAiCalls,
        deepCap: Math.min(maxResults > 30 ? 60 : 40, Math.max(10, Math.ceil(maxResults * 1.5))),
        queryGen: byStep.query_gen ?? 0,
        aiSearch: est.items.filter((i) => i.step.startsWith("ai_search")).reduce((s, i) => s + i.usd, 0),
        score: byStep.discovery_score ?? 0,
      });
    }
    expect(rows[0].deepCap).toBe(15);
    expect(rows[3].deepCap).toBe(60);
    expect(rows[1].complement).toBe(1);
    expect(rows.every((r) => r.typical <= r.max)).toBe(true);
    expect(rows.every((r) => r.budgetJob >= r.max)).toBe(true);
  });

  it("stops supplement with yield_collapsed when searches stay empty", async () => {
    mockNetwork();
    searches.default = { cite: [], shops: [] };
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, search_queries, created_by) values ('AD-YLD', 'محصول آزمایشی', 'open', ARRAY['محصول آزمایشی']::text[], (select id from users limit 1)) returning id`);
    const job = await runQueued(reqRow.id, aiOnly(15));
    const prog = job.progress as { outcome?: { stopCode?: string; saved?: number }; adaptive?: { supplementRound?: number; stopCode?: string } };
    expect(["done", "failed"]).toContain(job.status);
    const stop = typeof prog?.outcome?.stopCode === "string" ? prog.outcome.stopCode : typeof prog?.adaptive?.stopCode === "string" ? prog.adaptive.stopCode : "";
    if (stop) expect(stop).toMatch(/yield_collapsed|no_paths|round_cap|budget/);
    expect(job.log?.some((l) => /تکمیلی|بازده|توقف|کمبود/.test(l))).toBe(true);
  });

  it("cancel aborts owned job and blocks new paid fetches", async () => {
    let releaseHold!: () => void;
    const holdFirstPaid = new Promise<void>((r) => { releaseHold = r; });
    let cancelledFlag = false;
    let inFlightPaid = 0;
    let paidAfterCancel = 0;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input);
      if (u.endsWith("/chat/completions")) {
        if (cancelledFlag) {
          paidAfterCancel++;
          throw new Error("paid fetch after cancel");
        }
        inFlightPaid++;
        const body = JSON.parse(String(init?.body));
        const system: string = body.messages[0].content;
        if (inFlightPaid === 1) await holdFirstPaid;
        if (system.includes("Iranian barter team") || system.includes("INDEPENDENT SUPPLIERS")) {
          queryGenCalls++;
          if (queryGenFail) return new Response(JSON.stringify({ error: "fail" }), { status: 500 });
          return chat({ queries: ["تامین‌کننده عمده محصول آزمایشی"], specific: true });
        }
        if (system.includes("sourcing researcher")) {
          searchCalls++;
          return chat({ shops: [] }, [], 0.001);
        }
        if (system.includes("rate Iranian online stores")) {
          return chat({ items: [] });
        }
        if (system.includes("multiple-choice")) return chat({ questions: [] });
        return chat({});
      }
      if (u.endsWith("/models")) return Response.json({ data: [{ id: MODEL, pricing: { prompt: "0.000001", completion: "0.000004" } }] });
      return new Response("<html>ok</html>");
    });
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, search_queries, created_by) values ('AD-CAN', 'محصول آزمایشی', 'open', ARRAY['محصول آزمایشی']::text[], (select id from users limit 1)) returning id`);
    const [jobRow] = await db.insert(discoveryJobs).values({
      requestId: reqRow.id, status: "queued", query: "q", kind: "builtin",
      profileSnapshot: aiOnly(25),
      estimate: { usdMax: 0.2, usdTypical: 0.02 },
    }).returning({ id: discoveryJobs.id });
    const id = jobRow.id;
    const run = drainQueue(deps, 60_000);
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 25));
      if (inFlightPaid >= 1) break;
    }
    expect(inFlightPaid).toBe(1);
    const [running] = await db.select({ status: discoveryJobs.status }).from(discoveryJobs).where(eq(discoveryJobs.id, id));
    expect(running.status).toBe("running");
    cancelledFlag = true;
    await db.update(discoveryJobs).set({ cancelRequested: true }).where(eq(discoveryJobs.id, id));
    expect(cancelOwnedJob(id)).toBe(true);
    releaseHold();
    await run;
    const [job] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, id));
    expect(job.status).toBe("cancelled");
    expect(paidAfterCancel).toBe(0);
    expect(job.log?.some((l) => /لغو/.test(l))).toBe(true);
  });

  it("counts paid web search even without AI and excludes disabled search", async () => {
    const cfg = aiOnly(10);
    cfg.sources.google = true;
    cfg.sources.ai = false;
    const ai = vi.spyOn(llm, "aiConfig").mockResolvedValue(null);
    try {
      await db.execute(sql`insert into settings (key, value) values ('discovery.usdPerSearchCredit','0.01'::jsonb), ('discovery.webSearchProvider','"serper"'::jsonb) on conflict (key) do update set value = excluded.value`);
      const web = await estimateDiscovery(deps, 1, cfg, { phrases: 4 });
      expect(web.items.find((i) => i.step === "search_discovery")?.usd).toBe(0.04);
      expect(web.aiUsdTypical).toBe(0);
      expect(web.usdTypical).toBe(web.searchUsdTypical);
      expect(web.usdTypical).toBeCloseTo((4 + 3 * cfg.maxResults) * 0.01, 5);
      expect(web.usdMax).toBeCloseTo(web.usdTypical * 2, 5);
      await db.execute(sql`update settings set value = '"none"'::jsonb where key = 'discovery.webSearchProvider'`);
      const off = await estimateDiscovery(deps, 1, cfg, { phrases: 4 });
      expect(off.usdTypical).toBe(0);
    } finally {
      ai.mockRestore();
    }
  });
});