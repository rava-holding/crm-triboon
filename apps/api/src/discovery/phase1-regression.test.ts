import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { resetAiModelCache } from "./aisearch";
import { useFetchTransportForTests } from "../lib/safe-fetch";
import { enqueueJob, JobConflict, requestCancel } from "./queue";
import { discoveryJobs, discoveryCandidates } from "../db/schema";
import { defaultScoringConfig } from "@triboon/shared";

useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("discovery phase1 regression", () => {
  const { db, close } = createDb(url!);
  let app: ReturnType<typeof createServer>["app"];
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as any;
  let admin: string;
  let orCalls = 0;

  const mockFetch = (mode: "403" | "429-then-ok" | "ok") => vi.stubGlobal("fetch", async (input: string | URL | Request, _init?: RequestInit) => {
    const u = String(input);
    if (u.includes("openrouter.ai") && u.endsWith("/chat/completions")) {
      orCalls++;
      if (mode === "403") return new Response(JSON.stringify({ error: { message: "Access denied" } }), { status: 403, headers: { "content-type": "application/json" } });
      if (mode === "429-then-ok" && orCalls === 1) return new Response(JSON.stringify({ error: { message: "rate" } }), { status: 429, headers: { "content-type": "application/json", "retry-after": "1" } });
      return Response.json({
        model: "google/gemini-2.5-flash",
        choices: [{ message: { content: JSON.stringify({ shops: [{ name: "فروش", domain: "shop.ir", reason: "ok" }] }), annotations: [{ type: "url_citation", url_citation: { url: "https://shop.ir/x", title: "t" } }] } }],
        usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.001 },
      });
    }
    if (u.includes("openrouter.ai") && u.endsWith("/models")) return Response.json({ data: [{ id: "google/gemini-2.5-flash", name: "G" }] });
    return new Response("<html>ok</html>");
  });

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    ({ app } = createServer({ db, secretKey: randomBytes(32), secureCookies: false }));
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await req("/api/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "sk-test" } });
    await req("/api/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "google/gemini-2.5-flash" } });
    await req("/api/settings/discovery.enrichTop", { method: "PUT", cookie: admin, body: { value: 0 } });
    await req("/api/settings/seo.checkTop", { method: "PUT", cookie: admin, body: { value: 0 } });
    await req("/api/settings/discovery.expandSavedBuyQuery", { method: "PUT", cookie: admin, body: { value: false } });
  });
  afterEach(() => { vi.unstubAllGlobals(); orCalls = 0; resetAiModelCache(); });
  afterAll(async () => { await close(); });

  it("surfaces Persian user message on 403 in job log", async () => {
    mockFetch("403");
    const id = (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "کیبورد" } }))).id;
    expect((await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId: id, overrides: { sources: { torob: false, emalls: false, google: false, web: false, custom: false, ai: true, aiModels: ["google/gemini-2.5-flash"] } } } })).status).toBe(202);
    let job: any;
    for (let i = 0; i < 80; i++) {
      const d = await json(await req(`/api/discovery/${id}`, { cookie: admin }));
      if (d.job?.status === "failed") { job = d.job; break; }
      await new Promise((r) => setTimeout(r, 25));
    }
    const log = job?.log?.join(" ") ?? "";
    expect(log).toContain("جست‌وجو روی همهٔ منبع‌های فعال ناموفق بود");
    expect(log).toMatch(/۴۰۳|403|در دسترس نیست/);
    expect(orCalls).toBeGreaterThanOrEqual(1);
  });

  it("completes discovery when the first provider response is 429 and later calls succeed", async () => {
    mockFetch("429-then-ok");
    const id = (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "لوازم تحریر" } }))).id;
    expect((await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId: id, overrides: { maxResults: 1, sources: { torob: false, emalls: false, google: false, web: false, custom: false, ai: true, aiModels: ["google/gemini-2.5-flash"] } } } })).status).toBe(202);
    const deadline = Date.now() + 12_000;
    while (Date.now() < deadline) {
      const d = await json(await req(`/api/discovery/${id}`, { cookie: admin }));
      if (d.job?.status === "done") {
        expect(orCalls).toBeGreaterThanOrEqual(2);
        expect(d.candidates.some((c: any) => c.domain === "shop.ir")).toBe(true);
        return;
      }
      if (d.job?.status === "failed") throw new Error(JSON.stringify(d.job.log));
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error("timeout");
  });

  it("prevents concurrent active jobs for one request", async () => {
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('CONC-1', 'تست', 'open', (select id from users limit 1)) returning id`);
    const requestId = reqRow.id;
    const cfg = defaultScoringConfig();
    const a = await enqueueJob(db, { requestId, query: "a", profileSnapshot: cfg, status: "queued" });
    await db.update(discoveryJobs).set({ status: "running" }).where(eq(discoveryJobs.id, a));
    await expect(enqueueJob(db, { requestId, query: "b", profileSnapshot: cfg, status: "queued" })).rejects.toBeInstanceOf(JobConflict);
  });

  it("cancels queued discovery via requestCancel", async () => {
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('CAN-1', 'تست', 'open', (select id from users limit 1)) returning id`);
    const jobId = await enqueueJob(db, { requestId: reqRow.id, query: "x", profileSnapshot: defaultScoringConfig(), status: "queued" });
    expect(await requestCancel(db, jobId)).toBe("cancelled");
    const [j] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, jobId));
    expect(j.status).toBe("cancelled");
  });

  it("does not duplicate candidates for same request domain", async () => {
    const [reqRow] = await db.execute<{ id: number }>(sql`insert into barter_requests (code, title, status, created_by) values ('DUP-1', 'تست', 'open', (select id from users limit 1)) returning id`);
    const requestId = reqRow.id;
    const [j1] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", profileSnapshot: defaultScoringConfig() }).returning();
    const [j2] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", profileSnapshot: defaultScoringConfig() }).returning();
    const row = { requestId, name: "فروش", domain: "dup.ir", source: "ai:x", score: 70, aiReason: "x" };
    await db.insert(discoveryCandidates).values({ ...row, jobId: j1.id });
    await db.insert(discoveryCandidates).values({ ...row, jobId: j2.id }).onConflictDoNothing();
    const n = await db.select().from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.domain, "dup.ir")));
    expect(n).toHaveLength(1);
  });
});