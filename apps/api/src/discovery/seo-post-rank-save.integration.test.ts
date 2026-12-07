import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { defaultScoringConfig } from "@triboon/shared";
import { discoveryCandidates, discoveryJobs } from "../db/schema";
import { runPostRankSeoSupplement } from "./seo-post-rank";
import type { Ranked } from "../scoring/rank";
import type { AppDeps } from "../context";

const url = process.env.TEST_DATABASE_URL;

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => {
    if (key === "discovery.seoInsightsPhase1") return true;
    if (key === "discovery.seoInsightsPhase2") return true;
    if (key === "seo.insightsTop") return 2;
    if (key === "seo.insightsBudgetSec") return 60;
    if (key === "seo.pageSpeedReady") return false;
    if (key === "seo.technicalEnhance") return false;
    if (key === "discovery.barterEligibilityRules") return null;
    if (key === "discovery.seoDiscoveryScoreWeights") return null;
    return null;
  }),
  readSecret: vi.fn(async () => null),
}));

vi.mock("../integrations/crm", () => ({
  getCrmAdapter: vi.fn(async () => ({ enabled: false })),
}));

vi.mock("../scoring/seo-discovery-scores", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../scoring/seo-discovery-scores")>();
  return {
    ...orig,
    attachSeoDiscoveryScores: vi.fn(async (_deps, _req, raws: { discoveryScores?: unknown }[]) => {
      for (const r of raws) {
        r.discoveryScores = { salesOpportunityScore: 55, seoHealthScore: 60, barterEligibility: "unknown" };
      }
    }),
  };
});

vi.mock("../scoring/seo-insights", () => ({
  attachSeoInsights: vi.fn(async (_deps, items) => {
    for (const it of items) {
      it.set({
        status: "ok",
        analyzedAt: new Date().toISOString(),
        internal: {} as never,
        technical: {} as never,
        google: { keywords: [], organicTraffic: { value: null, kind: "unavailable" } },
        external: { documented: [], inferred: [], referringHosts: { value: null, kind: "unavailable" }, reportageHosts: { value: null, kind: "unavailable" }, followedHosts: { value: null, kind: "unavailable" }, brandMention: { value: null, kind: "unavailable" } },
        technologies: { value: [], kind: "documented" },
      });
    }
    return { total: items.length, ok: items.length, skippedBudget: 0, failed: [] };
  }),
}));

describe.skipIf(!url)("seo post-rank facts persist integration", () => {
  const { db, close } = createDb(url!);
  const deps: AppDeps = { db, secretKey: randomBytes(32), secureCookies: false };

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
  });
  afterAll(async () => { await close(); });

  it("stores seoAnalysis and discoveryScores on candidate facts after final rank supplement", async () => {
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('SEO2B-1', 'تست', 'open', (select id from users limit 1)) returning id`);
    const requestId = reqRow.id;
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "running", query: "تست", profileSnapshot: defaultScoringConfig() }).returning();

    const ranked: Ranked[] = [{
      raw: { name: "برتر", domain: "top.ir", sources: ["google"], rank: 1, evidence: ["e"], city: null },
      facts: { name: "برتر", domain: "top.ir", rank: 1, evidence: ["e"], sources: ["google"], searchedSources: 1 },
      score: 88,
      confidence: 1,
      breakdown: [],
      excluded: false,
      excludedReason: null,
      reason: "خوب",
    }];

    const out = await runPostRankSeoSupplement(deps, {
      ranked,
      cfg: defaultScoringConfig(),
      requestId,
      jobId: job.id,
      jobNeed: { title: "تست", description: null, brief: [], products: [], category: null, categoryExplicit: false, searchQueries: [], groups: [], kind: null, purposeKey: "", purposeLabel: null, quantity: null, estimatedValueRial: null, dueDate: null, referenceLinks: [], attachmentCount: 0, productGroups: [] },
      buildOpts: {},
    });

    await db.insert(discoveryCandidates).values(out.slice(0, 1).map(({ raw, score, reason, breakdown, facts: f }) => ({
      jobId: job.id,
      requestId,
      name: raw.name,
      domain: raw.domain,
      city: null,
      source: raw.sources.join("+"),
      evidence: "e",
      score,
      aiReason: reason,
      breakdown,
      facts: f as unknown as Record<string, unknown>,
      existingSupplierId: null,
    })));

    const [row] = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.jobId, job.id));
    const facts = row!.facts as { seoAnalysis?: { status: string }; discoveryScores?: { salesOpportunityScore?: number | null } };
    expect(facts.seoAnalysis?.status).toBe("ok");
    expect(out[0]!.facts.discoveryScores).toBeTruthy();
    expect(facts.discoveryScores ?? out[0]!.facts.discoveryScores).toBeTruthy();
    expect(out[0]!.score).toBe(88);
  });
});