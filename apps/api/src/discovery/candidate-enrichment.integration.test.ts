/**
 * Phase 4 — تکمیل مستقل کاندیدا (DB ایزوله، mock خارجی، fileParallelism سراسری خاموش).
 */
try { process.loadEnvFile(new URL("../../../.env", import.meta.url).pathname); } catch { /* optional */ }
import { defaultScoringConfig, resolveDiscoveryAnalysisExecution } from "@triboon/shared";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { ensureDefaultProfile } from "../scoring/profiles";
import { barterRequests, discoveryCandidates, discoveryJobs, seoChecks, settings, suppliers, users } from "../db/schema";
import { useFetchTransportForTests } from "../lib/safe-fetch";
import { clearSeoCache } from "../scoring/seo";
import { resetOpenPageScoreServiceState } from "../scoring/seo-open-page-score-service";
import { processEnrichmentJob, reclaimStaleEnrichmentJobs } from "./candidate-enrichment/runner";
import { issuePaidApprovalToken } from "./candidate-enrichment/paid-approval";
import { buildEnrichmentPlanDigest } from "./candidate-enrichment/plan-digest";
import { buildEnrichmentCompletionPlan, enrichmentDedupeKey } from "@triboon/shared";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("candidate enrichment integration", () => {
  const { db, close } = createDb(url!);
  const secretKey = randomBytes(32);
  const deps = { db, secretKey, secureCookies: false };
  const app = createApp(deps);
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
  let reqId: number;
  let candId: number;
  let discoveryJobId: number;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await call("/settings/discovery.webSearchKey", { method: "PUT", cookie: admin, body: { value: "mock-serper-key" } });
    await ensureDefaultProfile(db);
    await db.insert(settings).values([
      { key: "seo.openPageScoreEnabled", value: true },
      { key: "seo.brokenLinkCheck", value: true },
      { key: "discovery.scoringEngineV3", value: true },
      { key: "discovery.seoInsightsPhase2", value: true },
      { key: "discovery.webSearchProvider", value: "serper" },
    ]).onConflictDoUpdate({ target: settings.key, set: { value: sql`excluded.value` } });

    useFetchTransportForTests({ trustHost: () => true });
    vi.stubGlobal("fetch", async () => new Response("<html><head><title>Shop</title></head><body><a href='/p'>p</a></body></html>", { status: 200 }));
    clearSeoCache();
    resetOpenPageScoreServiceState();

    const [req] = await db.insert(barterRequests).values({ code: "BTR-ENR", title: "enrichment" }).returning({ id: barterRequests.id });
    reqId = req.id;
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqId, status: "done", query: "q", finishedAt: new Date(), active: false }).returning({ id: discoveryJobs.id });
    discoveryJobId = job.id;
    const [cand] = await db.insert(discoveryCandidates).values({
      jobId: discoveryJobId,
      requestId: reqId,
      name: "فروشگاه",
      domain: "enrich-mock.ir",
      source: "google",
      score: 70,
      facts: {
        siteText: "فروشگاه مواد غذایی",
        discoveryScores: { scoreFamilies: { scoringEngineVersion: "v3", needFit: { displayScore: 40 } } },
        seoAnalysis: {
          status: "ok",
          analyzedAt: new Date().toISOString(),
          internal: { title: { value: "قدیمی", kind: "documented" } },
        },
      },
    }).returning({ id: discoveryCandidates.id });
    candId = cand.id;

    await db.insert(seoChecks).values({
      domain: "enrich-mock.ir",
      checkedAt: new Date(),
      facts: { referringHosts: 3, reportageHosts: 0, samples: [] },
    }).onConflictDoNothing();
  });

  afterAll(async () => { await close(); });

  async function drainActiveEnrichment() {
    const active = await db.execute<{ id: number }>(sql`
      select id from discovery_jobs where kind = 'candidate_enrichment' and status in ('queued', 'running')`);
    for (const row of active) {
      await db.update(discoveryJobs).set({ status: "cancelled", finishedAt: new Date(), cancelRequested: true })
        .where(eq(discoveryJobs.id, row.id));
    }
  }

  it("IDOR on enrichment status and runId", async () => {
    await drainActiveEnrichment();
    const [other] = await db.insert(barterRequests).values({ code: "BTR-X", title: "x" }).returning({ id: barterRequests.id });
    const [j2] = await db.insert(discoveryJobs).values({ requestId: other.id, status: "done", query: "q", finishedAt: new Date(), active: false }).returning({ id: discoveryJobs.id });
    const [c2] = await db.insert(discoveryCandidates).values({ jobId: j2.id, requestId: other.id, name: "z", domain: "z.ir", source: "google", score: 1 }).returning({ id: discoveryCandidates.id });
    expect((await call(`/discovery/${reqId}/candidates/${c2.id}/enrichment`, { cookie: admin })).status).toBe(404);
    const runRes = await call(`/discovery/${reqId}/candidates/${candId}/enrichment/run`, { method: "POST", cookie: admin, body: { sections: ["company_info"] } });
    const { jobId: eid } = await json(runRes) as { jobId: number };
    expect((await call(`/discovery/${reqId}/candidates/${candId}/enrichment/runs/${eid + 9999}`, { cookie: admin })).status).toBe(404);
    expect((await call(`/discovery/${reqId}/candidates/${c2.id}/enrichment/runs/${eid}/cancel`, {
      method: "POST", cookie: admin, body: {},
    })).status).toBe(404);
    await drainActiveEnrichment();
  });

  it("blocks paid google without approval token", async () => {
    await drainActiveEnrichment();
    expect((await call(`/discovery/${reqId}/candidates/${candId}/enrichment/run`, {
      method: "POST", cookie: admin, body: { sections: ["google_visibility"], force: true },
    })).status).toBe(400);
  });

  it("blocks paid approval and direct run even with a signed token", async () => {
    await drainActiveEnrichment();
    const insights = await import("../scoring/seo-insights");
    const spy = vi.spyOn(insights, "analyzeSeoInsights");
    const approval = await call(`/discovery/${reqId}/candidates/${candId}/enrichment/paid-approval`, {
      method: "POST", cookie: admin, body: { sections: ["google_visibility"], maxRequests: 3 },
    });
    expect(approval.status).toBe(403);
    const [adminRow] = await db.select({ id: users.id }).from(users).where(eq(users.username, "admin"));
    const plan = buildEnrichmentCompletionPlan({ domain: "enrich-mock.ir", facts: {}, flags: { webSearchConfigured: true, reachEnabled: false } }, ["google_visibility"]);
    const digest = buildEnrichmentPlanDigest(["google_visibility"], plan.totals);
    const token = issuePaidApprovalToken(deps, {
      userId: adminRow!.id,
      candidateId: candId,
      requestId: reqId,
      sections: ["google_visibility"],
      planDigest: digest,
      maxUsd: null,
      maxRequests: 3,
    });
    const run = await call(`/discovery/${reqId}/candidates/${candId}/enrichment/run`, {
      method: "POST", cookie: admin, body: { sections: ["google_visibility"], force: true, paidApprovalToken: token },
    });
    expect(run.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("on_page only does not invoke paid google search", async () => {
    await drainActiveEnrichment();
    const insights = await import("../scoring/seo-insights");
    const spy = vi.spyOn(insights, "analyzeSeoInsights");
  const ops = await import("../integrations/open-page-score-client");
    vi.spyOn(ops, "fetchOpsRank").mockResolvedValue({ ok: true, kind: "not_found" });
    vi.spyOn(ops, "fetchOpsLinks").mockResolvedValue({ ok: true, data: { total: 0, domains: [] } });
    vi.spyOn(ops, "fetchOpsHistory").mockResolvedValue({ ok: true, data: { points: [] } });

    const runRes = await call(`/discovery/${reqId}/candidates/${candId}/seo-analysis`, {
      method: "POST", cookie: admin, body: { parts: ["on_page"], force: true },
    });
    const { jobId: eid } = await json(runRes) as { jobId: number };
    await processEnrichmentJob(deps, eid);
    expect(spy).toHaveBeenCalled();
    const last = spy.mock.calls.at(-1);
    expect(last?.[4]).toMatchObject({ includeGoogle: false, includeBrandMention: false });
    const [cand] = await db.select({ facts: discoveryCandidates.facts, score: discoveryCandidates.score }).from(discoveryCandidates).where(eq(discoveryCandidates.id, candId));
    const f = cand?.facts as { seoAnalysis?: { internal?: { title?: { value?: string } } }; enrichment?: { discoveryScoreSnapshot?: unknown } };
    expect(f.enrichment?.discoveryScoreSnapshot).toBeTruthy();
    expect(cand?.score).toBe(70);
    spy.mockRestore();
  });

  it("selective free sections preserve snapshot and discovery job untouched", async () => {
    const enrichSpy = vi.spyOn(await import("./enrich"), "enrichDomain").mockResolvedValue(undefined);
    const seoSpy = vi.spyOn(await import("../scoring/seo"), "attachSeoFacts");
    const ops = await import("../integrations/open-page-score-client");
    vi.spyOn(ops, "fetchOpsRank").mockResolvedValue({ ok: true, kind: "not_found" });
    vi.spyOn(ops, "fetchOpsLinks").mockResolvedValue({ ok: true, data: { total: 0, domains: [] } });
    vi.spyOn(ops, "fetchOpsHistory").mockResolvedValue({ ok: true, data: { points: [] } });

    const runRes = await call(`/discovery/${reqId}/candidates/${candId}/seo-analysis`, {
      method: "POST", cookie: admin, body: { parts: ["off_page", "technical"] },
    });
    const { jobId: eid } = await json(runRes) as { jobId: number };
    await processEnrichmentJob(deps, eid);
    expect(enrichSpy).not.toHaveBeenCalled();
    expect(seoSpy).not.toHaveBeenCalled();
    const [dj] = await db.select({ status: discoveryJobs.status }).from(discoveryJobs).where(eq(discoveryJobs.id, discoveryJobId));
    expect(dj?.status).toBe("done");
    enrichSpy.mockRestore();
    seoSpy.mockRestore();
  });

  it("seo-analysis: plan, run on_page, cancel queued retry, refresh technical", async () => {
    await drainActiveEnrichment();
    const insights = await import("../scoring/seo-insights");
    const spy = vi.spyOn(insights, "analyzeSeoInsights");
    const ops = await import("../integrations/open-page-score-client");
    vi.spyOn(ops, "fetchOpsRank").mockResolvedValue({ ok: true, kind: "not_found" });
    vi.spyOn(ops, "fetchOpsLinks").mockResolvedValue({ ok: true, data: { total: 0, domains: [] } });
    vi.spyOn(ops, "fetchOpsHistory").mockResolvedValue({ ok: true, data: { points: [] } });

    expect((await call(`/discovery/${reqId}/candidates/${candId}/seo-analysis/plan`, { cookie: admin })).status).toBe(200);

    const runRes = await call(`/discovery/${reqId}/candidates/${candId}/seo-analysis`, {
      method: "POST", cookie: admin, body: { parts: ["on_page"], force: true },
    });
    expect(runRes.status).toBe(202);
    const { jobId: eid } = await json(runRes) as { jobId: number };
    await processEnrichmentJob(deps, eid);
    expect((await db.select({ status: discoveryJobs.status }).from(discoveryJobs).where(eq(discoveryJobs.id, eid)))[0]?.status).toBe("done");
    expect(spy).toHaveBeenCalled();

    const [adminRow] = await db.select({ id: users.id }).from(users).where(eq(users.username, "admin"));
    const view = await json(await call(`/discovery/${reqId}`, { cookie: admin }));
    expect(view.job).toMatchObject({ id: discoveryJobId });
    expect(view.jobHistory).toEqual([expect.objectContaining({ id: discoveryJobId })]);
    expect(view.candidates).toContainEqual(expect.objectContaining({
      id: candId, origin: "this_run_web", score: 70,
      seoSections: expect.objectContaining({ on_page_seo: expect.anything() }),
    }));
    const dedupeKey = enrichmentDedupeKey(candId, ["on_page_seo"]);
    const [queuedJob] = await db.insert(discoveryJobs).values({
      requestId: reqId,
      query: "enrichment:queued-cancel",
      kind: "candidate_enrichment",
      status: "queued",
      active: false,
      startedBy: adminRow!.id,
      checkpoint: {
        candidateId: candId,
        requestId: reqId,
        sections: ["on_page_seo"],
        dedupeKey,
        userId: adminRow!.id,
        force: false,
        rescore: false,
      },
    }).returning({ id: discoveryJobs.id });
    const qid = queuedJob.id;
    expect((await call(`/discovery/${reqId}/candidates/${candId}/enrichment/runs/${qid}/cancel`, { method: "POST", cookie: admin, body: {} })).status).toBe(200);
    expect((await db.select({ status: discoveryJobs.status }).from(discoveryJobs).where(eq(discoveryJobs.id, qid)))[0]?.status).toBe("cancelled");

    const { jobId: rid } = await json(await call(`/discovery/${reqId}/candidates/${candId}/seo-analysis`, {
      method: "POST", cookie: admin, body: { parts: ["technical"], force: true },
    })) as { jobId: number };
    await processEnrichmentJob(deps, rid);
    expect((await db.select({ status: discoveryJobs.status }).from(discoveryJobs).where(eq(discoveryJobs.id, rid)))[0]?.status).toBe("done");
    spy.mockRestore();
    await drainActiveEnrichment();
    await new Promise((r) => setTimeout(r, 200));
    await drainActiveEnrichment();
  });

  it("allows isolated manual SEO even when smart discovery disabled automatic SEO", async () => {
    await drainActiveEnrichment();
    const config = defaultScoringConfig();
    config.discoveryRun = { analysisMode: "smart", analysisExecution: resolveDiscoveryAnalysisExecution("smart", 7) };
    await db.update(discoveryJobs).set({ profileSnapshot: config }).where(eq(discoveryJobs.id, discoveryJobId));
    const [candidate] = await db.insert(discoveryCandidates).values({
      jobId: discoveryJobId, requestId: reqId, domain: "manual-seo.ir", source: "google", score: 71,
      name: "نمونه", facts: { seo: { referringHosts: 3, reportageHosts: 1, samples: [] } },
    }).returning();
    const path = `/discovery/${reqId}/candidates/${candidate.id}/seo-analysis`;
    for (const parts of ["off_page", "technical", "on_page", "off_page,technical"]) {
      const plan = await json(await call(path + "/plan?parts=" + parts, { cookie: admin }));
      expect(plan.preview).toMatchObject({ canSubmit: true });
    }
    const html = vi.spyOn(await import("../scoring/seo-insights"), "analyzeSeoInsights");
    const result = await json(await call(path, { method: "POST", cookie: admin, body: { parts: ["off_page"] } }));
    expect(result.sections).toEqual(["backlink_evidence", "open_page_score"]);
    await processEnrichmentJob(deps, Number(result.jobId));
    expect(html).not.toHaveBeenCalled();
    html.mockRestore();
    const [updated] = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.id, candidate.id));
    expect(updated.facts?.seoAnalysis).toBeFalsy();
    expect(updated.facts?.enrichment).toMatchObject({ sections: { backlink_evidence: { status: "done" } } });
  });

  it("queues a different SEO part behind the active candidate and reuses duplicate clicks", async () => {
    await drainActiveEnrichment();
    const [active] = await db.insert(discoveryJobs).values({
      requestId: reqId, query: "test", active: false, kind: "candidate_enrichment", status: "running",
      checkpoint: { candidateId: candId, sections: ["on_page_seo"] }, heartbeatAt: new Date(),
    }).returning();
    const start = () => call(`/discovery/${reqId}/candidates/${candId}/seo-analysis`, {
      method: "POST", cookie: admin, body: { parts: ["technical"] },
    });
    try {
      const first = await json(await start()) as {jobId: number};
      expect(first.jobId).toBeGreaterThan(active.id);
      expect(await json(await start())).toMatchObject({ jobId: first.jobId });
      expect((await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, first.jobId)))[0].status).toBe("queued");
    } finally {
      await drainActiveEnrichment();
    }
  });

  it("stores, changes and clears one vote per user and checks request membership", async () => {
    const vote = (value: number, id = reqId) => call(`/discovery/${id}/candidates/${candId}/vote`, {
      method: "POST", cookie: admin, body: { vote: value },
    });
    const read = async () => json(await call(`/discovery/${reqId}/votes`, { cookie: admin }));
    expect((await vote(1, reqId + 9999)).status).toBe(404);
    expect((await vote(1)).status).toBe(200);
    expect(await read()).toMatchObject({ [candId]: { vote: 1 } });
    expect((await vote(-1)).status).toBe(200);
    expect(await read()).toMatchObject({ [candId]: { vote: -1 } });
    expect((await vote(0)).status).toBe(200);
    expect(await read()).toEqual({});
  });

  it("requeues stale enrichment worker job under max attempts", async () => {
    await drainActiveEnrichment();
    const [stale] = await db.insert(discoveryJobs).values({
      requestId: reqId,
      query: "enrichment:stale",
      kind: "candidate_enrichment",
      status: "running",
      active: false,
      attempts: 1,
      heartbeatAt: new Date(Date.now() - 120_000),
      checkpoint: { candidateId: candId, requestId: reqId, sections: ["open_page_score"] },
    }).returning({ id: discoveryJobs.id });
    const n = await reclaimStaleEnrichmentJobs(db);
    expect(n).toBeGreaterThan(0);
    const [row] = await db.select({ status: discoveryJobs.status }).from(discoveryJobs).where(eq(discoveryJobs.id, stale.id));
    expect(row?.status).toBe("queued");
  });

  it("supports CRM SEO before web discovery and reuses the request/domain under concurrent clicks", async () => {
    const [request] = await db.insert(barterRequests).values({ code: "CRM-SEO", title: "CRM" }).returning();
    const [supplier] = await db.insert(suppliers).values({ name: "نمونه", nameKey: "crmseo", domain: "crm-seo.example" }).returning();
    const base = `/discovery/${request.id}`;
    const resolve = async (path: string, domain: string) => {
      const res = await call(path + "/catalog-anchor", { method: "POST", cookie: admin,
        body: { supplierId: supplier.id, domain, name: supplier.name } });
      expect(res.status).toBe(200);
      return (await json(res)).candidateId;
    };
    const ids = await Promise.all([resolve(base, "www.crm-seo.example"), resolve(base, "crm-seo.example")]);
    expect(ids[0]).toBe(ids[1]);
    expect(await resolve(`/discovery/${reqId}`, "enrich-mock.ir")).toBe(candId);
    const seo = base + "/candidates/" + ids[0] + "/seo-analysis";
    expect((await call(seo + "/plan", { cookie: admin })).status).toBe(200);
    const run = await call(seo, { method: "POST", cookie: admin, body: { parts: ["on_page"], force: true } });
    expect(run.status).toBe(202);
    await processEnrichmentJob(deps, Number((await json(run)).jobId));
    const result = await json(await call(base, { cookie: admin }));
    expect(result.job).toBeFalsy();
    expect(result.saved).toMatchObject([{ id: ids[0], domain: "crm-seo.example", seoSections: { on_page_seo: { status: "done" } } }]);
  });
});