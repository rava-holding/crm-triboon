import { AI_BATCH } from "./scoring/rank";
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { defaultScoringConfig } from "@triboon/shared";
import { createServer } from "./server";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { ensureDefaultProfile } from "./scoring/profiles";
import { resetAiModelCache } from "./discovery/aisearch";
import { drainQueue } from "./discovery/runner";
import { reclaimStaleJobs, requestCancel } from "./discovery/queue";
import { useFetchTransportForTests } from "./lib/safe-fetch";
useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;
vi.mock("node:dns/promises", async (orig) => ({
  ...(await orig<typeof import("node:dns/promises")>()),
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
}));

type Search = { shops: { name: string; domain: string; city?: string; reason?: string }[]; cite: string[] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((r) => { resolve = r; }); return { promise, resolve }; };

describe.skipIf(!url)("discovery queue, parallel sources, ranking, clarification and cost estimate", () => {
  const { db, close } = createDb(url!);
  const secretKey = randomBytes(32);
  const deps = { db, secretKey, secureCookies: false };
  const { app } = createServer(deps);
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as any;
  let admin: string;

  // ---- شبکهٔ ساختگی: هر نوع پرسش مدل با متن system شناخته می‌شود ----
  let searches: Record<string, Search> = {};
  /** مدل‌هایی که هیچ‌وقت جواب نمی‌دهند (تا لغو یا مهلت) */
  let hang = new Set<string>();
  /** مدل‌هایی که ۴۰۳ می‌دهند (مسدود از این سرور) */
  let forbidden = new Set<string>();
  /** مدل‌هایی که اولین پاسخ جست‌وجویشان خالی است (خرابی گذرای ارائه‌دهنده) */
  let flaky = new Set<string>();
  /** عبارت‌هایی که پرسششان هیچ‌وقت جواب نمی‌دهد */
  let hangPhrases = new Set<string>();
  /** مدل‌هایی که امتیازدهی‌شان همیشه پاسخ خالی می‌دهد */
  let emptyScore = new Set<string>();
  let gate: Promise<void> | null = null;
  let calls: { kind: string; model: string; at: number; webResults?: number; size?: number; phrases?: string[] }[] = [];
  let queryGen: (userJson: any) => unknown = () => ({ queries: ["هیتر برقی"], specific: true });
  let crmKnown = new Set<string>();
  const chat = (content: unknown, citations: string[] = [], cost = 0.01, model = "x/m") => Response.json({
    model, choices: [{ message: { content: JSON.stringify(content), annotations: citations.map((c) => ({ type: "url_citation", url_citation: { url: c, title: "t" } })) } }],
    usage: { prompt_tokens: 100, completion_tokens: 50, cost },
  });
  const mockNetwork = () => vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    if (u.endsWith("/chat/completions")) {
      const body = JSON.parse(String(init?.body));
      const system: string = body.messages[0].content;
      const user = (() => { try { return JSON.parse(body.messages[1].content); } catch { return {}; } })(); // «ping» JSON نیست
      const kind = system.includes("sourcing researcher") ? "search" : system.includes("rate Iranian online stores") ? "score" : system.includes("INDEPENDENT SUPPLIERS") ? "query_gen" : system.includes("multiple-choice") ? "clarify" : "other";
      calls.push({ kind, model: body.model, at: Date.now(), webResults: body.plugins?.[0]?.max_results, size: user.stores?.length, phrases: user.searchPhrases });
      if (kind === "search") {
        if (gate) await gate;
        if (hang.has(body.model)) return new Promise<Response>(() => undefined);
        if (hangPhrases.has(user.searchPhrases?.[0])) return new Promise<Response>(() => undefined);
        if (flaky.delete(body.model)) return Response.json({ choices: [{ message: { content: "" } }] });
        if (forbidden.has(body.model)) return new Response(JSON.stringify({ success: false, error: "Access denied by security policy" }), { status: 403 });
        const s = searches[body.model];
        return s ? chat({ shops: s.shops }, s.cite) : chat({ shops: [] }, ["https://x.ir/"]);
      }
      if (kind === "score" && emptyScore.has(body.model)) return Response.json({ choices: [{ message: { content: "" } }] });
      if (kind === "score") return chat({ items: user.stores.map((st: { id: number }) => ({ id: st.id, answers: Object.fromEntries(user.criteria.map((c: { id: string }) => [c.id, { value: 0.8, note: "مرتبط" }])) })) });
      if (kind === "other" && forbidden.has(body.model)) return new Response(JSON.stringify({ success: false, error: "Access denied by security policy" }), { status: 403 });
      if (kind === "other" && body.messages[1].content === "ping") return chat({ ok: true });
      if (kind === "query_gen") return chat(queryGen(user), [], 0.01, body.model);
      if (kind === "clarify") return chat({ questions: [{ question: "چه نوع فروشنده‌ای؟", options: ["تولیدکننده", "عمده‌فروش", "خرده‌فروش"] }, { question: "چه حجمی؟", options: ["کم", "زیاد"] }] });
      return chat({});
    }
    if (u.endsWith("/models")) return Response.json({ data: [{ id: "a/model-a", name: "A", pricing: { prompt: "0.000001", completion: "0.000004" } }, { id: "b/model-b", name: "B", pricing: { prompt: "0.000002", completion: "0.00001" } }, { id: "b/model-b:batch", name: "B batch", pricing: {} }, { id: "c/model-c", name: "C", pricing: { prompt: "0.000001", completion: "0.000004" } }, { id: "d/model-d", name: "D", pricing: { prompt: "0.000001", completion: "0.000004" } }] });
    if (u.startsWith("https://crm.test/customers")) {
      const domain = new URL(u).searchParams.get("domain") ?? "";
      return crmKnown.has(domain) ? Response.json({ id: "c1", name: "مشتری" }) : new Response(null, { status: 404 });
    }
    const host = (() => { try { return new URL(u).hostname; } catch { return ""; } })();
    if (host.endsWith(".ir") || host.endsWith(".com")) return new Response("<html>ok</html>");
    throw new Error(`unexpected fetch ${u}`);
  });

  const setKey = (key: string, value: unknown) => req(`/api/settings/${key}`, { method: "PUT", cookie: admin, body: { value } });
  const newRequest = async (title: string) => (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title } }))).id as number;
  const vagueRequest = async () => {
    const title = "وسایل گرمایشی";
    const [p] = await db.execute<{id: number}>(sql`insert into products (name) values (${title}) on conflict (name) do update set name = excluded.name returning id`);
    const create = async () => (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title, productId: p.id, allowDuplicate: true } }))).id;
    // قاعدهٔ ابهام برای دو نیاز باز با نام یک محصول فعال می‌شود.
    await create();
    return create();
  };
  const sourcesOnly = (extra: Record<string, unknown>) => ({ torob: false, emalls: false, google: false, web: false, custom: false, ...extra });
  const start = (requestId: number, extra: Record<string, unknown> = {}, sources: Record<string, unknown> = { ai: true, aiModels: ["a/model-a"] }) =>
    req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId, overrides: { sources: sourcesOnly(sources) }, ...extra } });
  const state = async (requestId: number) => json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
  const waitStatus = async (requestId: number, until: (s: string) => boolean, ms = 8000) => {
    for (let t = 0; t < ms; t += 25) { const d = await state(requestId); if (d.job && until(d.job.status)) return d; await sleep(25); }
    throw new Error(`وضعیت کشف به مقصد نرسید: ${JSON.stringify((await state(requestId)).job?.status)}`);
  };
  const finished = (requestId: number) => waitStatus(requestId, (s) => s !== "running" && s !== "queued");
  const stubJob = async (requestId: number, over: Record<string, unknown>) => {
    const cfg = { ...defaultScoringConfig(), ...(over.checkpoint ? { maxResults: 1 } : {}), sources: { ...defaultScoringConfig().sources, ...sourcesOnly({ ai: true, aiModels: ["a/model-a"] }) } };
    const [row] = await db.execute<{ id: number }>(sql`insert into discovery_jobs (request_id, status, query, kind, profile_snapshot) values (${requestId}, 'queued', 'q', 'builtin', ${JSON.stringify(cfg)}::jsonb) returning id`);
    for (const [k, v] of Object.entries(over)) await db.execute(sql`update discovery_jobs set ${sql.raw(k)} = ${typeof v === "object" ? JSON.stringify(v) : v as never}${typeof v === "object" ? sql.raw("::jsonb") : sql.raw("")} where id = ${row.id}`);
    return row.id;
  };

  beforeAll(async () => {
    process.env.DISCOVERY_HEARTBEAT_MS = "100";
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    // این تست‌ها خواندن سایت را نمی‌سنجند و شبکه ساختگی است؛ پروفایل پیش‌فرض بی‌خواندن سایت می‌ماند
    await ensureDefaultProfile(db);
    await db.execute(sql`update scoring_profiles set config = jsonb_set(config, '{fetchSites}', 'false'::jsonb) where is_default`);
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await setKey("ai.openrouterApiKey", "sk-or-test");
    await setKey("ai.model", "x/default");
  });
  afterEach(async () => {
    vi.unstubAllGlobals(); searches = {}; hang = new Set(); forbidden = new Set(); gate = null; calls = []; crmKnown = new Set(); resetAiModelCache();
    queryGen = () => ({ queries: ["هیتر برقی"], specific: true });
    delete process.env.DISCOVERY_SOURCE_MS;
    await drainQueue(deps).catch(() => undefined);
  });
  afterAll(async () => { delete process.env.DISCOVERY_HEARTBEAT_MS; await close(); });

  it("allows only one active discovery per request, even when two starts race", async () => {
    mockNetwork();
    const hold = deferred(); gate = hold.promise;
    searches["a/model-a"] = { cite: ["https://s1.ir/"], shops: [{ name: "یک", domain: "s1.ir" }] };
    const id = await newRequest("هیتر تابشی برقی");
    const [r1, r2] = await Promise.all([start(id), start(id)]);
    expect([r1.status, r2.status].sort()).toEqual([202, 409]);
    const active = await db.execute<{ n: number }>(sql`select count(*)::int n from discovery_jobs where request_id = ${id} and active`);
    expect(active[0].n).toBe(1);
    hold.resolve();
    expect((await finished(id)).job.status).toBe("done");
    // بعد از پایان دوباره قابل‌شروع است
    expect((await start(id)).status).toBe(202);
    await finished(id);
  });

  it("reclaims abandoned jobs: retry, give up, or finish a pending cancel; leaves live ones alone", async () => {
    const ids = [await newRequest("الف الف"), await newRequest("ب ب"), await newRequest("ج ج"), await newRequest("د د")];
    const mk = async (rid: number, attempts: number, extra = "") => (await db.execute<{ id: number }>(sql`insert into discovery_jobs (request_id, status, query, attempts, heartbeat_at, cancel_requested) values (${rid}, 'running', 'q', ${attempts}, now() - interval '5 minutes', ${extra === "cancel"}) returning id`))[0].id;
    const retry = await mk(ids[0], 1), giveUp = await mk(ids[1], 3), cancelled = await mk(ids[2], 1, "cancel");
    const live = (await db.execute<{ id: number }>(sql`insert into discovery_jobs (request_id, status, query, attempts, heartbeat_at) values (${ids[3]}, 'running', 'q', 1, now()) returning id`))[0].id;
    await reclaimStaleJobs(db);
    const st = async (id: number) => (await db.execute<{ status: string }>(sql`select status from discovery_jobs where id = ${id}`))[0].status;
    expect(await st(retry)).toBe("queued");
    expect(await st(giveUp)).toBe("failed");
    expect(await st(cancelled)).toBe("cancelled");
    expect(await st(live)).toBe("running");
    // کار بسته‌شده از شمار «فعال» بیرون می‌رود و درخواست تازه ممکن است
    await db.execute(sql`update discovery_jobs set status = 'done' where id = ${live}`);
    expect((await db.execute<{ active: boolean }>(sql`select active from discovery_jobs where id = ${live}`))[0].active).toBe(false);
    await db.execute(sql`update discovery_jobs set status = 'cancelled' where id in (${retry})`);
  });

  it("cancels a running discovery that is held by another worker via the cancel flag", async () => {
    mockNetwork();
    hang = new Set(["a/model-a"]);
    const id = await newRequest("هیتر تابشی برقی");
    expect((await start(id)).status).toBe(202);
    await waitStatus(id, (s) => s === "running");
    const jobId = (await state(id)).job.id as number;
    // به‌جای مسیر API (که کارگر همین فرایند را فوری قطع می‌کند)، فقط پرچم را می‌گذاریم، مثل نمونهٔ دیگر سرور
    expect(await requestCancel(db, jobId)).toBe("requested");
    const d = await waitStatus(id, (s) => s === "cancelled");
    expect(d.job.log.join(" ")).toContain("لغو");
  });

  it("runs sources in parallel and times out only the slow one", async () => {
    mockNetwork();
    process.env.DISCOVERY_SOURCE_MS = "2500";
    hang = new Set(["b/model-b"]);
    searches["a/model-a"] = { cite: ["https://fast-shop.ir/"], shops: [{ name: "سریع", domain: "fast-shop.ir" }] };
    // مدل الف تا وقتی درخواست مدل ب نرسیده جواب نمی‌دهد؛ اگر سریالی بودند هیچ‌وقت به ب نمی‌رسیدیم
    const bSeen = deferred(); const origGate = gate;
    gate = (async () => { await origGate; await Promise.race([bSeen.promise, sleep(600)]); })();
    const watch = setInterval(() => { if (calls.some((c) => c.kind === "search" && c.model === "b/model-b")) bSeen.resolve(); }, 10);
    const id = await newRequest("هیتر تابشی برقی");
    await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["هیتر تابشی برقی"] } });
    expect((await start(id, {}, { ai: true, aiModels: ["a/model-a", "b/model-b"] })).status).toBe(202);
    const d = await finished(id);
    clearInterval(watch);
    expect(d.job.status).toBe("done");
    expect(d.candidates.map((c: any) => c.domain)).toEqual(["fast-shop.ir"]);
    expect(d.job.log.join(" ")).toMatch(/b\/model-b.*مهلت منبع تمام شد/);
    const runs = await db.execute<{ source: string; error: string | null }>(sql`select source, error from discovery_source_runs where job_id = ${d.job.id} order by source`);
    expect(runs.find((r) => r.source === "ai:a/model-a")?.error).toBeNull();
    expect(runs.find((r) => r.source === "ai:b/model-b")?.error).toContain("مهلت");
    expect(calls.filter(c => c.kind === "search" && c.model === "b/model-b")).toHaveLength(1);
  });

  it("resumes from the checkpoint and does not search a finished source again", async () => {
    mockNetwork();
    const id = await newRequest("هیتر تابشی برقی");
    await stubJob(id, { attempts: 1, checkpoint: { sources: { "ai:a/model-a": { ms: 5, found: [{ name: "ذخیره‌شده", city: null, domain: "saved-shop.ir", source: "ai:a/model-a", evidence: "از اجرای قبل" }] } } } });
    await drainQueue(deps);
    const d = await state(id);
    expect(d.job.status).toBe("done");
    expect(calls.filter((c) => c.kind === "search")).toHaveLength(0);
    expect(d.candidates.map((c: any) => c.domain)).toEqual(["saved-shop.ir"]);
    expect(d.job.log.join(" ")).toContain("نتیجهٔ اجرای قبلی");
  });

  it("asks all candidates in bounded batches and ranks sites with a CRM history criterion", async () => {
    mockNetwork();
    await setKey("crm.enabled", true); await setKey("crm.liveHttpEnabled", true); await setKey("crm.baseUrl", "https://crm.test"); await setKey("crm.apiToken", "tok");
    crmKnown = new Set(["shop-1.ir"]);
    const mkShops = (p: string) => Array.from({ length: 15 }, (_, i) => ({ name: `${p}${i}`, domain: `${p.toLowerCase()}-${i + 1}.ir` }));
    searches["a/model-a"] = { cite: ["https://shop-1.ir/"], shops: mkShops("Shop") };
    searches["b/model-b"] = { cite: ["https://other-1.ir/"], shops: mkShops("Other") };
    const id = await newRequest("هیتر تابشی برقی");
    expect((await start(id, {}, { ai: true, aiModels: ["a/model-a", "b/model-b"] })).status).toBe(202);
    const d = await finished(id);
    expect(d.job.status).toBe("done");
    expect(d.candidates).toHaveLength(30);
    const batches = calls.filter(c => c.kind === "score");
    expect(batches.every(c => c.size! > 0 && c.size! <= AI_BATCH)).toBe(true);
    expect(batches).toHaveLength(Math.ceil(30 / AI_BATCH));
    expect(batches.reduce((sum,c) => sum + c.size!, 0)).toBe(30);
    const crm = (domain: string) => d.candidates.find((c: any) => c.domain === domain).breakdown.find((b: any) => b.kind === "crm_history");
    expect(crm("shop-1.ir").skipped).toBeUndefined();
    expect(crm("shop-1.ir").value).toBe(1);
    expect(crm("shop-2.ir").skipped).toBe(true); // مشتری نبود: امتیاز دیگران رقیق نمی‌شود
    const a = d.candidates.find((c: any) => c.domain === "shop-1.ir").score, b = d.candidates.find((c: any) => c.domain === "shop-2.ir").score;
    expect(a).toBeGreaterThan(b);
    await setKey("crm.enabled", false);
  });

  it("searches each phrase separately, merges by domain and honours the web-results setting", async () => {
    mockNetwork();
    searches["a/model-a"] = { cite: ["https://wr-1.ir/", "https://wr-2.ir/"], shops: [{ name: "الف", domain: "wr-1.ir" }, { name: "ب", domain: "wr-2.ir" }] };
    const id = await newRequest("لوازم تحریر");
    await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["خودکار", "دفترچه", "مداد"] } });

    // برآورد: هر عبارت یک پرسش و نتایج وب بیشتر یعنی هزینهٔ بیشتر
    const planWith = async (webResults?: number) => json(await req(`/api/discovery/${id}/plan`, { method: "POST", cookie: admin, body: { overrides: { sources: sourcesOnly({ ai: true, aiModels: ["a/model-a"], ...(webResults ? { webResults } : {}) }) } } }));
    const base = await planWith(), more = await planWith(25);
    const item = (p: any) => p.estimate.items.find((i: any) => i.step === "ai_search:a/model-a");
    expect(base.webResults).toBe(8);
    expect(more.webResults).toBe(25);
    expect(item(base).calls).toBeGreaterThanOrEqual(3); // includes adaptive rounds
    expect(item(more).usd).toBeGreaterThan(item(base).usd);

    calls = [];
    expect((await start(id, {}, { ai: true, aiModels: ["a/model-a"], webResults: 12 })).status).toBe(202);
    const d = await finished(id);
    expect(d.job.status).toBe("done");
    const searchCalls = calls.filter((c) => c.kind === "search");
    expect(searchCalls.length).toBeLessThanOrEqual(item(base).calls);
    expect(searchCalls.slice(0, 3).map((c) => (c.phrases ?? []).join("|")).sort()).toEqual(["دفترچه", "مداد", "خودکار"].sort());
    expect(searchCalls.every((c) => c.webResults === 12)).toBe(true);
    expect(d.candidates.map((c: any) => c.domain).sort()).toEqual(["wr-1.ir", "wr-2.ir"]); // تکراری‌ها ادغام شدند
    // شاهد هر سه عبارتی که این فروشگاه را پیدا کردند نگه داشته می‌شود تا مدل امتیازدهی همه را ببیند
    const ev = d.candidates.find((c: any) => c.domain === "wr-1.ir").evidence as string;
    for (const phrase of ["خودکار", "دفترچه", "مداد"]) expect(ev).toContain(`«${phrase}»`);

    // خارج از بازه رد می‌شود
    expect((await start(id, {}, { ai: true, aiModels: ["a/model-a"], webResults: 99 })).status).toBe(400);
  });

  it("does not redispatch a paid search when an empty response leaves the charge uncertain", async () => {
    mockNetwork();
    searches["a/model-a"] = { cite: ["https://rt-1.ir/"], shops: [{ name: "الف", domain: "rt-1.ir" }] };
    flaky = new Set(["a/model-a"]);
    const id = await newRequest("لوازم تحریر");
    await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["خودکار"] } });
    calls = [];
    expect((await start(id)).status).toBe(202);
    const d = await finished(id);
    expect(d.job.status).toBe("failed");
    expect(calls.filter(c => c.kind === "search")).toHaveLength(1);
    expect(d.job.log.join(" ")).toContain("نامشخص");
    expect(d.candidates).toHaveLength(0);
  });

  it("keeps finished phrases when one phrase never answers (per-model time budget)", async () => {
    mockNetwork();
    process.env.DISCOVERY_AI_BUDGET_MS = "400";
    try {
      searches["a/model-a"] = { cite: ["https://hp-1.ir/"], shops: [{ name: "الف", domain: "hp-1.ir" }] };
      hangPhrases = new Set(["مداد"]);
      const id = await newRequest("لوازم تحریر");
      await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["خودکار", "مداد", "دفترچه"] } });
      expect((await start(id)).status).toBe(202);
      const d = await finished(id);
      expect(d.job.status).toBe("done");
      expect(d.candidates.map((c: any) => c.domain)).toEqual(["hp-1.ir"]);
      expect(d.job.log.join(" ")).toContain("مهلت زمانی تمام شد");
    } finally { delete process.env.DISCOVERY_AI_BUDGET_MS; hangPhrases = new Set(); }
  });

  it("does not substitute the query model for a failed pinned scoring model", async () => {
    mockNetwork();
    await setKey("ai.queryModel", "light/model");
    emptyScore = new Set(["x/default"]);
    try {
      searches["a/model-a"] = { cite: ["https://fb-9.ir/"], shops: [{ name: "الف", domain: "fb-9.ir" }] };
      const id = await newRequest("هیتر تابشی برقی");
      calls = [];
      expect((await start(id)).status).toBe(202);
      const d = await finished(id);
      expect(d.job.status).toBe("done");
      expect(calls.filter(c => c.kind === "score").map(c => c.model)).toEqual(["x/default"]);
      expect(d.candidates[0].breakdown.find((b: any) => b.kind === "ai").skipped).toBe(true);
    } finally { emptyScore = new Set(); await setKey("ai.queryModel", "openai/gpt-5.6-luna"); }
  });

  it("keeps the good phrases when one search fails, and fails only when all do", async () => {
    mockNetwork();
    const id = await newRequest("لوازم تحریر");
    await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["خودکار", "دفترچه"] } });
    searches["a/model-a"] = { cite: ["https://pf-1.ir/"], shops: [{ name: "الف", domain: "pf-1.ir" }] };
    let n = 0;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith("/chat/completions") && String(JSON.parse(String(init?.body)).messages[0].content).includes("sourcing researcher") && n++ === 0) return new Response("{}", { status: 500 });
      return real(input, init);
    });
    expect((await start(id)).status).toBe(202);
    const d = await finished(id);
    expect(d.job.status).toBe("done");
    expect(d.candidates.map((c: any) => c.domain)).toEqual(["pf-1.ir"]);
  });

  it("stops the smart steps once the confirmed budget is spent", async () => {
    mockNetwork();
    searches["a/model-a"] = { cite: ["https://s9.ir/"], shops: [{ name: "نه", domain: "s9.ir" }] };
    const id = await newRequest("هیتر تابشی برقی");
    const estimate = { usdMin: 0, usdTypical: 0.00001, usdMax: 0.00001, basis: "price", items: [] };
    const budgetCapUsd = estimate.usdMax * 1.5;
    await stubJob(id, { estimate });
    calls = [];
    await drainQueue(deps);
    const d = await state(id);
    expect(d.job.status).toBe("done");
    expect(d.job.progress?.outcome?.stopCode).toBe("budget");
    expect(calls.filter((c) => c.kind === "score")).toHaveLength(0);
    expect(calls.filter((c) => c.kind === "search")).toHaveLength(0);
    expect(d.job.log.join(" ")).toContain("سقف بودجهٔ تأییدشده");
    const usage = await db.execute<{ n: string; cost: string }>(sql`
      select count(*)::text n, coalesce(sum(cost_usd::numeric), 0)::text cost from ai_usage where job_id = ${d.job.id}
    `);
    expect(Number(usage[0]?.n ?? 0)).toBe(0);
    expect(Number(usage[0]?.cost ?? 0)).toBeLessThanOrEqual(budgetCapUsd + 1e-9);
    const searchSpend = await db.execute<{ credits: string }>(sql`
      select coalesce(sum(credits), 0)::text credits from search_usage where job_id = ${d.job.id}
    `);
    expect(Number(searchSpend[0]?.credits ?? 0)).toBe(0);
  });

  it("asks clarifying questions only for a vague need, then folds the answers into the queries", async () => {
    mockNetwork();
    queryGen = (user) => (user.brief ? { queries: ["بخاری برقی تولیدی"], specific: true } : { queries: [], specific: false, reason: "نوع و مشخصات کالا معلوم نیست" });
    const id = await vagueRequest();
    const plan = async () => json(await req(`/api/discovery/${id}/plan`, { method: "POST", cookie: admin, body: { overrides: { sources: sourcesOnly({ ai: true, aiModels: ["a/model-a"] }) } } }));
    const p1 = await plan();
    expect(p1.vague).toBe(true);
    expect(p1.questions.length).toBeGreaterThanOrEqual(2);
    expect(p1.questions[0].options.length).toBeGreaterThanOrEqual(2);
    expect(p1.estimate.items.map((i: any) => i.step)).toEqual(expect.arrayContaining(["query_gen", "ai_search:a/model-a"]));
    expect(p1.needsConfirm).toBe(true);

    const saved = await json(await req(`/api/discovery/${id}/brief`, { method: "PUT", cookie: admin, body: { answers: [{ question: p1.questions[0].question, answer: "تولیدکننده" }] } }));
    expect(saved.specific).toBe(true);
    expect(saved.searchQueries).toContain("بخاری برقی تولیدی");
    const p2 = await plan();
    expect(p2.vague).toBe(false);
    expect(p2.questions).toEqual([]);
    expect(p2.estimate.items.filter((i: any) => i.step === "query_gen").every((i: any) => i.label.includes("مکمل"))).toBe(true);

    // نیاز مشخص از اول سوال نمی‌پرسد
    queryGen = () => ({ queries: ["هیتر برقی"], specific: true });
    const clear = await newRequest("هیتر تابشی برقی دیواری");
    const p3 = await json(await req(`/api/discovery/${clear}/plan`, { method: "POST", cookie: admin, body: { overrides: { sources: sourcesOnly({ ai: true, aiModels: ["a/model-a"] }) } } }));
    expect(p3.vague).toBe(false);
    expect(p3.questions).toEqual([]);
  });

  it("estimates in dollars from model prices, then from real usage, and asks again when the cost grew", async () => {
    mockNetwork();
    const id = await newRequest("هیتر تابشی برقی");
    const body = { overrides: { sources: sourcesOnly({ ai: true, aiModels: ["a/model-a", "b/model-b"] }) } };
    const p = await json(await req(`/api/discovery/${id}/plan`, { method: "POST", cookie: admin, body }));
    expect(p.estimate.items.filter((i: any) => i.step.startsWith("ai_search:")).every((i: any) => i.basis === "price")).toBe(true);
    const steps = p.estimate.items.map((i: any) => i.step);
    expect(steps).toEqual(expect.arrayContaining(["ai_search:a/model-a", "ai_search:b/model-b", "discovery_score"]));
    expect(p.estimate.usdMin).toBeLessThan(p.estimate.usdTypical);
    expect(p.estimate.usdTypical).toBeLessThan(p.estimate.usdMax);
    // مدل گران‌تر برآورد بالاتری دارد
    const cost = (m: string) => p.estimate.items.find((i: any) => i.step === `ai_search:${m}`).usd;
    expect(cost("b/model-b")).toBeGreaterThan(cost("a/model-a"));

    // کاربر مبلغ خیلی کمی را پذیرفته بود ← باید دوباره تأیید بدهد
    const low = await start(id, { acceptedUsd: 0.0001 }, { ai: true, aiModels: ["a/model-a", "b/model-b"] });
    expect(low.status).toBe(409);
    const lowBody = await json(low);
    expect(lowBody.needsConfirm).toBe(true);
    expect(lowBody.estimate.usdTypical).toBeGreaterThan(0);

    // مبلغ پذیرفته‌شده ذخیره می‌شود و کشف شروع می‌شود
    const ok = await start(id, { acceptedUsd: p.estimate.usdTypical }, { ai: true, aiModels: ["a/model-a", "b/model-b"] });
    expect(ok.status).toBe(202);
    const d = await finished(id);
    expect(d.job.estimate.usdTypical).toBeGreaterThan(0);
    expect(d.job.costUsd).toBeGreaterThan(0);

    // حالا مصرف واقعی ثبت شده؛ بعد از چند اجرا برآورد از تاریخچه می‌آید
    await db.execute(sql`delete from ai_usage where purpose = 'ai_search' and model = 'a/model-a'`); // تست‌های دیگر هم مصرف ثبت می‌کنند
    for (let i = 0; i < 5; i++) await db.execute(sql`insert into ai_usage (purpose, model, prompt_tokens, completion_tokens, cost_usd) values ('ai_search', 'a/model-a', 1, 1, '0.05')`);
    const p2 = await json(await req(`/api/discovery/${id}/plan`, { method: "POST", cookie: admin, body: { overrides: { sources: sourcesOnly({ ai: true, aiModels: ["a/model-a"] }) } } }));
    expect(p2.estimate.basis).toBe("history");
    const search = p2.estimate.items.find((i: any) => i.step === "ai_search:a/model-a");
    expect(search.calls).toBeGreaterThan(0);
    expect(search.usd).toBeCloseTo(0.05 * search.calls, 3);
  });

  it("reports per-source feedback: suggestions, decisions, speed and cost", async () => {
    mockNetwork();
    searches["a/model-a"] = { cite: ["https://fb-1.ir/"], shops: [{ name: "الف", domain: "fb-1.ir" }, { name: "ب", domain: "fb-2.ir" }] };
    const id = await newRequest("هیتر تابشی برقی");
    expect((await start(id)).status).toBe(202);
    const d = await finished(id);
    const first = d.candidates[0].id as number;
    await req("/api/discovery/decide", { method: "POST", cookie: admin, body: { ids: [first], action: "reject" } });
    const stats = await json(await req("/api/discovery/stats", { cookie: admin }));
    const row = stats.rows.find((r: any) => r.source === "ai:a/model-a");
    expect(row.suggested).toBeGreaterThanOrEqual(2);
    expect(row.rejected).toBeGreaterThanOrEqual(1);
    expect(row.runs).toBeGreaterThanOrEqual(1);
    expect(row.costUsd).toBeGreaterThan(0);
  });
  it("builds query suggestions with the picked model, then the ai.queryModel setting, then the main model", async () => {
    mockNetwork();
    const id = await newRequest("هیتر تابشی برقی");
    const suggest = async (body: unknown = {}) => json(await req(`/api/discovery/${id}/suggest-queries`, { method: "POST", cookie: admin, body }));
    const used = () => calls.filter((c) => c.kind === "query_gen").map((c) => c.model);
    expect((await suggest()).model).toBe("openai/gpt-5.6-luna"); // پیش‌فرض خود تنظیم
    expect((await suggest({ model: "b/model-b" })).model).toBe("b/model-b");
    await setKey("ai.queryModel", "");
    expect((await suggest()).model).toBe("x/default"); // تنظیم خالی ← مدل اصلی
    await setKey("ai.queryModel", "a/model-a");
    expect((await suggest()).model).toBe("a/model-a");
    expect((await suggest({ model: "b/model-b" })).model).toBe("b/model-b"); // انتخاب کنار دکمه از تنظیمات قوی‌تر است
    expect(used()).toEqual(["openai/gpt-5.6-luna", "b/model-b", "x/default", "a/model-a"]); // repeated identical request replays the stored response
    expect((await req(`/api/discovery/${id}/suggest-queries`, { method: "POST", cookie: admin, body: { model: "bad model!" } })).status).toBe(400);
    await setKey("ai.queryModel", "");
  });
  it("lists OpenRouter models for the picker even before an API key is set", async () => {
    mockNetwork();
    await setKey("ai.openrouterApiKey", null);
    const list = await json(await req("/api/scoring/ai-models", { cookie: admin }));
    expect(list.map((m: any) => m.id).sort()).toEqual(["a/model-a", "b/model-b", "c/model-c", "d/model-d"]);
    expect(list.some((m: any) => m.id.endsWith(":batch"))).toBe(false); // نسخهٔ batch با جست‌وجوی زنده کار نمی‌کند
    await setKey("ai.openrouterApiKey", "sk-or-test");
  });
  it("applies the picked preparation model to questions, estimate, auto queries and brief, but not to search or scoring", async () => {
    mockNetwork();
    queryGen = (user) => (user.brief ? { queries: ["بخاری برقی"], specific: true } : { queries: [], specific: false, reason: "مبهم" });
    const sources = sourcesOnly({ ai: true, aiModels: ["a/model-a"] });
    const models = (kind: string) => calls.filter((c) => c.kind === kind).map((c) => c.model);

    // ۱) /plan روی نیاز مبهم: فقط سؤال و برآورد با مدل انتخاب‌شده، بدون تولید پولی عبارت
    const vague = await vagueRequest();
    const plan = await json(await req(`/api/discovery/${vague}/plan`, { method: "POST", cookie: admin, body: { queryModel: "b/model-b", overrides: { sources } } }));
    expect(plan.vague).toBe(true);
    expect(models("query_gen")).toEqual([]);
    expect(models("clarify")).toEqual(["b/model-b"]);
    expect(plan.estimate.items.find((i: any) => i.step === "query_gen").model).toBe("b/model-b");

    // ۲) /brief: ساخت دوبارهٔ عبارت‌ها با همان مدل
    await req(`/api/discovery/${vague}/brief`, { method: "PUT", cookie: admin, body: { queryModel: "b/model-b", answers: [{ question: "q", answer: "تولیدکننده" }] } });
    expect(models("query_gen")).toEqual(["b/model-b"]);

    // ۳) /start با کادر عبارت‌های خالی: عبارت‌ها با مدل انتخاب‌شده، ولی جست‌وجوی فروشگاه با مدل پروفایل
    calls = [];
    searches["a/model-a"] = { cite: ["https://pm-shop.ir/"], shops: [{ name: "الف", domain: "pm-shop.ir" }] };
    queryGen = () => ({ queries: ["هیتر برقی"], specific: true });
    const clear = await newRequest("هیتر تابشی برقی دیواری");
    expect((await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId: clear, queryModel: "b/model-b", overrides: { sources, maxResults: 1 } } })).status).toBe(202);
    await finished(clear);
    expect(models("query_gen")).toEqual(["b/model-b"]);
    expect([...new Set(models("search"))]).toEqual(["a/model-a"]);
    expect(models("score").every((m) => m === "x/default")).toBe(true);

    // ۴) مقدار نامعتبر
    for (const [path, method] of [[`/api/discovery/${clear}/plan`, "POST"], ["/api/discovery/start", "POST"], [`/api/discovery/${clear}/brief`, "PUT"]] as const) {
      const body = path.endsWith("start") ? { requestId: clear, queryModel: "bad model!" } : { queryModel: "bad model!", answers: [{ question: "q", answer: "a" }] };
      expect((await req(path, { method, cookie: admin, body })).status).toBe(400);
    }
  });
  it("names an approved supplier after the shop, falling back to the domain, and backfills old domain-named ones", async () => {
    mockNetwork();
    searches["a/model-a"] = { cite: ["https://nm-1.ir/"], shops: [{ name: "فروشگاه شقایق", domain: "nm-1.ir" }, { name: "nm-2.ir", domain: "nm-2.ir" }] };
    const id = await newRequest("هیتر تابشی برقی دیواری");
    expect((await start(id)).status).toBe(202);
    const d = await finished(id);
    await req("/api/discovery/decide", { method: "POST", cookie: admin, body: { ids: d.candidates.map((c: any) => c.id), action: "approve" } });
    const nameOf = async (domain: string) => (await db.execute<{ name: string }>(sql`select name from suppliers where domain = ${domain}`))[0]?.name;
    expect(await nameOf("nm-1.ir")).toBe("فروشگاه شقایق");
    expect(await nameOf("nm-2.ir")).toBe("nm-2.ir"); // نام معلوم نیست ← دامنه

    // مایگریشن: تأمین‌کنندهٔ قدیمیِ هم‌نام با دامنه، از نام کاندیدش نام می‌گیرد؛ نام دستی دست نمی‌خورد
    await db.execute(sql`update suppliers set name = domain where domain = 'nm-1.ir'`);
    await db.execute(sql`insert into suppliers (name, name_key, domain, source) values ('نام دستی', 'manual-name', 'manual-shop.ir', 'manual')`);
    const { readFileSync } = await import("node:fs");
    const sqlText = readFileSync(new URL("../drizzle/0039_supplier_names_from_discovery.sql", import.meta.url), "utf8");
    for (const stmt of sqlText.split("--> statement-breakpoint")) if (stmt.replace(/--.*$/gm, "").trim()) await db.execute(sql.raw(stmt));
    expect(await nameOf("nm-1.ir")).toBe("فروشگاه شقایق");
    expect(await nameOf("manual-shop.ir")).toBe("نام دستی");
  });
  it("remembers a model that was blocked with 403 and tells the user before the next run", async () => {
    mockNetwork();
    forbidden = new Set(["a/model-a"]);
    searches["b/model-b"] = { cite: ["https://ok-b.ir/"], shops: [{ name: "ب", domain: "ok-b.ir" }] };
    const id = await newRequest("هیتر تابشی برقی دیواری");
    expect((await start(id, {}, { ai: true, aiModels: ["a/model-a", "b/model-b"] })).status).toBe(202);
    const d = await finished(id);
    // نتیجهٔ هر منبع در پاسخ می‌آید: الف با ۴۰۳، ب موفق
    const runs = Object.fromEntries(d.job.runs.map((r: any) => [r.source, r]));
    expect(runs["ai:a/model-a"].error).toContain("۴۰۳");
    expect(runs["ai:a/model-a"].error).toContain("a/model-a");
    expect(runs["ai:b/model-b"].error).toBeNull();
    expect(d.job.runs.find((r: any) => r.source === "ai:b/model-b").found).toBe(1);

    // مدل مسدود در فهرست انتخابگر علامت می‌خورد و در /plan هشدار می‌آید
    const models = await json(await req("/api/scoring/ai-models", { cookie: admin }));
    expect(models.find((m: any) => m.id === "a/model-a").blocked).toBe(true);
    expect(models.find((m: any) => m.id === "b/model-b").blocked).toBeUndefined();
    const plan = await json(await req(`/api/discovery/${id}/plan`, { method: "POST", cookie: admin, body: { overrides: { sources: sourcesOnly({ ai: true, aiModels: ["a/model-a", "b/model-b"] }) } } }));
    expect(plan.blockedModels).toEqual(["a/model-a"]);

    // بعد از یک اجرای موفق با همان مدل، دیگر مسدود نیست
    forbidden = new Set();
    searches["a/model-a"] = { cite: ["https://ok-a.ir/"], shops: [{ name: "الف", domain: "ok-a.ir" }] };
    expect((await start(id, {}, { ai: true, aiModels: ["a/model-a"] })).status).toBe(202);
    await finished(id);
    const after = await json(await req("/api/scoring/ai-models", { cookie: admin }));
    expect(after.find((m: any) => m.id === "a/model-a").blocked).toBeUndefined();
  });
  it("flags a search model that answers without web sources (e.g. no citations) with a clear reason", async () => {
    mockNetwork();
    forbidden = new Set();
    searches["c/model-c"] = { cite: [], shops: [{ name: "ساختگی", domain: "fake-shop.ir" }] };
    searches["d/model-d"] = { cite: ["https://real-d.ir/"], shops: [{ name: "واقعی", domain: "real-d.ir" }] };
    const id = await newRequest("هیتر تابشی برقی دیواری");
    expect((await start(id, {}, { ai: true, aiModels: ["c/model-c", "d/model-d"] })).status).toBe(202);
    const d = await finished(id);
    const runs = Object.fromEntries(d.job.runs.map((r: any) => [r.source, r]));
    expect(runs["ai:c/model-c"].error).toMatch(/بدون وب.?سرچ/);
    const models = await json(await req("/api/scoring/ai-models", { cookie: admin }));
    const bad = models.find((m: any) => m.id === "c/model-c");
    expect(bad.blocked).toBe(true);
    expect(bad.problem).toContain("بدون منبع وب");
    expect(models.find((m: any) => m.id === "d/model-d")?.blocked).toBeUndefined();
    const plan = await json(await req(`/api/discovery/${id}/plan`, { method: "POST", cookie: admin, body: { overrides: { sources: sourcesOnly({ ai: true, aiModels: ["c/model-c", "d/model-d"] }) } } }));
    expect(plan.blockedModels).toEqual(["c/model-c"]);
    expect(plan.modelProblems["c/model-c"]).toContain("بدون منبع وب");
  });
  it("falls back to the light model when every search model is blocked, and logs it", async () => {
    mockNetwork();
    await setKey("ai.queryModel", "openai/gpt-5.6-luna"); // مدل سبک (پیش‌فرض خود تنظیم؛ تست‌های قبلی ممکن است خالی‌اش کرده باشند)
    forbidden = new Set(["a/model-a"]);
    searches["openai/gpt-5.6-luna"] = { cite: ["https://fb-shop.ir/"], shops: [{ name: "جایگزین", domain: "fb-shop.ir" }] };
    const id = await newRequest("هیتر تابشی برقی دیواری");
    expect((await start(id, {}, { ai: true, aiModels: ["a/model-a"] })).status).toBe(202);
    const d = await finished(id);
    expect(d.job.status).toBe("done");
    expect(d.candidates.map((c: any) => c.domain)).toEqual(["fb-shop.ir"]);
    expect(d.job.log.join(" ")).toContain("«openai/gpt-5.6-luna» دوباره جست‌وجو می‌شود");
    const runs = Object.fromEntries(d.job.runs.map((r: any) => [r.source, r]));
    expect(runs["ai:a/model-a"].error).toContain("۴۰۳");
    expect(runs["ai:openai/gpt-5.6-luna"].error).toBeNull();
    // منبع‌های برنامه‌ریزی‌شده (برای چیپ‌های زنده) شامل مدل جایگزین هم هست
    expect(d.job.planned).toEqual(["ai:a/model-a", "ai:openai/gpt-5.6-luna"]);
  });

  it("does not fall back when another search model already worked", async () => {
    mockNetwork();
    forbidden = new Set(["a/model-a"]);
    searches["b/model-b"] = { cite: ["https://only-b.ir/"], shops: [{ name: "ب", domain: "only-b.ir" }] };
    const id = await newRequest("هیتر تابشی برقی دیواری");
    expect((await start(id, {}, { ai: true, aiModels: ["a/model-a", "b/model-b"] })).status).toBe(202);
    const d = await finished(id);
    expect(d.job.log.join(" ")).not.toContain("دوباره جست‌وجو می‌شود");
    expect([...new Set(calls.filter((c) => c.kind === "search").map((c) => c.model))].sort()).toEqual(["a/model-a", "b/model-b"]);
  });

  it("shows model health with roles and tests one model with a status", async () => {
    mockNetwork();
    forbidden = new Set(["a/model-a"]);
    await setKey("ai.model", "x/default");
    await setKey("ai.queryModel", "openai/gpt-5.6-luna");
    const health = await json(await req("/api/integrations/ai/models-health", { cookie: admin }));
    expect(health.configured).toBe(true);
    const roles = Object.fromEntries(health.models.map((m: any) => [m.id, m.roles]));
    expect(roles["x/default"]).toContain("اصلی");
    expect(roles["openai/gpt-5.6-luna"]).toContain("کارهای سبک");
    const ok = await json(await req("/api/integrations/ai/test", { method: "POST", cookie: admin, body: { model: "b/model-b" } }));
    expect(ok).toMatchObject({ ok: true, status: "ok" });
    const blocked = await json(await req("/api/integrations/ai/test", { method: "POST", cookie: admin, body: { model: "a/model-a" } }));
    expect(blocked).toMatchObject({ ok: false, status: "blocked" });
    expect(blocked.message).toContain("«a/model-a»");
    expect((await req("/api/integrations/ai/test", { method: "POST", cookie: admin, body: { model: "bad model!" } })).status).toBe(400);
  });
  it("publishes structured progress for every stage, with counts, ticker and top results", async () => {
    mockNetwork();
    searches["a/model-a"] = { cite: ["https://pg-1.ir/"], shops: [{ name: "پیشرفت یک", domain: "pg-1.ir" }, { name: "پیشرفت دو", domain: "pg-2.ir" }] };
    const id = await newRequest("هیتر تابشی برقی دیواری");
    expect((await start(id)).status).toBe(202);
    const d = await finished(id);
    const p = d.job.progress;
    expect(p).toBeTruthy();
    expect(Object.keys(p.stages).sort()).toEqual(["enrich", "history", "insights", "merge", "save", "score", "search", "seo", "sites"]); // ترتیب نمایش با DISCOVERY_STAGES است (jsonb ترتیب کلیدها را نگه نمی‌دارد)
    expect(p.stages.history.state).toBe("skipped"); // تأمین‌کنندهٔ قبلیِ دارای سابقهٔ تهاتر نیست
    expect(p.stages.search.state).toBe("done");
    expect(p.stages.merge.state).toBe("done");
    expect(p.stages.sites.state).toBe("skipped"); // خواندن سایت‌ها در پروفایل پیش‌فرض خاموش است
    expect(p.stages.score.state).toBe("done");
    expect(p.stages.save.state).toBe("done");
    expect(p.stages.enrich.state).toMatch(/done|skipped/);
    // هر مرحله زمان شروع و پایان دارد و به ترتیب می‌آید
    expect(p.stages.search.endedAt).toBeLessThanOrEqual(p.stages.merge.startedAt + 5);
    expect(p.stages.search.total).toBe(1);
    expect(p.counts).toMatchObject({ found: 2, fresh: 2 });
    expect(p.counts.ranked).toBeGreaterThanOrEqual(1);
    expect(p.recent.map((x: any) => x.domain).sort()).toEqual(["pg-1.ir", "pg-2.ir"]);
    expect(p.recent[0].source).toBe("ai:a/model-a");
    expect(p.top.length).toBeGreaterThanOrEqual(1);
    expect(p.top[0]).toMatchObject({ domain: expect.stringMatching(/pg-/), score: expect.any(Number) });
    expect(p.costUsd).toBeGreaterThan(0);
    // پیام‌های هر مرحله برای مرور بعد از پایان نگه داشته می‌شود
    expect(p.stages.merge.notes.join(" ")).toContain("فروشگاه وب تازه");
  });

  it("stops the whole job when every search source errors instead of spending on later stages", async () => {
    mockNetwork();
    forbidden = new Set(["a/model-a"]);
    await setKey("ai.queryModel", ""); await setKey("ai.model", "");
    const id = await newRequest("هیتر تابشی برقی دیواری");
    await setKey("ai.model", "x/default");
    // مدل جایگزین هم مسدود: هیچ منبعی جواب نمی‌دهد
    forbidden = new Set(["a/model-a", "x/default"]);
    expect((await start(id)).status).toBe(202);
    const d = await finished(id);
    expect(d.job.status).toBe("failed");
    expect(d.job.log.join(" ")).toContain("کشف متوقف شد");
    expect(d.job.progress.stages.search.state).toBe("failed");
    for (const k of ["merge", "sites", "score", "seo", "save", "enrich"]) expect(["pending", "skipped", "failed"]).toContain(d.job.progress.stages[k].state);
    expect(d.candidates).toEqual([]);
  });

  it("coalesces rapid progress updates into few database writes", async () => {
    let writes = 0;
    const fakeDb = { update: () => ({ set: () => ({ where: async () => { writes++; } }) }) };
    const { ProgressTracker } = await import("./discovery/progress");
    const t = new ProgressTracker(fakeDb as never, 1, undefined);
    t.start("search");
    for (let i = 0; i < 50; i++) t.step("search", i, 50);
    await sleep(700);
    expect(writes).toBeLessThanOrEqual(2);
    t.finish("search", "تمام");
    await t.flush();
    expect(writes).toBeGreaterThanOrEqual(2);
    expect(t.p.stages.search).toMatchObject({ state: "done", detail: "تمام" });
  });
});
