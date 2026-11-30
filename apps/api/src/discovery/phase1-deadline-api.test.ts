import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { defaultScoringConfig } from "@triboon/shared";
import { savePartialOnDeadline, JobStopped } from "./runner";
import { discoveryJobs, discoveryCandidates } from "../db/schema";
import { ProgressTracker } from "./progress";
import type { AppDeps } from "../context";

const url = process.env.TEST_DATABASE_URL;

/** یکپارچگی: ذخیرهٔ deadline → job.done + checkpoint.partial + API partialRun */
describe.skipIf(!url)("deadline partial save API integrity", () => {
  const { db, close } = createDb(url!);
  let app: ReturnType<typeof createServer>["app"];
  let admin: string;
  let deps: AppDeps;

  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as Record<string, unknown>;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    deps = { db, secretKey: randomBytes(32), secureCookies: false };
    ({ app } = createServer(deps));
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await db.execute(sql`insert into settings (key, value) values ('discovery.savePartialOnDeadline', 'true'::jsonb) on conflict (key) do update set value = excluded.value`);
  });
  afterAll(async () => { await close(); });

  it("exposes partialRun on GET after partial deadline persist", async () => {
    const requestId = (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "تست deadline API" } }))).id as number;
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "running", query: "تست", profileSnapshot: defaultScoringConfig() }).returning();
    const mine = eq(discoveryJobs.id, job.id);
    const ranked = [{
      raw: { name: "فروش", domain: "partial-api.ir", city: null, sources: ["ai:google/gemini-2.5-flash"], evidence: ["ok"], rank: null, existingSupplierId: null },
      facts: { name: "فروش", domain: "partial-api.ir" }, score: 72, confidence: 1, breakdown: [], excluded: false, excludedReason: null, reason: "مناسب",
    }];
    const lines: string[] = [];
    expect(await savePartialOnDeadline(deps, {
      e: new JobStopped("زمان کشف تمام شد (بیش از ۸ دقیقه)", false),
      signal: new AbortController().signal,
      jobId: job.id,
      requestId,
      mine,
      ranked,
      aiScored: true,
      cfg: { ...defaultScoringConfig(), minScore: 30 },
      lines,
      log: (m) => lines.push(m),
      tracker: new ProgressTracker(db, job.id, mine),
      writing: Promise.resolve(),
    })).toBe(true);

    const [j] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, job.id));
    expect(j.status).toBe("done");
    expect((j.checkpoint as { partial?: boolean }).partial).toBe(true);
    expect((await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.jobId, job.id))).length).toBe(1);

    const view = await json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
    const jobDto = view.job as { status: string; partialRun: boolean; partialReason: string | null };
    expect(jobDto.status).toBe("done");
    expect(jobDto.partialRun).toBe(true);
    expect(jobDto.partialReason).toBe("deadline");
    expect((view.candidates as { domain: string }[]).some((c) => c.domain === "partial-api.ir")).toBe(true);
  });
});