/**
 * فاز ۶: تکمیل کسری، گزارش job، کنترل هم‌زمانی — PostgreSQL ایزوله + fetch mock.
 */
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { defaultScoringConfig } from "@triboon/shared";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { aiUsage, discoveryCandidates, discoveryJobs } from "../db/schema";
import { resetAiModelCache } from "./aisearch";
import { countQuotaDiscoveryCandidates } from "./known";
import { drainQueue } from "./runner";
import { ensureDefaultProfile } from "../scoring/profiles";
import { useFetchTransportForTests } from "../lib/safe-fetch";
import { loadNeed } from "../scoring/need";

useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;

type Search = { shops: { name: string; domain: string; reason?: string }[]; cite: string[] };

describe.skipIf(!url)("discovery shortage fill-gap API", () => {
  const { db, close } = createDb(url!);
  const secretKey = randomBytes(32);
  const deps = { db, secretKey, secureCookies: false };
  const { app } = createServer(deps);
  let admin = "";
  let requestId = 0;
  let requestIdB = 0;

  const call = async (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api/discovery${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

  let searches: Record<string, Search> = {};
  const MODEL = "a/model-a";
  const chat = (content: unknown, citations: string[] = [], cost = 0.001) =>
    Response.json({
      model: MODEL,
      choices: [{
        message: {
          content: JSON.stringify(content),
          annotations: citations.map((c) => ({ type: "url_citation", url_citation: { url: c, title: "t" } })),
        },
      }],
      usage: { prompt_tokens: 4000, completion_tokens: 30, cost },
    });

  const mockNetwork = () => vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    if (u.endsWith("/chat/completions")) {
      const body = JSON.parse(String(init?.body));
      const system: string = body.messages[0].content;
      const user = (() => { try { return JSON.parse(body.messages[1].content); } catch { return {}; } })();
      if (system.includes("sourcing researcher")) {
        const phrase = user.searchPhrases?.[0] ?? "";
        const s = searches[phrase] ?? searches[MODEL] ?? searches.default;
        return s ? chat({ shops: s.shops }, s.cite, 0.001) : chat({ shops: [] }, [], 0.001);
      }
      if (system.includes("rate Iranian online stores")) {
        const stores = user.stores ?? [];
        return chat({
          items: stores.map((st: { id: number }) => ({
            id: st.id,
            answers: Object.fromEntries((user.criteria ?? []).map((c: { id: string }) => [c.id, { value: 0.85, note: "ok" }])),
          })),
        });
      }
      if (system.includes("Iranian barter team") || system.includes("INDEPENDENT SUPPLIERS")) {
        return chat({ queries: [...(user.existingQueries ?? []), "تامین عمده"], specific: true });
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

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await ensureDefaultProfile(db);
    const login = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin-pass-123" }),
    });
    admin = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    await app.request("/api/settings/ai.openrouterApiKey", { method: "PUT", headers: { "content-type": "application/json", cookie: admin }, body: JSON.stringify({ value: "sk-test" }) });
    await app.request("/api/settings/ai.model", { method: "PUT", headers: { "content-type": "application/json", cookie: admin }, body: JSON.stringify({ value: MODEL }) });
    for (const p of ["ai_search", "discovery_score", "query_gen", "company_profile"] as const) {
      for (let i = 0; i < 4; i++) {
        await db.insert(aiUsage).values({ purpose: p, model: MODEL, promptTokens: 1000, completionTokens: 50, costUsd: "0.001" });
      }
    }
    const [req] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, search_queries, created_by) values ('SHORT-1', 'تست کسری', 'open', ARRAY['تست کسری']::text[], (select id from users limit 1)) returning id`);
    requestId = req.id;
    const [reqB] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('SHORT-2', 'نیاز دیگر', 'open', (select id from users limit 1)) returning id`);
    requestIdB = reqB.id;
  });

  beforeEach(async () => {
    await db.execute(sql`delete from discovery_candidates where request_id = ${requestId} or request_id = ${requestIdB}`);
    await db.execute(sql`delete from discovery_jobs where request_id = ${requestId} or request_id = ${requestIdB}`);
  });

  afterEach(() => { vi.unstubAllGlobals(); searches = {}; resetAiModelCache(); });
  afterAll(async () => { await close(); });

  it("report endpoint returns job telemetry without live quota mix-in", async () => {
    const snap = { ...defaultScoringConfig(), maxResults: 30 };
    const [job] = await db.insert(discoveryJobs).values({
      requestId,
      status: "done",
      query: "q",
      profileSnapshot: snap,
      progress: {
        outcome: {
          requested: 30,
          saved: 4,
          shortageReason: "تست",
          stopCode: "round_cap",
          telemetry: { gap: 8, priorQueued: 18, savedThisRun: 4, uniqueDomains: 5, rawHits: 5, qualified: 4, reject: { marketplace: 0, foreign: 0, priorCandidate: 0, dncOrPipeline: 0, profileExcluded: 0, lowScore: 0, hardReject: 0, saveConflict: 0 }, searchPhrasesMain: 1, searchPhrasesSupplement: 0, searchPagesExtra: 0 },
        },
        stages: {},
        counts: {},
        recent: [],
        top: [],
        costUsd: 0,
        startedAt: Date.now(),
        updatedAt: Date.now(),
      } as never,
    }).returning();
    for (let i = 0; i < 22; i++) {
      await db.insert(discoveryCandidates).values({
        requestId,
        jobId: job.id,
        name: `n${i}`,
        domain: `d${i}.ir`,
        status: "pending",
        score: 60,
        source: "ai:test",
      });
    }
    const res = await call(`/jobs/${job.id}/report`, { cookie: admin });
    expect(res.status).toBe(200);
    const body = await res.json() as { job: { progress: { outcome: { telemetry: { gap: number } } } }; quotaQueued?: number };
    expect(body.quotaQueued).toBeUndefined();
    expect(body.job.progress.outcome.telemetry.gap).toBe(8);
    expect(await countQuotaDiscoveryCandidates(db, requestId)).toBe(22);
  });

  it("continueFromJobId rejects when quota already full", async () => {
    const need = await loadNeed(db, requestId);
    const snap = { ...defaultScoringConfig(), maxResults: 10 };
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", profileSnapshot: snap, checkpoint: { needSnapshot: need } }).returning();
    for (let i = 0; i < 10; i++) {
      await db.insert(discoveryCandidates).values({
        requestId, jobId: job.id, name: `x${i}`, domain: `full${i}.ir`, status: "pending", score: 70, source: "ai:t",
      });
    }
    expect(await countQuotaDiscoveryCandidates(db, requestId)).toBe(10);
    const res = await call("/start", {
      method: "POST",
      cookie: admin,
      body: { requestId, continueFromJobId: job.id },
    });
    expect(res.status).toBe(409);
  });

  it("concurrent start blocked while job running", async () => {
    const [run] = await db.insert(discoveryJobs).values({ requestId, status: "running", query: "q", profileSnapshot: defaultScoringConfig() }).returning();
    const res = await call("/start", { method: "POST", cookie: admin, body: { requestId, continueFromJobId: run.id } });
    expect(res.status).toBe(409);
    await db.update(discoveryJobs).set({ status: "cancelled" }).where(eq(discoveryJobs.id, run.id));
  });

  it("continueFromJobId on another request returns 404", async () => {
    const [job] = await db.insert(discoveryJobs).values({ requestId: requestIdB, status: "done", query: "q", profileSnapshot: aiOnly(30) }).returning();
    const res = await call("/start", { method: "POST", cookie: admin, body: { requestId, continueFromJobId: job.id } });
    expect(res.status).toBe(404);
  });

  it("blocks continue when job has no need snapshot", async () => {
    const snap = aiOnly(30);
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", profileSnapshot: snap }).returning();
    for (let i = 0; i < 5; i++) {
      await db.insert(discoveryCandidates).values({ requestId, jobId: job.id, name: `o${i}`, domain: `old${i}.ir`, status: "pending", score: 70, source: "ai:t" });
    }
    const res = await call("/start", { method: "POST", cookie: admin, body: { requestId, continueFromJobId: job.id } });
    expect(res.status).toBe(409);
    expect(await res.text()).toMatch(/snapshot نیاز/);
  });

  it("blocks continue when need snapshot diverges from live need", async () => {
    const need = await loadNeed(db, requestId);
    const snap = aiOnly(30);
    const [job] = await db.insert(discoveryJobs).values({
      requestId,
      status: "done",
      query: "q",
      profileSnapshot: snap,
      checkpoint: { needSnapshot: need },
      progress: { outcome: { requested: 30, saved: 2, telemetry: { gap: 20, priorQueued: 8, savedThisRun: 2, uniqueDomains: 1, rawHits: 1, qualified: 2, reject: { marketplace: 0, foreign: 0, priorCandidate: 0, dncOrPipeline: 0, profileExcluded: 0, lowScore: 0, hardReject: 0, saveConflict: 0 }, searchPhrasesMain: 1, searchPhrasesSupplement: 0, searchPagesExtra: 0 } } } as never,
    }).returning();
    for (let i = 0; i < 10; i++) {
      await db.insert(discoveryCandidates).values({ requestId, jobId: job.id, name: `a${i}`, domain: `a${i}.ir`, status: "pending", score: 70, source: "ai:t" });
    }
    await db.execute(sql`update barter_requests set title = 'عنوان کاملاً جدید' where id = ${requestId}`);
    const plan = await call(`/${requestId}/plan`, { method: "POST", cookie: admin, body: { continueFromJobId: job.id } });
    expect(plan.status).toBe(409);
    const text = await plan.text();
    expect(text).toMatch(/تغییر کرده/);
  });

  it("API fill-gap: 22/30 then continue saves remainder without duplicating priors", async () => {
    mockNetwork();
    const prior = 22;
    const target = 30;
    searches.default = {
      cite: Array.from({ length: 12 }, (_, i) => `https://gap${i}.ir/x`),
      shops: Array.from({ length: 12 }, (_, i) => ({ name: `g${i}`, domain: `gap${i}.ir`, reason: "ok" })),
    };
    const needSnap = await loadNeed(db, requestId);
    const [priorJob] = await db.insert(discoveryJobs).values({
      requestId,
      status: "done",
      query: "q",
      profileSnapshot: aiOnly(target),
      checkpoint: { needSnapshot: needSnap },
      progress: {
        outcome: {
          requested: target,
          saved: 3,
          stopCode: "round_cap",
          telemetry: { gap: 8, priorQueued: 19, savedThisRun: 3, uniqueDomains: 22, rawHits: 40, qualified: 22, reject: { marketplace: 0, foreign: 0, priorCandidate: 0, dncOrPipeline: 0, profileExcluded: 0, lowScore: 0, hardReject: 0, saveConflict: 0 }, searchPhrasesMain: 2, searchPhrasesSupplement: 0, searchPagesExtra: 0 },
        },
      } as never,
    }).returning({ id: discoveryJobs.id });
    for (let i = 0; i < prior; i++) {
      await db.insert(discoveryCandidates).values({
        requestId, jobId: priorJob.id, name: `p${i}`, domain: `prior-${i}.ir`, source: "ai:x", score: 80, status: "pending",
      });
    }
    const planRes = await call(`/${requestId}/plan`, { method: "POST", cookie: admin, body: { continueFromJobId: priorJob.id } });
    expect(planRes.status).toBe(200);
    const planBody = await planRes.json() as { continueUsesPriorSettings?: boolean; gapRemaining?: number };
    expect(planBody.continueUsesPriorSettings).toBe(true);
    expect(planBody.gapRemaining).toBe(8);

    const startRes = await call("/start", {
      method: "POST",
      cookie: admin,
      body: { requestId, continueFromJobId: priorJob.id },
    });
    expect(startRes.status).toBe(202);
    const { jobId } = await startRes.json() as { jobId: number };
    await drainQueue(deps);
    const [job2] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, jobId));
    expect(job2.status).toBe("done");
    const all = await db.select({ domain: discoveryCandidates.domain }).from(discoveryCandidates).where(eq(discoveryCandidates.requestId, requestId));
    expect(all.length).toBe(target);
    expect(await db.execute(sql`select domain from company_profiles where domain like 'gap%.ir'`)).toHaveLength(0);
    expect(all.filter((d) => d.domain.startsWith("prior-")).length).toBe(prior);
    const prog = job2.progress as { outcome?: { telemetry?: { priorQueued?: number } } };
    expect(prog?.outcome?.telemetry?.priorQueued).toBe(prior);

    const dupStart = await call("/start", { method: "POST", cookie: admin, body: { requestId, continueFromJobId: priorJob.id } });
    expect(dupStart.status).toBe(409);
  });
});