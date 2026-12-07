/**
 * یکپارچه: snapshot هدف/وزن، rescore، تداخل دو job، بدون فراخوانی کشف پولی.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  applyOverrides,
  computeSeoDiscoveryScores,
  defaultScoringConfig,
  discoveryGoalOverrides,
  prioritizeForSupplementalAnalysis,
  rankByFromMeta,
  sanitizeConfig,
  scoreCandidate,
} from "@triboon/shared";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { ensureDefaultProfile } from "../scoring/profiles";
import { rankAll, type RawCandidate } from "../scoring/rank";
import { barterRequests, discoveryCandidates, discoveryJobs, settings, suppliers } from "../db/schema";
import { emptyGoogleSection, parseInternalSeo, buildTechnicalSection, type SeoAnalysisReport } from "@triboon/shared";

const url = process.env.TEST_DATABASE_URL;

const okReport = (): SeoAnalysisReport => ({
  status: "ok",
  analyzedAt: new Date().toISOString(),
  internal: parseInternalSeo("<html><head><title>فروشگاه</title><meta name='description' content='توضیح کافی برای فروش محصول صنعتی در سراسر کشور'></head><body><h1>محصول</h1></body></html>", "https://a.ir/"),
  technical: buildTechnicalSection({ httpStatus: 200, htmlFetchMs: 50, robots: null, sitemapReachable: true, sitemapUrl: "https://a.ir/s", canonical: "https://a.ir/", schemaTypes: [], mobileViewport: true, pageSpeedEnabledSetting: false }),
  google: { keywords: [{ keyword: "k", observedPosition: 3, kind: "documented", outcome: "ranked", note: "" }], organicTraffic: emptyGoogleSection().organicTraffic },
  external: { referringHosts: { value: 8, kind: "documented" }, reportageHosts: { value: 0, kind: "documented" }, followedHosts: { value: 5, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
  technologies: { value: [{ name: "WooCommerce", category: "cms", kind: "documented" }], kind: "documented" },
});

describe.skipIf(!url)("discovery scoring customization integration", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json", origin: "http://localhost", "sec-fetch-site": "same-origin" } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as Record<string, unknown>;
  let admin: string;
  let profileId: number;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    const prof = await ensureDefaultProfile(db);
    profileId = prof.id;
    await db.insert(settings).values([
      { key: "discovery.seoInsightsPhase2", value: true },
      { key: "discovery.barterEligibilityRules", value: "[]" },
      { key: "discovery.seoDiscoveryScoreWeights", value: JSON.stringify({ seoHealth: { internal: 0.25, technical: 0.25, external: 0.25, google: 0.25 }, salesOpportunity: { needFit: 0.3, commercial: 0.25, tribuneServiceGap: 0.25, purchaseContext: 0.2 } }) },
    ]).onConflictDoUpdate({ target: settings.key, set: { value: sql`excluded.value` } });
  });
  afterAll(async () => { await close(); });

  it("sales goal reorders supplemental pre-selection without raising cap (same slice length)", () => {
    const base = defaultScoringConfig();
    const supplierCfg = applyOverrides(base, discoveryGoalOverrides("best_supplier", base));
    const salesCfg = applyOverrides(base, discoveryGoalOverrides("sales_opportunity", base));
    const raws: RawCandidate[] = [
      { name: "قوی تطابق", domain: "strong.ir", city: null, sources: ["google"], searchedSources: 1, rank: 2, evidence: ["روغن"], existingSupplierId: null, seo: { referringHosts: 1, reportageHosts: 0 } },
      { name: "سئو بالا", domain: "seo.ir", city: null, sources: ["google"], searchedSources: 1, rank: 5, evidence: ["لوازم"], existingSupplierId: null, seo: { referringHosts: 6, reportageHosts: 0, followedHosts: 4 } },
    ];
    const fakeFacts = [
      { name: "قوی تطابق", domain: "strong.ir", sources: ["google"], rank: 2, evidence: ["روغن"], seo: raws[0]!.seo, exactProduct: true, calls: 10, answered: 9, deals: 2 },
      { name: "سئو بالا", domain: "seo.ir", sources: ["google"], rank: 5, evidence: ["لوازم"], seo: raws[1]!.seo, exactProduct: true, calls: 1, answered: 1, deals: 0 },
    ];
    const rankedS = rankAll(supplierCfg, raws, fakeFacts as any, { keepExcluded: true }).filter((t) => !t.excluded);
    const rankedO = rankAll(salesCfg, raws, fakeFacts as any, { keepExcluded: true }).filter((t) => !t.excluded);
    const preS = prioritizeForSupplementalAnalysis(supplierCfg, rankedS).slice(0, 1);
    const preO = prioritizeForSupplementalAnalysis(salesCfg, rankedO).slice(0, 1);
    expect(preS[0]?.raw.domain).toBe("strong.ir");
    expect(preO[0]?.raw.domain).toBe("seo.ir");
    expect(preS.length).toBe(preO.length);
  });

  it("two jobs keep isolated profileSnapshot and API extras per job", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "BTR-SC", title: "هدف" }).returning({ id: barterRequests.id });
    const snapA = sanitizeConfig(applyOverrides(defaultScoringConfig(), discoveryGoalOverrides("best_supplier", defaultScoringConfig())));
    const snapB = sanitizeConfig(applyOverrides(defaultScoringConfig(), discoveryGoalOverrides("sales_opportunity", defaultScoringConfig())));
    const [jA] = await db.insert(discoveryJobs).values({ requestId: req.id, status: "done", query: "q", profileId, profileSnapshot: snapA, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    const [jB] = await db.insert(discoveryJobs).values({ requestId: req.id, status: "done", query: "q2", profileId, profileSnapshot: snapB, finishedAt: new Date() }).returning({ id: discoveryJobs.id });
    await db.insert(discoveryCandidates).values([
      { jobId: jA.id, requestId: req.id, name: "A", domain: "a-job.ir", source: "google", score: 80, status: "pending" },
      { jobId: jB.id, requestId: req.id, name: "B", domain: "b-job.ir", source: "google", score: 70, status: "pending" },
    ]);
    const disc = await json(await call(`/discovery/${req.id}`, { cookie: admin }));
    const job = disc.job as { extras?: { discoveryRun?: { goal?: string } } };
    expect(job.extras?.discoveryRun?.goal).toBe("sales_opportunity");
    const jobs = disc.jobHistory as { id: number }[];
    expect(jobs?.length).toBeGreaterThanOrEqual(2);
    const [rowA] = await db.select({ snap: discoveryJobs.profileSnapshot }).from(discoveryJobs).where(eq(discoveryJobs.id, jA.id));
    expect((rowA.snap as { discoveryRun?: { goal?: string } }).discoveryRun?.goal).toBe("best_supplier");
    expect((rowA.snap as { discoveryRun?: { goal?: string } }).discoveryRun?.goal).not.toBe(
      (snapB.discoveryRun?.goal),
    );
  });

  it("rescore with v3 flag off preserves v3 scoreFamilies on facts", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "BTR-V3P", title: "v3 preserve" }).returning({ id: barterRequests.id });
    const snap = defaultScoringConfig();
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, status: "done", query: "q", profileSnapshot: snap }).returning({ id: discoveryJobs.id });
    const legacyFamilies = {
      scoreFamilies: {
        scoringEngineVersion: "v3" as const,
        needFit: { displayScore: 70, status: "ok" },
        salesOpportunity: { displayScore: null, status: "insufficient_evidence" },
      },
    };
    await db.insert(discoveryCandidates).values({
      jobId: job.id,
      requestId: req.id,
      name: "V3",
      domain: "v3keep.ir",
      source: "google",
      score: 55,
      status: "pending",
      facts: { textMatch: 0.4, discoveryScores: legacyFamilies },
    });
    const res = await call(`/discovery/${req.id}/rescore`, {
      method: "POST",
      cookie: admin,
      body: { profileId },
    });
    expect(res.status).toBe(200);
    const [cand] = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.domain, "v3keep.ir"));
    const f = cand?.facts as { discoveryScores?: { scoreFamilies?: { scoringEngineVersion?: string } } };
    expect(f.discoveryScores?.scoreFamilies?.scoringEngineVersion).toBe("v3");
  });

  it("rescore uses override snapshot weights in discoveryScores", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "BTR-RS", title: "rescore" }).returning({ id: barterRequests.id });
    const snap = sanitizeConfig(applyOverrides(defaultScoringConfig(), {
      discoveryRun: {
        goal: "custom",
        seoDiscoveryWeights: {
          seoHealth: { internal: 0.1, technical: 0.1, external: 0.7, google: 0.1 },
          salesOpportunity: { needFit: 0.5, commercial: 0.2, tribuneServiceGap: 0.2, purchaseContext: 0.1 },
        },
      },
    }));
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, status: "done", query: "q", profileSnapshot: snap }).returning({ id: discoveryJobs.id });
    const report = okReport();
    await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: req.id, name: "R", domain: "resc.ir", source: "google", score: 55, status: "pending",
      facts: { textMatch: 0.4, seoAnalysis: report, siteText: "فروشگاه" },
    });
    const res = await call(`/discovery/${req.id}/rescore`, {
      method: "POST",
      cookie: admin,
      body: { profileId, overrides: snap.discoveryRun ? { discoveryRun: snap.discoveryRun } : {} },
    });
    expect(res.status).toBe(200);
    const [cand] = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.domain, "resc.ir"));
    const f = cand?.facts as { discoveryScores?: { weightsSnapshot?: { seoHealth?: { external?: number } } } };
    expect(f.discoveryScores?.weightsSnapshot?.seoHealth?.external).toBe(0.7);
  });

  it("DNC supplier stays blocked from approval path", async () => {
    const [req] = await db.insert(barterRequests).values({ code: "BTR-DNC", title: "dnc" }).returning({ id: barterRequests.id });
    await db.insert(suppliers).values({ name: "DNC Co", nameKey: "dnc-co", domain: "dnc-co.ir", doNotContact: true });
    const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, status: "done", query: "q", profileSnapshot: defaultScoringConfig() }).returning({ id: discoveryJobs.id });
    const [c] = await db.insert(discoveryCandidates).values({ jobId: job.id, requestId: req.id, name: "DNC", domain: "dnc-co.ir", source: "google", score: 99, status: "pending" }).returning({ id: discoveryCandidates.id });
    const res = await call("/discovery/decide", { method: "POST", cookie: admin, body: { ids: [c.id], action: "approve" } });
    expect(res.status).toBe(200);
    const body = await res.json() as { skippedDnc?: number };
    expect((body.skippedDnc ?? 0)).toBeGreaterThanOrEqual(1);
  });

  it("default config without discoveryRun keeps need_match ranking meta", () => {
    const cfg = sanitizeConfig(defaultScoringConfig());
    expect(cfg.discoveryRun).toBeUndefined();
    expect(rankByFromMeta(cfg.discoveryRun)).toBe("need_match");
  });

  it("strong external seo alone does not dominate sales score over need fit", () => {
    const purchases = { status: "unknown" as const, purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null };
    const seoHeavy = computeSeoDiscoveryScores({ report: okReport(), textMatch: 0.12, purchases, barterRules: [] });
    const weakExt = okReport();
    weakExt.external = { referringHosts: { value: 0, kind: "documented" }, reportageHosts: { value: 0, kind: "documented" }, followedHosts: { value: 0, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } };
    const needStrong = computeSeoDiscoveryScores({ report: weakExt, textMatch: 0.88, purchases, barterRules: [] });
    expect((seoHeavy.seoHealthScore ?? 0) > 55).toBe(true);
    expect((needStrong.salesOpportunityScore ?? 0) > (seoHeavy.salesOpportunityScore ?? 0)).toBe(true);
  });

  it("product match gate still excludes tagged non-match", () => {
    const cfg = defaultScoringConfig();
    const x = scoreCandidate(cfg, { name: "x", domain: "x.ir", exactProduct: false, sameCategory: false });
    expect(x.excluded).toBe(true);
  });
});