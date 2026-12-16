/**
 * کشف هوشمند سراسری: plan → start → job.done با Mock Provider و DB تست؛ بدون هزینه واقعی.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { desc, eq, sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { seedCatalog } from "../db/seed-catalog";
import { ensureDefaultProfile } from "../scoring/profiles";
import { companyProfiles, discoveryCandidates, discoveryJobs, seoChecks } from "../db/schema";
import { useFetchTransportForTests } from "../lib/safe-fetch";
import { clearSuggestCacheForTests, REQUEST_SUGGEST_SYSTEM } from "../catalog/suggest";
import { defaultScoringConfig, makeCriterion, emptyJobProgress, isSmartDiscoveryAnalysisMode } from "@triboon/shared";
import { ProgressTracker } from "./progress";
import { analyzeLinkingPage, clearSeoCache } from "../scoring/seo";

useFetchTransportForTests({ trustHost: () => true });

const url = process.env.TEST_DATABASE_URL;
vi.mock("node:dns/promises", async (orig) => ({
  ...(await orig<typeof import("node:dns/promises")>()),
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
}));

const SHOPS = Array.from({ length: 100 }, (_, i) => ({
  name: `بسته‌بندی ${faShopLabel(i)}`,
  domain: `rg-smart-${String(i + 1).padStart(2, "0")}.ir`,
  city: "تهران",
  reason: "جعبه پیتزا",
}));

function faShopLabel(i: number) {
  return String(i + 1);
}

describe.skipIf(!url)("smart discovery full run (mock provider)", () => {
  let publisherAttempts = 0;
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
  const json = async (r: Response) => (await r.json()) as Record<string, unknown>;
  let admin = "";
  let enrichCalls = 0;
  let largeRun = false;
  let available = SHOPS;
  let companyCalls = 0;
  let serperCalls = 0;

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
    await put("discovery.scoringEngineV3", true);
    const created = await json(await req("/api/integrations/ai/providers", {
      method: "POST", cookie: admin,
      body: { name: "Starimg", baseUrl: "https://provider.example/v1", apiKey: "sk-mock", models: { main: "gpt-6-luna", search: "gpt-6-luna" }, webSearch: "tools", reasoningEffort: "high", usdPerMillion: 0.15 },
    }));
    expect((await req(`/api/integrations/ai/providers/${created.id as number}/activate`, { method: "POST", cookie: admin, body: {} })).status).toBe(200);

    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input);
      if (u.endsWith("/chat/completions")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const system = String(body.messages?.[0]?.content ?? "");
        const userRaw = String(body.messages?.[1]?.content ?? "");
        const user = (() => { try { return JSON.parse(userRaw); } catch { return {}; } })();
        const chat = (content: unknown, prompt = 200) => Response.json({
          model: body.model,
          choices: [{ message: { content: JSON.stringify(content) } }],
          usage: { prompt_tokens: prompt, completion_tokens: 80 },
        });
        if (system === REQUEST_SUGGEST_SYSTEM) {
          return chat({ products: [], categoryId: null, uncertain: false, reason: "جعبه", newProduct: { name: "جعبه پیتزا", categoryId: null }, newCategory: null });
        }
        if (system.includes("INDEPENDENT SUPPLIERS")) {
          return chat({ queries: ["جعبه پیتزا", "تولید جعبه پیتزا", "بسته بندی پیتزا", "کارخانه جعبه", "عمده جعبه", "پخش جعبه", "جعبه پیتزا تهران"], specific: true, reason: "عبارت" });
        }
        if (system.includes("sourcing researcher")) {
          enrichCalls++;
          const offset = largeRun ? ((enrichCalls - 1) % 6) * 9 : 0;
          return chat({ shops: available.slice(offset, offset + 10) }, 4500);
        }
        if (system.includes("company profile")) {
          companyCalls++;
          const dom = String(user.domain ?? user.url ?? "").replace(/^https?:\/\//, "").split("/")[0] || "shop.ir";
          return chat({ summary: `شرکت ${dom}`, activity: "بسته‌بندی", phones: ["021-11111111"], emails: [`info@${dom}`], socials: [] });
        }
        if (Array.isArray(user.stores)) {
          return chat({ items: user.stores.map((st: { id: number }) => ({ id: st.id, answers: Object.fromEntries((user.criteria ?? []).map((c: { id: string }) => [c.id, { value: 0.85, note: "ok" }])) })) });
        }
        return chat({ ok: true });
      }
      if (u.includes("serper.dev")) {
        serperCalls++;
        let target = SHOPS[0]!.domain;
        try {
          const body = JSON.parse(String(init?.body ?? "{}"));
          const q = String(body.q ?? "");
          if (!q.startsWith('"') || !q.includes("-site:rg-smart-")) return Response.json({ organic: [] });
          const quoted = q.match(/"([^"]+\.ir)"/i)?.[1];
          if (quoted) target = quoted;
          else {
            const hit = SHOPS.find((s) => q.includes(s.domain) || q.includes(s.name));
            if (hit) target = hit.domain;
          }
        } catch { /* ignore */ }
        const organic = [
          { link: `https://www.khabaronline.ir/news/article?to=${encodeURIComponent(target)}`, title: `لینک به ${target}` },
        ];
        if (target === "rg-smart-extra.ir") {
          organic.push({link:"https://www.khabaronline.ir/news/article?to=rg-smart-extra.ir&utm_source=news",title:"تکراری"});
          if (JSON.parse(String(init?.body)).page === 2)
            organic.push({link:"https://www.khabaronline.ir/news/second?to=rg-smart-extra.ir",title:"انتشار دوم"});
        }
        return Response.json({ organic });
      }
      if (u.startsWith("http")) {
        const pageUrl = new URL(u);
        const host = pageUrl.hostname;
        if (host.endsWith("khabaronline.ir")) {
          if (++publisherAttempts === 1) return new Response("temporary", { status: 503 });
          const target = pageUrl.searchParams.get("to") ?? SHOPS[0]!.domain;
          const article = `<html><body><p>رپورتاژ</p><a href="https://${target}/landing">خرید</a></body></html>`;
          return new Response(article, { headers: { "content-type": "text/html" } });
        }
        if (pageUrl.pathname === "/contact") {
          return new Response(
            '<p>نشانی:</p><p>تهران، خیابان بهار، پلاک ۵</p><p>۰۲۱-۲۲۲۲-۳۳۳۳</p>' +
            '<a href="https://t.me/brand">تلگرام</a><a href="https://ble.ir/brand">بله</a>' +
            '<a href="https://api.whatsapp.com/send?phone=989121234567&amp;text=Hi">واتساپ</a>',
            { headers: { "content-type": "text/html" } },
          );
        }
        return new Response(
          `<html><head><title>${host}</title></head><body><h1>جعبه پیتزا</h1><p>تلفن: 021-11112222</p><a href="mailto:info@${host}">info@${host}</a><a href="/contact">تماس</a><a href="/cat">cat</a></body></html>`,
          { headers: { "content-type": "text/html" } },
        );
      }
      throw new Error(`unexpected fetch ${u}`);
    });
  });

  afterAll(async () => {
    const { offpageAdmissionIdle } = await import("./offpage-worker");
    await vi.waitFor(() => expect(offpageAdmissionIdle(deps)).toBe(true));
    vi.unstubAllGlobals();
    await close();
  });

  it("smart: start through done — score with backlink evidence and no automatic company research, no auto SEO hub", async () => {
    clearSuggestCacheForTests();
    enrichCalls = 0;
    companyCalls = 0;
    const progressSpy = vi.spyOn(ProgressTracker.prototype, "recordFinalized");
    const seo = await import("../scoring/seo");
    const attach = seo.attachSeoFacts;

    const evidenceSpy = vi.spyOn(seo, "attachSeoFacts").mockImplementation(async (deps, items, signal, progress, meta) => {
      const result = await attach(deps, items, signal, progress, { ...meta, stageBudgetMs: 1 });
      return result;
    });
    const maxResults = 7;
    const { id: requestId } = await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "جعبه پیتزا عمده", kind: "goods" } })) as { id: number };

    const overrides = {
      maxResults,
      sources: { ai: true, aiModels: ["gpt-6-luna"], google: true, torob: false, emalls: false, web: false, custom: false },
      discoveryRun: { analysisMode: "smart" },
    };
    const plan = await json(await req(`/api/discovery/${requestId}/plan`, { method: "POST", cookie: admin, body: { overrides } }));
    expect(plan.analysisMode).toBe("smart");
    expect(isSmartDiscoveryAnalysisMode(plan.analysisMode as "smart")).toBe(true);
    expect(plan.needsConfirm === true || plan.estimate).toBeTruthy();

    const est = plan.estimate as { usdTypical?: number } | null;
    const started = await req("/api/discovery/start", {
      method: "POST", cookie: admin,
      body: { requestId, acceptedUsd: est?.usdTypical ?? 0, overrides },
    });
    expect(started.status).toBe(202);

    let state: Record<string, unknown> | null = null;
    for (let t = 0; t < 120_000; t += 150) {
      state = await json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
      const status = (state.job as { status?: string } | undefined)?.status;
      if (status && status !== "running" && status !== "queued") break;
      await new Promise((r) => setTimeout(r, 150));
    }
    expect((state?.job as { status?: string })?.status).toBe("done");
    const runMode = (state?.job as { extras?: { discoveryRun?: { analysisMode?: string } } })?.extras?.discoveryRun?.analysisMode;
    expect(runMode).toBe("smart");

    const candidates = (state?.candidates ?? []) as { domain: string; score: number; profile?: { status?: string; phones?: string[] }; seoAnalysis?: { analyzedAt?: string; google?: unknown }; facts?: Record<string, unknown> }[];
    const saved = candidates.length;
    expect(saved).toBeGreaterThan(0);
    expect(saved).toBeLessThanOrEqual(maxResults);

    const scores = candidates.map((c) => c.score ?? 0);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));

    const domains = new Set(candidates.map((c) => c.domain));
    expect(domains.size).toBe(saved);
    expect(saved).toBe(7);
    expect(await db.execute(sql`select * from offpage_tasks`)).toHaveLength(0);
    expect(publisherAttempts).toBeGreaterThan(saved);
    expect((state?.job as { progress: { stages: { seo: { outcome: string } } } }).progress.stages.seo.outcome).toBe("complete");
    expect(progressSpy.mock.calls.filter(([rows]) => rows.length).map(([rows]) => rows.length)).toEqual(Array(7).fill(1));
    expect(new Set(evidenceSpy.mock.calls.flatMap(([, items]) => items.map((it) => it.domain)))).toEqual(domains);
    expect(progressSpy.mock.invocationCallOrder[0]).toBeLessThan(evidenceSpy.mock.invocationCallOrder[0]!);
    progressSpy.mockRestore();
    evidenceSpy.mockRestore();

    const rows = await db.select({ domain: discoveryCandidates.domain, facts: discoveryCandidates.facts, breakdown: discoveryCandidates.breakdown }).from(discoveryCandidates).where(eq(discoveryCandidates.requestId, requestId));
    for (const row of rows) {
      const facts = row.facts as { seoAnalysis?: { status?: string; google?: unknown; analyzedAt?: string }; enrichment?: unknown; siteText?: string } | null;
      expect(row.facts).toHaveProperty("seo.referringHosts");
      expect(row.facts).toHaveProperty("seo.scan.status", "done");
      expect(row.facts).toHaveProperty("seo.coverage.partial", false);
      expect(row.breakdown).toContainEqual(expect.objectContaining({ kind: "seo_activity", value: expect.any(Number) }));
      expect(facts?.seoAnalysis?.google).toBeFalsy();
      expect(facts?.seoAnalysis?.analyzedAt).toBeFalsy();
    }

    expect(companyCalls).toBe(0);
    expect(enrichCalls).toBeGreaterThan(0);

    const progress = (state?.job as { progress?: { outcome?: { stopCode?: string } }; cost?: { usd?: number } })?.progress;
    expect(progress).toBeTruthy();
    const costUsd = (state?.job as { cost?: { usd?: number } })?.cost?.usd;
    if (costUsd != null) expect(costUsd).toBeLessThan(5);
  }, 130_000);

  it.each([20, 50])("smart: fifty finalists, manual research, then %i more unique sites", async (additional) => {
    clearSuggestCacheForTests();
    clearSeoCache();
    const probe = analyzeLinkingPage(
      `<html><body><p>رپورتاژ</p><a href="https://rg-smart-01.ir/landing">لینک</a></body></html>`,
      "https://www.khabaronline.ir/news/x",
      "rg-smart-01.ir",
      "لینک به rg-smart-01.ir",
    );
    expect(probe.linked).toBe(true);
    enrichCalls = 0;
    companyCalls = 0;
    serperCalls = 0;
    await db.execute(sql`delete from seo_checks`);
    await db.execute(sql`delete from company_profiles where domain like 'rg-smart-%'`);
    largeRun = true;
    available = SHOPS.slice(0, 50);
    const maxResults = 50;
    const { id: requestId } = await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "جعبه پیتزا برای رستوران", kind: "goods" } })) as { id: number };

    const overrides = {
      maxResults,
      sources: { ai: true, aiModels: ["gpt-6-luna"], google: true, torob: false, emalls: false, web: false, custom: false },
      discoveryRun: { analysisMode: "smart" },
    };
    const plan = await json(await req(`/api/discovery/${requestId}/plan`, { method: "POST", cookie: admin, body: { overrides } }));
    const est = plan.estimate as { usdTypical?: number; usdMax?: number } | null;
    expect(plan.resultCount).toBe(50);
    const steps = (plan.estimate as { items: { step: string }[] }).items.map(i => i.step);
    expect(steps).not.toContain("company_profile");
    expect(steps).toContain("search_discovery_backlink");
    const cap = est?.usdMax ?? est?.usdTypical ?? 1;
    const run = async () => {
      expect((await req("/api/discovery/start", {
        method: "POST", cookie: admin,
        body: { requestId, acceptedUsd: cap, overrides },
      })).status).toBe(202);

      let state: Record<string, unknown> | null = null;
      for (let t = 0; t < 180_000; t += 200) {
        state = await json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
        const status = (state.job as { status?: string } | undefined)?.status;
        if (status && status !== "running" && status !== "queued") break;
        await new Promise((r) => setTimeout(r, 200));
      }
      expect((state?.job as { status?: string })?.status).toBe("done");

      return state!;
    };
    const state = await run();
    const candidates = (state?.candidates ?? []) as { domain: string; score: number; name?: string }[];
    expect(candidates.length).toBe(maxResults);
    expect(new Set(candidates.map(c => c.domain)).size).toBe(maxResults);
    expect(candidates.map((c) => c.score)).toEqual([...candidates.map((c) => c.score)].sort((a, b) => b - a));

    expect(companyCalls).toBe(0);
    expect((await db.select().from(companyProfiles).where(sql`domain like 'rg-smart-%'`))).toHaveLength(0);
    expect(new Set((await db.select().from(seoChecks)).map(x => x.domain))).toEqual(new Set(candidates.map(x => x.domain)));
    const c = candidates[0]!;
    const startResearch = () => req("/api/discovery/profile", {
      method: "POST", cookie: admin, body: { requestId, domain: c.domain, name: c.name },
    });
    const results = await Promise.all([startResearch(), startResearch()]);
    expect(results.map(r => r.status)).toEqual([202, 202]);
    await vi.waitFor(async () => {
      const rows = await db.select().from(companyProfiles).where(sql`domain like 'rg-smart-%'`);
      expect(rows).toHaveLength(1);
      const prof = rows[0]!;
      expect(prof.domain).toBe(c.domain);
      expect(prof?.status).toBe("done");
      const hasContact = (prof?.phones?.length ?? 0) > 0 || (prof?.emails?.length ?? 0) > 0;
      expect(hasContact).toBe(true);
      expect(prof?.summary).toBeTruthy();
      expect(prof?.phones).toEqual(expect.arrayContaining(["02111112222", "02122223333", "09121234567"]));
      expect(prof?.phoneSources["02122223333"]).toMatch(/\/contact$/);
      expect(prof?.addresses[0]?.text).toBe("تهران، خیابان بهار، پلاک ۵");
      expect(prof?.socials.map((s) => s.platform)).toEqual(expect.arrayContaining(["telegram", "whatsapp", "bale"]));

    }, { timeout: 20_000 });
    expect(companyCalls).toBe(1);
    expect(new Set((await db.select().from(seoChecks)).map(x => x.domain))).toEqual(new Set(candidates.map(x => x.domain)));
    if (additional === 20) expect(serperCalls).toBeGreaterThan(0);
    const jobRow = await db.select({ costUsd: discoveryJobs.costUsd }).from(discoveryJobs)
      .where(eq(discoveryJobs.requestId, requestId)).orderBy(desc(discoveryJobs.id)).limit(1);
    const spent = Number(jobRow[0]?.costUsd ?? 0);
    expect(spent).toBeLessThanOrEqual(cap + 0.05);

    // Include a known domain on purpose. Only the new domains should reach the evidence pass.
    available = SHOPS.slice(49, 50 + additional);
    enrichCalls = 0;
    const spy = vi.spyOn(await import("../scoring/seo"), "attachSeoFacts");
    spy.mockClear();
    const again = await run();
    const domains = (again.candidates as { domain: string }[]).map(c => c.domain);
    const previous = new Set(candidates.map(c => c.domain));
    const fresh = domains.filter(domain => !previous.has(domain));
    expect(new Set(domains)).toEqual(new Set(SHOPS.slice(0, 50 + additional).map(s => s.domain)));
    expect(fresh).toHaveLength(additional);
    expect(spy.mock.calls.flatMap(([, items]) => items.map(it => it.domain)).sort()).toEqual(fresh.sort());
    spy.mockRestore();
    const job = again.job as { id: number; progress: { outcome: { telemetry: unknown } } };
    expect(job.progress.outcome.telemetry).toMatchObject({ priorQueued: 50, savedThisRun: additional, gap: 50 - additional });
    const resume = await req(`/api/discovery/${requestId}/plan`, {
      method: "POST", cookie: admin, body: { continueFromJobId: job.id },
    });
    if (additional === 50) expect(resume.status).toBe(409);
    else expect(await json(resume)).toMatchObject({ gapRemaining: 30, resultCount: 30 });
  }, 190_000);

  async function fixtureJob() {
    const { id } = await json(await req("/api/requests", {method:"POST",cookie:admin,
      body:{title:"مبلمان اداری",kind:"goods"}}));
    const [job] = await db.insert(discoveryJobs).values({requestId:Number(id),query:"مبلمان",status:"done"}).returning();
    return job;
  }

  it("requires confirmation and counts distinct publications from one host on deep review", async () => {
    const job = await fixtureJob();
    const [candidate] = await db.insert(discoveryCandidates).values({
      jobId:job.id,requestId:job.requestId,domain:"rg-smart-extra.ir",name:"نمونه",source:"google"
    }).returning();
    const path = `/api/discovery/${job.requestId}/candidates/${candidate.id}/offpage-review`;
    expect((await req(path,{method:"POST",cookie:admin,body:{deep:true}})).status).toBe(400);
    expect((await req(path,{method:"POST",cookie:admin,body:{deep:true,confirmed:true}})).status).toBe(202);
    await vi.waitFor(async () => {
      const [row] = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.id,candidate.id));
      expect(row.facts).toMatchObject({seo:{scan:{status:"done"},coverage:{deep:true},reportageHosts:1, referringHosts:1}});
      expect(row.facts).toHaveProperty("seo.samples.length",2);
    }, {timeout:10000});
  },15000);

  it("reconciles delayed scores, history and only changed saved cards after discovery ends", async () => {
    const job = await fixtureJob();
    const profileSnapshot = { ...defaultScoringConfig(), requireProductMatch:false,
      criteria:[makeCriterion("seo_activity", {weight:100})] };
    await db.update(discoveryJobs).set({profileSnapshot,progress:emptyJobProgress()}).where(eq(discoveryJobs.id,job.id));
    const [row] = await db.insert(discoveryCandidates).values({
      jobId:job.id, requestId:job.requestId, name:"سایت",domain:"late.ir", source:"google",status:"saved", score:65,
      facts:{name:"سایت",domain:"late.ir",seo:{scan:{status:"queued",deep:false}}}
    }).returning();
    const path = "/api/discovery/"+job.requestId+"/offpage-updates";
    const poll = async () => json(await req(path,{method:"POST",cookie:admin,body:{watching:[{id:row.id,state:"queued"}]}}));
    expect(await poll()).toEqual([]);
    const { kickOffpage, scheduleReview } = await import("./offpage-worker");
    const spy = vi.spyOn(await import("../scoring/seo"),"attachSeoFacts").mockImplementation(async (_,items) => {
      items[0].set({referringHosts:5,reportageHosts:2,followedHosts:5});
      return {total:1,ok:1,failed:[],cacheHits:0,noSearch:false,budgetSkipped:0,cancelled:0,withSignal:1};
    });
    try {
      await db.execute(sql`insert into offpage_tasks(candidate_id) values (${row.id})`);
      kickOffpage(deps);
      await vi.waitFor(async () => expect(await poll()).toMatchObject([{id:row.id,score:80,seoFacts:{scan:{status:"done"}}}]));
      expect(await scheduleReview(deps,row.id,false,true)).toBe(false);
      const report = await json(await req("/api/discovery/jobs/"+job.id+"/report",{cookie:admin}));
      expect(report).toMatchObject({job:{progress:{stages:{seo:{done:1,total:1,outcome:"complete"}}}}});
    } finally { spy.mockRestore(); }
  });

  it("drains 200 durable tasks with bounded concurrency, including an expired lease", async () => {
    const { kickOffpage, scheduleReview } = await import("./offpage-worker");
    const seo = await import("../scoring/seo");
    const job = await fixtureJob();
    const created = await db.insert(discoveryCandidates).values(Array.from({length:200}, (_,i) => ({
      jobId: job.id, requestId: job.requestId, name: "فروشگاه", domain: "load-"+i+".ir", source: "google",
    }))).returning({id:discoveryCandidates.id});
    let active = 0, peak = 0;
    const spy = vi.spyOn(seo,"attachSeoFacts").mockImplementation(async (_,items) => {
      active++;
      peak = Math.max(peak,active);
      await new Promise(resolve => setTimeout(resolve,10));
      items[0].set({ referringHosts: 0, reportageHosts: 0 });
      active--;
      return {total:1, ok:1, failed:[], cacheHits:0, noSearch:false, budgetSkipped:0,cancelled:0,withSignal:0};
    });
    try {
      await db.execute(sql`insert into offpage_tasks(candidate_id) select id from discovery_candidates where domain like 'load-%'`);
      await db.execute(sql`update offpage_tasks set lease=gen_random_uuid(),ready_at=now()-interval '1 minute' where candidate_id=${created[0].id}`);
      expect(await scheduleReview(deps,created[0].id,true)).toBe(false);
      for (let i=0;i<300;i++) {
        kickOffpage(deps);
        await new Promise(resolve => setTimeout(resolve,50));
        if (!(await db.execute(sql`select 1 from offpage_tasks limit 1`)).length) break;
      }
      expect(spy).toHaveBeenCalledTimes(200);
      expect(peak).toBeLessThanOrEqual(8);
      expect(peak).toBeGreaterThan(1);
      expect(await db.execute(sql`select id from discovery_candidates where domain like 'load-%' and facts#>>'{seo,scan,status}'='done'`)).toHaveLength(200);
    } finally { spy.mockRestore(); }
  },30000);
});
