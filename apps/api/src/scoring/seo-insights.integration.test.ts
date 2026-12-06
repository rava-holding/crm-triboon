import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { useFetchTransportForTests } from "../lib/safe-fetch";
import { barterRequests, discoveryCandidates, discoveryJobs, seoInsightKeywords, seoInsightReports } from "../db/schema";
import { parseInternalSeo, type SeoAnalysisReport } from "@triboon/shared";
import type { AppDeps } from "../context";
import { analyzeSeoInsights, attachSeoInsights, clearSeoInsightsCache } from "./seo-insights";

useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("seo insights integration", () => {
  const { db, close } = createDb(url!);
  let app: ReturnType<typeof createServer>["app"];
  let deps: AppDeps;
  let admin: string;
  let searchCalls = 0;

  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as Record<string, unknown>;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const secretKey = randomBytes(32);
    deps = { db, secretKey, secureCookies: false };
    ({ app } = createServer(deps));
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await req("/api/settings/discovery.webSearchProvider", { method: "PUT", cookie: admin, body: { value: "serper" } });
    await req("/api/settings/discovery.webSearchKey", { method: "PUT", cookie: admin, body: { value: "mock-key" } });
    await req("/api/settings/discovery.seoInsightsPhase1", { method: "PUT", cookie: admin, body: { value: true } });
    await req("/api/settings/seo.insightsTop", { method: "PUT", cookie: admin, body: { value: 2 } });
    await req("/api/settings/seo.insightsBudgetSec", { method: "PUT", cookie: admin, body: { value: 15 } });
  });

  afterAll(async () => { await close(); });

  const mockSearch = () => {
    searchCalls = 0;
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const u = String(input);
      if (u.includes("serper.dev/search")) {
        searchCalls++;
        return Response.json({ organic: [{ link: "https://other.ir/x", title: "x" }] });
      }
      return new Response("<html><head><title>فروشگاه آزما</title></head><body><h1>آزما</h1></body></html>", { headers: { "content-type": "text/html" } });
    });
  };

  it("persists HTML report 30d and skips second fetch analysis body", async () => {
    mockSearch();
    clearSeoInsightsCache();
  const html = "<html><head><title>فروشگاه آزما</title><meta name='description' content='d'></head><body><h1>آزما</h1></body></html>";
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue({ url: "https://azma.ir/", html, status: 200, fetchMs: 50 });
    const r1 = await analyzeSeoInsights(deps, { domain: "azma.ir", name: "آزما", siteText: "آزما فروش" });
    expect(r1.status).toBe("ok");
    expect(await db.select().from(seoInsightReports).where(sql`domain = 'azma.ir'`)).toHaveLength(1);
    const r2 = await analyzeSeoInsights(deps, { domain: "azma.ir", name: "آزما", siteText: "آزما فروش" });
    expect(r2.internal.title.value).toBe(r1.internal.title.value);
    vi.unstubAllGlobals();
  });

  it("caches keyword position 24h per provider and avoids duplicate search", async () => {
    mockSearch();
    clearSeoInsightsCache();
    const html = "<html><head><title>روغن پارس</title></head><body><h1>روغن</h1><p>روغن موتور پارس</p></body></html>";
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue({ url: "https://pars-oil.ir/", html, status: 200, fetchMs: 40 });
    await analyzeSeoInsights(deps, { domain: "pars-oil.ir", name: "روغن پارس", siteText: "روغن موتور" });
    const firstCalls = searchCalls;
    expect(firstCalls).toBeGreaterThan(0);
    await analyzeSeoInsights(deps, { domain: "pars-oil.ir", name: "روغن پارس", siteText: "روغن موتور" });
    expect(searchCalls).toBe(firstCalls);
    expect(await db.select().from(seoInsightKeywords).where(sql`domain = 'pars-oil.ir'`)).not.toHaveLength(0);
    vi.unstubAllGlobals();
  });

  it("exposes seoAnalysis in discovery API JSON", async () => {
    const report: SeoAnalysisReport = {
      status: "ok",
      analyzedAt: new Date().toISOString(),
      internal: parseInternalSeo("<html><body><h1>x</h1></body></html>", "https://ui-mock.ir/"),
      technical: { httpStatus: { value: 200, kind: "documented" }, htmlFetchMs: { value: 10, kind: "documented" }, robotsTxt: { value: null, kind: "unavailable" }, sitemap: { value: null, kind: "unavailable" }, canonical: { value: null, kind: "documented", note: "ندارد" }, schemaTypes: { value: [], kind: "documented" }, mobileViewport: { value: false, kind: "documented" }, pageSpeedReady: { value: false, kind: "inferred" } },
      google: { keywords: [{ keyword: "آزما", observedPosition: 3, kind: "documented", outcome: "ranked", note: "mock" }], organicTraffic: { value: null, kind: "unavailable", note: "نامشخص" } },
      external: { referringHosts: { value: 0, kind: "documented" }, reportageHosts: { value: 0, kind: "documented" }, followedHosts: { value: 0, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
      technologies: { value: [], kind: "documented" },
    };
    const uid = (await db.execute<{ id: string }>(sql`select id from users where username = 'admin' limit 1`))[0]!.id;
    const [reqRow] = await db.insert(barterRequests).values({ code: "SEO-UI", title: "تست تحلیل سئو UI", createdBy: uid }).returning({ id: barterRequests.id });
    const requestId = reqRow.id;
    const [job] = await db.insert(discoveryJobs).values({ requestId, query: "تست", kind: "web", status: "done", startedBy: uid }).returning();
    await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId, name: "آزما", domain: "ui-mock.ir", source: "web", score: 90, status: "pending",
      facts: { seoAnalysis: report } as Record<string, unknown>,
    });
    const d = await json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
    const candidates = d.candidates as { domain: string; seoAnalysis?: SeoAnalysisReport }[];
    expect(candidates.find((c) => c.domain === "ui-mock.ir")?.seoAnalysis?.google.keywords[0].outcome).toBe("ranked");
  });

  it("attachSeoInsights respects top cap", async () => {
    mockSearch();
    clearSeoInsightsCache();
    const html = "<html><head><title>shop</title></head><body><h1>shop</h1></body></html>";
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockImplementation((d: string) => ({ url: `https://${d}/`, html, status: 200, fetchMs: 1 }));
    const touched: string[] = [];
    const items = Array.from({ length: 5 }, (_, i) => ({
      domain: `cap${i}.ir`, name: `فروش ${i}`, set: () => { touched.push(`cap${i}.ir`); }, fail: () => undefined,
    }));
    const r = await attachSeoInsights(deps, items);
    expect(r.total).toBe(2);
    expect(touched.length).toBeLessThanOrEqual(2);
    vi.unstubAllGlobals();
  });
});