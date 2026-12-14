import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "./server";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { resolveQueries } from "./discovery/queries";

const url = process.env.TEST_DATABASE_URL;

describe("resolveQueries", () => {
  it("prefers saved queries, then the title, and uses the product only without a title", () => {
    expect(resolveQueries({ title: "هیتر", product: "تجهیزات فضای باز", searchQueries: ["هیتر تابشی برقی", "هیتر تابشی برقی ", "patio heater"] })).toEqual(["هیتر تابشی برقی", "patio heater"]);
    expect(resolveQueries({ title: "هیتر تابشی", product: "تجهیزات فضای باز", searchQueries: [] })).toEqual(["هیتر تابشی"]);
    expect(resolveQueries({ title: "", product: "میکروفون", searchQueries: [] })).toEqual(["میکروفون"]);
  });
});

describe.skipIf(!url)("search queries before discovery", () => {
  const { db, close } = createDb(url!);
  const { app } = createServer({ db, secretKey: randomBytes(32), secureCookies: false });
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as any;
  const realFetch = globalThis.fetch;
  let admin: string, searched: string[] = [], aiReply = "";

  /** شبیه‌سازی شبکه: عبارت‌هایی که به ترب رفته ثبت می‌شوند و پاسخ مدل قابل تعیین است. */
  const mockNetwork = () => vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    if (u.includes("api.torob.com/v4/base-product/search")) { searched.push(new URL(u).searchParams.get("q")!); return Response.json({ results: [] }); }
    if (u.includes("emalls.ir")) return new Response("");
    if (u.includes("openrouter.ai")) return Response.json({ choices: [{ message: { content: aiReply } }], usage: { prompt_tokens: 50, completion_tokens: 10, cost: 0.001 } });
    return realFetch(input, init);
  });
  const newRequest = async (title: string, extra: Record<string, unknown> = {}) => (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title, ...extra } }))).id as number;
  const start = (requestId: number, extra: Record<string, unknown> = {}) => req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId, overrides: { sources: { torob: true, emalls: true, google: true, web: true, custom: true, ai: false } }, ...extra } });
  const waitJob = async (requestId: number) => {
    for (let i = 0; i < 50; i++) {
      const d = await json(await req(`/api/discovery/${requestId}`, { cookie: admin }));
      if (d.job && !["queued", "running"].includes(d.job.status)) return d;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("کشف تمام نشد");
  };
  const setKey = (key: string, value: unknown) => req(`/api/settings/${key}`, { method: "PUT", cookie: admin, body: { value } });

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
  });
  afterEach(() => { vi.unstubAllGlobals(); searched = []; });
  afterAll(async () => { await close(); });

  it("searches the product and the request title, and reports weak results", async () => {
    mockNetwork();
    const [p] = await db.execute<{ id: number }>(sql`insert into products (name) values ('تجهیزات فضای باز') returning id`);
    const id = await newRequest("هیتر تابشی برقی", { productId: p.id });
    expect((await start(id)).status).toBe(202);
    const d = await waitJob(id);
    expect(searched).toEqual(["تجهیزات فضای باز", "هیتر تابشی برقی"]);
    expect(d.candidates).toHaveLength(0);
    expect(d.job.log.join(" ")).toContain("۰ فروشگاه وب تازه");
  });

  it("blocks non-searchable needs until forced, without AI", async () => {
    mockNetwork();
    const id = await newRequest("وجه نقد");
    const r = await start(id);
    expect(r.status).toBe(409);
    expect(await json(r)).toMatchObject({ needsDetail: true });
    expect((await json(await req(`/api/discovery/${id}`, { cookie: admin }))).job.status).toBe("cancelled");
    expect((await start(id, { force: true })).status).toBe(202);
    await waitJob(id);
  });

  it("generates, saves and reuses AI queries, tracking usage per request", async () => {
    mockNetwork();
    expect((await setKey("ai.openrouterApiKey", "sk-or-v1-abc")).status).toBe(200);
    await setKey("ai.model", "test/model");
    aiReply = '{"queries":["میکروفون یقه‌ای بی‌سیم","lavalier microphone"],"specific":true}';
    const id = await newRequest("میکروفون برای استودیو");
    const suggestion = await json(await req(`/api/discovery/${id}/suggest-queries`, { method: "POST", cookie: admin, body: {} }));
    expect(suggestion).toMatchObject({ source: "ai", specific: true });
    expect((await json(await req(`/api/requests/${id}`, { cookie: admin }))).searchQueries).toEqual([]); // پیشنهاد ذخیره نمی‌شود

    expect((await start(id)).status).toBe(202);
    await waitJob(id);
    expect(searched).toEqual(["میکروفون برای استودیو", "میکروفون یقه ای بی سیم"]);
    expect((await json(await req(`/api/requests/${id}`, { cookie: admin }))).searchQueries).toContain("میکروفون یقه ای بی سیم");

    const report = await json(await req(`/api/integrations/ai/usage/report?purpose=query_gen&requestId=${id}`, { cookie: admin }));
    expect(report.totals.calls).toBe(3);

    searched = [];
    expect((await start(id)).status).toBe(202); // عبارت ذخیره‌شده دوباره از AI پرسیده نمی‌شود
    await waitJob(id);
    expect((await json(await req(`/api/integrations/ai/usage/report?purpose=query_gen&requestId=${id}`, { cookie: admin }))).totals.calls).toBe(report.totals.calls + 1); // one adaptive complement, no regeneration of saved queries
  });

  it("stops a need the model calls vague, and a saved query unblocks it", async () => {
    mockNetwork();
    aiReply = '{"queries":["مواد خوراکی"],"specific":false,"reason":"نوع خوراکی مشخص نیست"}';
    const id = await newRequest("مواد خوراکی");
    const r = await start(id);
    expect(r.status).toBe(409);
    expect((await json(r)).reason).toBe("نوع خوراکی مشخص نیست");
    expect((await json(await req(`/api/requests/${id}`, { cookie: admin }))).searchQueries).toEqual([]);
    expect(await json(await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["زعفران سرگل", " زعفران سرگل "] } }))).toEqual({ searchQueries: ["زعفران سرگل"] });
    expect((await start(id)).status).toBe(202);
    await waitJob(id);
    expect(searched).toEqual(["زعفران سرگل"]);
  });

  it("falls back to the title when the model fails, and trims or rejects bad API keys", async () => {
    mockNetwork();
    aiReply = "not json";
    const id = await newRequest("دریل شارژی صنعتی");
    expect((await start(id)).status).toBe(202);
    await waitJob(id);
    expect(searched).toEqual(["دریل شارژی صنعتی"]);

    expect((await setKey("ai.openrouterApiKey", "   ")).status).toBe(400);
    expect((await setKey("ai.openrouterApiKey", "sk or v1")).status).toBe(400);
    expect((await setKey("ai.openrouterApiKey", "کلید")).status).toBe(400);
    expect((await setKey("ai.openrouterApiKey", "  sk-or-v1-good\n")).status).toBe(200);
  });

  it("drops foreign stores, retries without site text when blocked, and keeps get_discovery small", async () => {
    await setKey("ai.openrouterApiKey", "sk-or-v1-abc");
    const id = await newRequest("پمپ آب خانگی");
    await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["پمپ آب خانگی"] } });
    const sub = await json(await req(`/api/discovery/${id}/submit`, { method: "POST", cookie: admin, body: { candidates: [
      { name: "بانینگز", domain: "bunnings.com.au" }, { name: "پمپ ایران", domain: "pump-iran.ir", siteText: "x".repeat(500) }, { name: "پمپ کام", domain: "pumpshop.com" },
    ], method: { queries: ["q"], sourcesVisited: [], steps: ["s"] } } }));
    expect(sub.accepted).toBe(2);

    let calls = 0; const bodies: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      if (!String(input).includes("openrouter.ai")) return realFetch(input, init);
      calls++; bodies.push(String(init?.body));
      if (String(init?.body).includes("xxxxx")) return new Response("<html><title>Attention Required</title></html>", { status: 403 });
      return Response.json({ choices: [{ message: { content: '{"items":[{"id":0,"answers":{"ai_relevance":{"value":0.8}}}]}' } }], usage: { prompt_tokens: 5, completion_tokens: 5, cost: 0.0001 } });
    });
    const r = await json(await req("/api/integrations/ai/compare", { method: "POST", cookie: admin, body: { requestId: id, models: ["m/a"] } }));
    expect(r.summary[0]).toMatchObject({ ok: true, siteOmitted: true });
    expect(calls).toBe(2);

    // مدلی که پاسخ موفق ولی بی‌امتیاز می‌دهد مبنای مقایسه نمی‌شود و نمونهٔ پاسخش برمی‌گردد
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      if (!String(input).includes("openrouter.ai")) return realFetch(input, init);
      const empty = JSON.parse(String(init?.body)).model.startsWith("m/empty");
      return Response.json({ choices: [{ message: { content: empty ? '{"stores":[]}' : '{"items":[{"id":0,"answers":{"ai_relevance":{"value":0.8}}}]}' } }], usage: { prompt_tokens: 5, completion_tokens: 5, cost: 0.0001 } });
    });
    const c = await json(await req("/api/integrations/ai/compare", { method: "POST", cookie: admin, body: { requestId: id, models: ["m/empty", "m/b", "m/empty2"] } }));
    expect(c.summary[0]).toMatchObject({ answered: 0, replyPreview: '{"stores":[]}' });
    expect(c.summary[1]).toMatchObject({ ok: true, answered: 1, meanAbsDiffVsFirst: 0 });
    expect(c.summary[2]).toMatchObject({ answered: 0, meanAbsDiffVsFirst: null });
  });
});
