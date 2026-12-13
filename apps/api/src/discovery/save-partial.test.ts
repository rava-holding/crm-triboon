import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { defaultScoringConfig } from "@triboon/shared";
import { savePartialOnDeadline, JobStopped } from "./runner";
import type { rankAll } from "../scoring/rank";
import { discoveryJobs, discoveryCandidates } from "../db/schema";
import { ProgressTracker } from "./progress";
import type { AppDeps } from "../context";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("savePartialOnDeadline", () => {
  const { db, close } = createDb(url!);
  let deps: AppDeps;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    deps = { db, secretKey: randomBytes(32), secureCookies: false };
    await db.execute(sql`insert into settings (key, value) values ('discovery.savePartialOnDeadline', 'true'::jsonb) on conflict (key) do update set value = excluded.value`);
  });
  afterAll(async () => { await close(); });

  it("persists ranked candidates on deadline stop", async () => {
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('TST-PARTIAL-1', 'تست', 'open', (select id from users limit 1)) returning id`);
    const requestId = reqRow.id;
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "running", query: "تست", profileSnapshot: defaultScoringConfig() }).returning();
    const mine = eq(discoveryJobs.id, job.id);
    const lines: string[] = [];
    const log = (m: string) => lines.push(m);
    const tracker = new ProgressTracker(db, job.id, mine);
    const ranked = [{
      raw: { name: "فروش", domain: "shop.ir", city: null, sources: ["ai:google/gemini-2.5-flash"], evidence: ["ok"], rank: null, existingSupplierId: null },
      facts: { name: "فروش", domain: "shop.ir" }, score: 70, confidence: 1, breakdown: [], excluded: false, excludedReason: null, reason: "مناسب",
    }];
    const ok = await savePartialOnDeadline(deps, {
      e: new JobStopped("زمان کشف تمام شد (بیش از ۸ دقیقه)", false),
      signal: new AbortController().signal,
      jobId: job.id,
      requestId,
      mine,
      ranked,
      aiScored: true,
      cfg: defaultScoringConfig(),
      lines,
      log,
      tracker,
      writing: Promise.resolve(),
    });
    expect(ok).toBe(true);
    const cands = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.jobId, job.id));
    expect(cands).toHaveLength(1);
    const [j] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, job.id));
    expect(j.status).toBe("done");
    expect(j.progress?.finalized).toEqual([{ name: "فروش", domain: "shop.ir" }]);
    expect(j.progress?.counts.saved).toBe(1);
  });

  it("job 54 class: does not save when ranked is empty", async () => {
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('TST-PARTIAL-2', 'تست', 'open', (select id from users limit 1)) returning id`);
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqRow.id, status: "running", query: "تست", profileSnapshot: defaultScoringConfig() }).returning();
    const mine = eq(discoveryJobs.id, job.id);
    const ok = await savePartialOnDeadline(deps, {
      e: new JobStopped("زمان کشف تمام شد (بیش از ۸ دقیقه)", false),
      signal: new AbortController().signal,
      jobId: job.id,
      requestId: reqRow.id,
      mine,
      ranked: [],
      aiScored: false,
      cfg: defaultScoringConfig(),
      lines: [],
      log: () => undefined,
      tracker: new ProgressTracker(db, job.id, mine),
      writing: Promise.resolve(),
    });
    expect(ok).toBe(false);
    expect((await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.jobId, job.id))).length).toBe(0);
  });

  it("does not save excluded or below minScore candidates", async () => {
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('TST-PARTIAL-3', 'تست', 'open', (select id from users limit 1)) returning id`);
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqRow.id, status: "running", query: "تست", profileSnapshot: defaultScoringConfig() }).returning();
    const mine = eq(discoveryJobs.id, job.id);
    const cfg = { ...defaultScoringConfig(), minScore: 50 };
    const ranked = [
      { raw: { name: "ضعیف", domain: "weak.ir", city: null, sources: ["ai:x"], evidence: ["x"], rank: null, existingSupplierId: null }, facts: { name: "ضعیف", domain: "weak.ir" }, score: 10, confidence: 0.5, breakdown: [], excluded: false, excludedReason: null, reason: "x" },
      { raw: { name: "رد", domain: "rej.ir", city: null, sources: ["ai:x"], evidence: ["x"], rank: null, existingSupplierId: null }, facts: { name: "رد", domain: "rej.ir" }, score: 90, confidence: 1, breakdown: [], excluded: true, excludedReason: "test", reason: "x" },
    ] as const;
    const ok = await savePartialOnDeadline(deps, {
      e: new JobStopped("زمان کشف تمام شد (بیش از ۸ دقیقه)", false),
      signal: new AbortController().signal,
      jobId: job.id,
      requestId: reqRow.id,
      mine,
      ranked: ranked as unknown as ReturnType<typeof rankAll>,
      aiScored: true,
      cfg,
      lines: [],
      log: () => undefined,
      tracker: new ProgressTracker(db, job.id, mine),
      writing: Promise.resolve(),
    });
    expect(ok).toBe(false);
  });

  it("saves ranked scores from pre-insights snapshot without requiring seoAnalysis on facts", async () => {
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('TST-PARTIAL-PI', 'تست', 'open', (select id from users limit 1)) returning id`);
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqRow.id, status: "running", query: "تست", profileSnapshot: defaultScoringConfig() }).returning();
    const mine = eq(discoveryJobs.id, job.id);
    const ranked = [{
      raw: { name: "قبل از insights", domain: "pre.ir", city: null, sources: ["google"], evidence: ["ok"], rank: 1, existingSupplierId: null },
      facts: { name: "قبل از insights", domain: "pre.ir", rank: 1, evidence: ["ok"], sources: ["google"], searchedSources: 1 },
      score: 81, confidence: 1, breakdown: [], excluded: false, excludedReason: null, reason: "رتبه نهایی",
    }];
    const ok = await savePartialOnDeadline(deps, {
      e: new JobStopped("زمان کشف تمام شد (بیش از ۸ دقیقه)", false),
      signal: new AbortController().signal,
      jobId: job.id,
      requestId: reqRow.id,
      mine,
      ranked: ranked as unknown as ReturnType<typeof rankAll>,
      aiScored: true,
      cfg: defaultScoringConfig(),
      lines: [],
      log: () => undefined,
      tracker: new ProgressTracker(db, job.id, mine),
      writing: Promise.resolve(),
    });
    expect(ok).toBe(true);
    const [c] = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.jobId, job.id));
    expect(c?.score).toBe(81);
    expect((c?.facts as { seoAnalysis?: unknown })?.seoAnalysis).toBeUndefined();
  });

  it("respects discovery.savePartialOnDeadline=false", async () => {
    await db.execute(sql`update settings set value = 'false'::jsonb where key = 'discovery.savePartialOnDeadline'`);
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('TST-PARTIAL-4', 'تست', 'open', (select id from users limit 1)) returning id`);
    const [job] = await db.insert(discoveryJobs).values({ requestId: reqRow.id, status: "running", query: "تست", profileSnapshot: defaultScoringConfig() }).returning();
    const mine = eq(discoveryJobs.id, job.id);
    const ranked = [{
      raw: { name: "فروش", domain: "shop.ir", city: null, sources: ["ai:x"], evidence: ["ok"], rank: null, existingSupplierId: null },
      facts: { name: "فروش", domain: "shop.ir" }, score: 70, confidence: 1, breakdown: [], excluded: false, excludedReason: null, reason: "مناسب",
    }];
    const ok = await savePartialOnDeadline(deps, {
      e: new JobStopped("زمان کشف تمام شد (بیش از ۸ دقیقه)", false),
      signal: new AbortController().signal,
      jobId: job.id,
      requestId: reqRow.id,
      mine,
      ranked,
      aiScored: true,
      cfg: defaultScoringConfig(),
      lines: [],
      log: () => undefined,
      tracker: new ProgressTracker(db, job.id, mine),
      writing: Promise.resolve(),
    });
    expect(ok).toBe(false);
    await db.execute(sql`update settings set value = 'true'::jsonb where key = 'discovery.savePartialOnDeadline'`);
  });
});