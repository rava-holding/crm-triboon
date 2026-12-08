/**
 * حالت‌های کشف + snapshot + تعداد targets
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { applyOverrides, defaultScoringConfig, sanitizeConfig } from "@triboon/shared";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { freezeAnalysisExecutionOnConfig, prepareDiscoveryJobSnapshot } from "./analysis-run-snapshot";
import { isAnalysisExecutionFrozen } from "@triboon/shared";
import { pickInsightsTargetsFromRanked } from "./professional-seo-run";
import { rankAll, type RawCandidate } from "../scoring/rank";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("discovery analysis modes integration", () => {
  const { db, close } = createDb(url!);
  const deps = { db } as import("../context").AppDeps;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
  });
  afterAll(async () => { await close(); });

  const fakeRanked = (n: number) => {
    const base = defaultScoringConfig();
    const cfg = sanitizeConfig(applyOverrides(base, { maxResults: n, discoveryRun: { analysisMode: "professional" } }));
    const raws: RawCandidate[] = Array.from({ length: n }, (_, i) => ({
      name: `Shop ${i}`, domain: `d${i}.ir`, city: null, sources: ["google"], searchedSources: 1, rank: i + 1, evidence: [], existingSupplierId: null,
    }));
    const facts = raws.map((r) => ({ name: r.name, domain: r.domain, sources: r.sources, rank: r.rank, evidence: r.evidence }));
    return { cfg, ranked: rankAll(cfg, raws, facts as any, { keepExcluded: true }) };
  };

  it.each([10, 20, 30])("professional targets all %i final results", async (n) => {
    const { cfg, ranked } = fakeRanked(n);
    const frozen = await freezeAnalysisExecutionOnConfig(deps, cfg);
    const top = frozen.discoveryRun?.analysisExecution?.insightsTarget ?? 0;
    expect(top).toBe(n);
    const targets = pickInsightsTargetsFromRanked(ranked, top);
    expect(targets.length).toBe(n);
  });

  it("fast mode caps insights at 3", async () => {
    const cfg = await freezeAnalysisExecutionOnConfig(deps, sanitizeConfig(applyOverrides(defaultScoringConfig(), {
      maxResults: 30,
      discoveryRun: { analysisMode: "fast" },
    })));
    expect(cfg.discoveryRun?.analysisExecution?.insightsTarget).toBe(3);
  });

  it("prepareDiscoveryJobSnapshot freezes at enqueue time", async () => {
    const raw = sanitizeConfig(applyOverrides(defaultScoringConfig(), { maxResults: 15, discoveryRun: { analysisMode: "professional" } }));
    expect(isAnalysisExecutionFrozen(raw.discoveryRun)).toBe(false);
    const snap = await prepareDiscoveryJobSnapshot(deps, raw);
    expect(isAnalysisExecutionFrozen(snap.discoveryRun)).toBe(true);
    expect(snap.discoveryRun?.analysisExecution?.insightsTarget).toBe(15);
    const again = await prepareDiscoveryJobSnapshot(deps, { ...snap, maxResults: 99 });
    expect(again.discoveryRun?.analysisExecution?.insightsTarget).toBe(15);
  });

  it("snapshot isolation between modes", async () => {
    const a = await freezeAnalysisExecutionOnConfig(deps, sanitizeConfig(applyOverrides(defaultScoringConfig(), { maxResults: 10, discoveryRun: { analysisMode: "fast" } })));
    const b = await freezeAnalysisExecutionOnConfig(deps, sanitizeConfig(applyOverrides(defaultScoringConfig(), { maxResults: 30, discoveryRun: { analysisMode: "professional" } })));
    expect(a.discoveryRun?.analysisExecution?.mode).toBe("fast");
    expect(b.discoveryRun?.analysisExecution?.mode).toBe("professional");
    expect(a.discoveryRun?.analysisExecution?.insightsTarget).not.toBe(b.discoveryRun?.analysisExecution?.insightsTarget);
  });
});