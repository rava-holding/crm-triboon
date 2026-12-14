/**
 * کشف هوشمند سراسری: plan → start → job.done با Mock Provider و DB تست؛ بدون هزینه واقعی.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import { and, desc, eq, sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { seedCatalog } from "../db/seed-catalog";
import { ensureDefaultProfile } from "../scoring/profiles";
import { companyProfiles, discoveryCandidates, discoveryJobs, seoChecks } from "../db/schema";
import { useFetchTransportForTests } from "../lib/safe-fetch";
import { clearSuggestCacheForTests, REQUEST_SUGGEST_SYSTEM } from "../catalog/suggest";
import { isSmartDiscoveryAnalysisMode } from "@triboon/shared";
import { ProgressTracker } from "./progress";
import { analyzeLinkingPage, clearSeoCache } from "../scoring/seo";

useFetchTransportForTests({ trustHost: () => true });

const url = process.env.TEST_DATABASE_URL;
vi.mock("node:dns/promises", async (orig) => ({
  ...(await orig<typeof import("node:dns/promises")>()),
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
}));

const SHOPS = Array.from({ length: 10 }, (_, i) => ({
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
          return chat({ shops: SHOPS }, 4500);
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

  afterAll(async () => { vi.unstubAllGlobals(); await close(); });

  it("smart: start through done — enrich all finalists, backlink, sort desc, no auto SEO hub", async () => {
    clearSuggestCacheForTests();
    enrichCalls = 0;
    companyCalls = 0;
    const progressSpy = vi.spyOn(ProgressTracker.prototype, "recordFinalized");
    const evidenceSpy = vi.spyOn(await import("../scoring/seo"), "attachSeoFacts");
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
    expect(publisherAttempts).toBeGreaterThan(saved);
    expect((state?.job as { progress: { stages: { seo: { outcome: string } } } }).progress.stages.seo.outcome).toBe("complete");
    expect(progressSpy.mock.calls.filter(([rows]) => rows.length).map(([rows]) => rows.length)).toEqual(Array(7).fill(1));
    expect(new Set(evidenceSpy.mock.calls.flatMap(([, items]) => items.map((it) => it.domain)))).toEqual(domains);
    expect(progressSpy.mock.invocationCallOrder.at(-1)).toBeLessThan(evidenceSpy.mock.invocationCallOrder[0]!);
    progressSpy.mockRestore();
    evidenceSpy.mockRestore();

    const rows = await db.select({ domain: discoveryCandidates.domain, facts: discoveryCandidates.facts }).from(discoveryCandidates).where(eq(discoveryCandidates.requestId, requestId));
    for (const row of rows) {
      const facts = row.facts as { seoAnalysis?: { status?: string; google?: unknown; analyzedAt?: string }; enrichment?: unknown; siteText?: string } | null;
      expect(facts?.seoAnalysis?.google).toBeFalsy();
      expect(facts?.seoAnalysis?.analyzedAt).toBeFalsy();
    }

    expect(companyCalls).toBeGreaterThanOrEqual(Math.min(saved, maxResults));
    expect(enrichCalls).toBeGreaterThan(0);

    const progress = (state?.job as { progress?: { outcome?: { stopCode?: string } }; cost?: { usd?: number } })?.progress;
    expect(progress).toBeTruthy();
    const costUsd = (state?.job as { cost?: { usd?: number } })?.cost?.usd;
    if (costUsd != null) expect(costUsd).toBeLessThan(5);
  }, 130_000);

  it("smart: ten finalists — company, contact, backlink and reportage persisted per row", async () => {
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
    const maxResults = 10;
    const { id: requestId } = await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "جعبه پیتزا ده‌تایی", kind: "goods" } })) as { id: number };

    const overrides = {
      maxResults,
      sources: { ai: true, aiModels: ["gpt-6-luna"], google: true, torob: false, emalls: false, web: false, custom: false },
      discoveryRun: { analysisMode: "smart" },
    };
    const plan = await json(await req(`/api/discovery/${requestId}/plan`, { method: "POST", cookie: admin, body: { overrides } }));
    const est = plan.estimate as { usdTypical?: number; usdMax?: number } | null;
    const cap = est?.usdMax ?? est?.usdTypical ?? 1;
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
    const jobId = (state?.job as { id?: number })?.id;
    const seoStep = (state?.job as { progress?: { steps?: Record<string, { status?: string; detail?: string }> } })?.progress?.steps?.seo;

    const candidates = (state?.candidates ?? []) as { domain: string; score: number; name?: string }[];
    expect(candidates.length).toBe(maxResults);
    expect(candidates.map((c) => c.score)).toEqual([...candidates.map((c) => c.score)].sort((a, b) => b - a));

    const evidenceReport: { domain: string; profile: boolean; contact: boolean; backlink: boolean; reportage: boolean }[] = [];
    for (const c of candidates) {
      const [prof] = await db.select().from(companyProfiles).where(eq(companyProfiles.domain, c.domain)).limit(1);
      expect(prof?.status).toBe("done");
      const hasContact = (prof?.phones?.length ?? 0) > 0 || (prof?.emails?.length ?? 0) > 0;
      expect(hasContact).toBe(true);
      expect(prof?.summary).toBeTruthy();
      expect(prof?.phones).toEqual(expect.arrayContaining(["02111112222", "02122223333", "09121234567"]));
      expect(prof?.phoneSources["02122223333"]).toMatch(/\/contact$/);
      expect(prof?.addresses[0]?.text).toBe("تهران، خیابان بهار، پلاک ۵");
      expect(prof?.socials.map((s) => s.platform)).toEqual(expect.arrayContaining(["telegram", "whatsapp", "bale"]));

      const [sk] = await db.select({ facts: seoChecks.facts }).from(seoChecks).where(eq(seoChecks.domain, c.domain)).limit(1);
      const seoFacts = sk?.facts as { referringHosts?: number; reportageHosts?: number; samples?: { type?: string }[] } | null | undefined;
      const [row] = await db.select({ facts: discoveryCandidates.facts }).from(discoveryCandidates)
        .where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.domain, c.domain))).limit(1);
      const facts = row?.facts as { seo?: { referringHosts?: number; reportageHosts?: number; samples?: unknown[] } } | null;
      const rawSeo = facts?.seo;
      const refHosts = seoFacts?.referringHosts ?? rawSeo?.referringHosts ?? 0;
      const repHosts = seoFacts?.reportageHosts ?? rawSeo?.reportageHosts ?? 0;
      const sampleCount = seoFacts?.samples?.length ?? rawSeo?.samples?.length ?? 0;
      expect(sk).toBeTruthy();
      expect(refHosts > 0 || sampleCount > 0, `backlink missing for ${c.domain}`).toBe(true);
      evidenceReport.push({
        domain: c.domain,
        profile: true,
        contact: hasContact,
        backlink: refHosts > 0 || sampleCount > 0,
        reportage: repHosts > 0 || (seoFacts?.samples ?? []).some((s) => s.type === "reportage"),
      });
    }

    expect(companyCalls).toBeGreaterThanOrEqual(maxResults);
    expect(serperCalls).toBeGreaterThan(0);
    const jobRow = await db.select({ costUsd: discoveryJobs.costUsd }).from(discoveryJobs)
      .where(eq(discoveryJobs.requestId, requestId)).orderBy(desc(discoveryJobs.id)).limit(1);
    const spent = Number(jobRow[0]?.costUsd ?? 0);
    expect(spent).toBeLessThanOrEqual(cap + 0.05);

    const outDir = join(process.cwd(), "../../e2e/release-gate");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "smart-ten-evidence.json"), JSON.stringify({
      requestId,
      jobId,
      maxResults,
      serperCalls,
      companyCalls,
      spent,
      cap,
      budgetOk: spent <= cap + 0.05,
      seoStep,
      evidenceReport,
    }, null, 2));
  }, 190_000);
});