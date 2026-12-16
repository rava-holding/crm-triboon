import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";
import { useFetchTransportForTests } from "./lib/safe-fetch";
useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("scoring profiles and discovery customisation", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;
  const login = async (u: string, p: string) => (await call("/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];

  let mgr: string, sara: string, org: string, reqId: number, supA: string, supB: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [a] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    await db.insert(users).values([
      { username: "mgr", name: "کوشا", role: "manager", passwordHash: await hashPassword("mgr-pass-123") },
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: a.id, passwordHash: await hashPassword("org-pass-123") },
    ]);
    [mgr, sara, org] = await Promise.all([login("mgr", "mgr-pass-123"), login("sara", "sara-pass-123"), login("org1", "org-pass-123")]);
    await db.execute(sql`insert into categories (name) values ('صوتی')`);
    const [cat] = await db.execute<{ id: number }>(sql`select id from categories limit 1`);
    await db.execute(sql`insert into products (name, category_id) values ('میکروفون', ${cat.id})`);
    const [p] = await db.execute<{ id: number }>(sql`select id from products limit 1`);
    [{ id: supA }, { id: supB }] = await db.execute<{ id: string }>(sql`insert into suppliers (name, name_key, domain, source) values ('عمده صوت', 'omdeh', 'omdeh-sound.ir', 'manual'), ('فروشگاه دوم', 'dovom', 'second.ir', 'manual') returning id`);
    await db.execute(sql`insert into supplier_products (supplier_id, product_id) values (${supA}, ${p.id}), (${supB}, ${p.id})`);
    reqId = (await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "میکروفون استودیو", productId: p.id } }))).id;
  });
  afterAll(() => close());

  it("creates a default profile lazily and lets only managers edit profiles", async () => {
    const list = await json(await call("/scoring/profiles", { cookie: sara }));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "استاندارد", isDefault: true, version: 1 });
    expect(list[0].config.criteria.map((c: any) => c.id)).toContain("product_match");
    expect((await call("/scoring/profiles", { method: "POST", cookie: sara, body: { name: "من" } })).status).toBe(403);
    expect((await call("/scoring/profiles", { cookie: org })).status).toBe(403);
    const cat = await json(await call("/scoring/catalog", { cookie: sara }));
    expect(cat.kinds.length).toBeGreaterThan(10);
    expect(cat.templates.map((t: any) => t.key)).toContain("trusted_wholesale");
  });

  it("creates from a template, versions edits, sanitises input, and protects the default", async () => {
    const created = await json(await call("/scoring/profiles", { method: "POST", cookie: mgr, body: { name: "عمده‌فروش", templateKey: "trusted_wholesale" } }));
    expect(created.config.fetchSites).toBe(true);
    const upd = await json(await call(`/scoring/profiles/${created.id}`, { method: "PUT", cookie: mgr, body: { config: { criteria: [{ kind: "keyword", label: "گارانتی", weight: 500, params: { keywords: ["گارانتی"] } }, { kind: "evil" }], minScore: 999 } } }));
    expect(upd.version).toBe(2);
    expect(upd.config.criteria).toHaveLength(1);
    expect(upd.config.criteria[0].weight).toBe(100);
    expect(upd.config.minScore).toBe(100);
    const [aud] = await db.execute<{ n: number }>(sql`select count(*)::int n from audit_log where entity = 'scoring_profile' and action = 'update'`);
    expect(aud.n).toBe(1);
    const dup = await json(await call(`/scoring/profiles/${created.id}/duplicate`, { method: "POST", cookie: mgr, body: {} }));
    expect(dup.name).toContain("کپی");
    const all = await json(await call("/scoring/profiles", { cookie: mgr }));
    const def = all.find((p: any) => p.isDefault);
    expect((await call(`/scoring/profiles/${def.id}`, { method: "DELETE", cookie: mgr, body: {} })).status).toBe(400);
    expect((await call(`/scoring/profiles/${created.id}/default`, { method: "POST", cookie: mgr, body: {} })).status).toBe(200);
    expect((await json(await call("/scoring/profiles", { cookie: mgr }))).filter((p: any) => p.isDefault)).toHaveLength(1);
    expect((await call(`/scoring/profiles/${def.id}`, { method: "DELETE", cookie: mgr, body: {} })).status).toBe(200); // حالا پیش‌فرض نیست
    expect((await json(await call("/scoring/profiles", { cookie: mgr }))).map((p: any) => p.id)).not.toContain(def.id);
  });

  it("previews how a changed config reorders internal candidates and explains each score", async () => {
    const base = (await json(await call("/scoring/catalog", { cookie: mgr }))).templates.find((t: any) => t.key === "balanced").config;
    const keyword = { kind: "keyword", id: "kw1", label: "عمده", weight: 80, params: { keywords: ["عمده"], scopes: ["name"], match: "any" } };
    const before = await json(await call("/scoring/preview", { method: "POST", cookie: sara, body: { requestId: reqId, config: base } }));
    const after = await json(await call("/scoring/preview", { method: "POST", cookie: sara, body: { requestId: reqId, config: { ...base, criteria: [...base.criteria, keyword] } } }));
    expect(after[0].name).toBe("عمده صوت");
    expect(after[0].breakdown.find((b: any) => b.label === "عمده")).toMatchObject({ value: expect.any(Number), note: expect.stringContaining("یافت شد") });
    expect(before).toHaveLength(2);
    // پروفایلی که کلمه را الزامی می‌کند، تأمین‌کنندهٔ بدون آن را حذف می‌کند
    const strict = await json(await call("/scoring/preview", { method: "POST", cookie: sara, body: { requestId: reqId, config: { ...base, criteria: [...base.criteria, { ...keyword, mode: "required" }] } } }));
    expect(strict.map((c: any) => c.name)).toEqual(["عمده صوت"]);
    // GET با پروفایل انتخابی (profileId) همان منطق را اجرا می‌کند
    const prof = await json(await call("/scoring/profiles", { method: "POST", cookie: mgr, body: { name: "آزمایشی", config: base } }));
    expect((await json(await call(`/requests/${reqId}/candidates?profileId=${prof.id}`, { cookie: sara }))).length).toBe(2);
  });

  it("reads a site live for a single domain and rescoring never deletes candidates", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (u: any, init?: any) => {
      if (String(u).includes("omdeh-sound.ir")) return new Response("<html><body>عمده فروشی تجهیزات صوتی - نماد اعتماد enamad.ir - گارانتی معتبر</body></html>", { headers: { "content-type": "text/html" } });
      return real(u, init);
    });
    useFetchTransportForTests({ trustHost: (h) => h.endsWith("omdeh-sound.ir") });
    try {
      const cfg = { criteria: [{ kind: "site_signal", id: "e", label: "اینماد", weight: 50, params: { signal: "enamad" } }, { kind: "keyword", id: "k", label: "عمده", weight: 50, params: { keywords: ["عمده"], scopes: ["site"] } }], fetchSites: true };
      const res = await json(await call("/scoring/preview-domain", { method: "POST", cookie: sara, body: { requestId: reqId, config: cfg, domain: "https://www.omdeh-sound.ir/x" } }));
      expect(res).toMatchObject({ domain: "omdeh-sound.ir", existing: true, siteRead: true, score: 100 });
      expect(res.breakdown.map((b: any) => b.value)).toEqual([1, 1]);

      // کاندید در انتظار + امتیازدهی دوباره با پروفایل سخت‌گیر
      const [job] = await db.execute<{ id: number }>(sql`insert into discovery_jobs (request_id, status, query) values (${reqId}, 'done', 'q') returning id`);
      await db.execute(sql`insert into discovery_candidates (job_id, request_id, name, domain, source, score, facts) values (${job.id}, ${reqId}, 'سایت الف', 'omdeh-sound.ir', 'torob', 50, '{"sources":["torob"],"rank":0,"evidence":["میکروفون"]}'::jsonb), (${job.id}, ${reqId}, 'سایت ب', 'blocked.ir', 'torob', 50, '{"sources":["torob"],"rank":1,"evidence":[]}'::jsonb)`);
      const prof = await json(await call("/scoring/profiles", { method: "POST", cookie: mgr, body: { name: "سخت", config: { ...cfg, excludeDomains: ["blocked.ir"] } } }));
      const r = await json(await call(`/discovery/${reqId}/rescore`, { method: "POST", cookie: sara, body: { profileId: prof.id } }));
      expect(r).toMatchObject({ rescored: 1, hidden: 1, profile: "سخت" });
      const state = await json(await call(`/discovery/${reqId}`, { cookie: sara }));
      expect(state.candidates.map((c: any) => [c.domain, c.score])).toEqual([["omdeh-sound.ir", 100], ["blocked.ir", 0]]);
      expect(state.candidates[1].aiReason).toContain("رد شد");
    } finally { vi.unstubAllGlobals(); vi.restoreAllMocks(); useFetchTransportForTests(); }
  });

  it("stores the effective profile on agent tasks and shows the user's criteria to the agent", async () => {
    const prof = await json(await call("/scoring/profiles", { method: "POST", cookie: mgr, body: { name: "برای ایجنت", config: { criteria: [{ kind: "ai", id: "direct", label: "فروشندهٔ مستقیم", weight: 60, params: { prompt: "آیا مستقیم می‌فروشد؟" } }, { kind: "keyword", id: "kw", label: "گارانتی", weight: 40, params: { keywords: ["گارانتی"] } }], extraQueries: ["عمده {product}"] } } }));
    await call("/settings/discovery.mode", { method: "PUT", cookie: (await login("admin", "admin-pass-123")), body: { value: "agent" } });
    const start = await call("/discovery/start", { method: "POST", cookie: sara, body: { requestId: reqId, profileId: prof.id, overrides: { extraKeywords: [{ word: "اینماد", weight: 20 }], minScore: 10 } } });
    expect(start.status).toBe(202);
    const tasks = await json(await call("/discovery/tasks", { cookie: sara }));
    expect(tasks).toHaveLength(1);
    expect(tasks[0].scoring.criteria.map((c: any) => c.label)).toEqual(["فروشندهٔ مستقیم", "گارانتی", "کلمه: اینماد"]);
    expect(tasks[0].scoring.extraQueries).toEqual(["عمده {product}"]);
    const submit = await json(await call(`/discovery/${reqId}/submit`, { method: "POST", cookie: sara, body: {
      client: "Claude", method: { queries: ["q"], sourcesVisited: ["a.ir"], steps: ["s"] },
      candidates: [{ name: "الف", domain: "a-shop.ir", criteria: [{ id: "direct", value: 0.9, note: "مستقیم" }], siteText: "گارانتی دو ساله و اینماد دارد" }, { name: "ب", domain: "b-shop.ir", criteria: [{ id: "direct", value: 0.1 }], siteText: "فقط قیمت" }],
    } }));
    // کاندید «ب» زیر حداقل امتیاز همین اجرا (۱۰) است و نمی‌آید
    expect(submit.accepted).toBe(1);
    const state = await json(await call(`/discovery/${reqId}`, { cookie: sara }));
    const a = state.candidates.find((c: any) => c.domain === "a-shop.ir");
    expect(a.score).toBeGreaterThan(50);
    expect(state.candidates.some((c: any) => c.domain === "b-shop.ir")).toBe(false);
    expect(state.job.log.join(" ")).toContain("بعد از فیلتر پروفایل «برای ایجنت»");
    expect(a.breakdown.find((x: any) => x.id === "kw")).toMatchObject({ value: 1 });
    expect(state.job).toMatchObject({ profileName: "برای ایجنت" });
  });
});
