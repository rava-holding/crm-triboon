import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { ensureDefaultProfile } from "./scoring/profiles";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";
import { parseJsonReply } from "./ai/llm";
import { isMarketplace, parseEmallsProducts, parseEmallsShops, shopDomainFromRedirectPage } from "./discovery/sources";
import { hitsToShops } from "./discovery/websearch";
import { searchWithAiModel } from "./discovery/aisearch";
import { buildNeed } from "./scoring/need";
import { offCrmAdapter } from "./integrations/crm";
import { useFetchTransportForTests } from "./lib/safe-fetch";
// شبکه در این تست ساختگی است (fetch جایگزین شده)؛ DNS واقعی لازم نیست
useFetchTransportForTests({ trustHost: () => true });

describe("pure helpers", () => {
  it("finds the shop domain in Torob's redirect page and ignores assets", () => {
    const html = `<html><link href="https://www.w3.org/1999/xlink"><script src="https://static.torob.com/x.js"></script>
      <a href="https://www.kgkala.ir/product/samsung?utm_source=torob">برو</a></html>`;
    expect(shopDomainFromRedirectPage(html)).toBe("kgkala.ir");
    expect(shopDomainFromRedirectPage("<html>no links</html>")).toBeNull();
  });
  it("unwraps redirectors and drops marketplaces", () => {
    const html = '<a href="https://relay.basalam.com/r?to=https%3A%2F%2Fshop-x.ir%2Fp%2F1&utm=1">x</a>';
    expect(shopDomainFromRedirectPage(html)).toBe("shop-x.ir");
    expect(isMarketplace("relay.basalam.com")).toBe(true);
    expect(isMarketplace("my-shop.ir")).toBe(false);
  });
  it("parses Emalls search and product pages (structure captured from the live site)", () => {
    const search = `<a class="prd-name" href="/%D9%85%D8%B4%D8%AE%D8%B5%D8%A7%D8%AA_x~id~26445812" target="_blank">میکروفون بی‌سیم Hollyland </a>`;
    expect(parseEmallsProducts(search)).toEqual([{ path: "/%D9%85%D8%B4%D8%AE%D8%B5%D8%A7%D8%AA_x~id~26445812", name: "میکروفون بی‌سیم Hollyland" }]);
    const click = "https://click.emalls.ir/click?itemid=26445812&exid=378545627&shopType=1&sId=abc";
    const reversed = [...click].reverse().join("").replace(/&/g, "&amp;");
    const page = `<div class="shop-row exId-378545627 shoptype-1" data-city="اصفهان-اصفهان" data-sname="دوربین ماهان" data-price="1">
      <span class="location-tag esrever" data-esrever="${reversed}">اصفهان</span></div>
      <div class="shop-row exId-1 shoptype-1" data-sname="بدون لینک"></div>`;
    expect(parseEmallsShops(page)).toEqual([{ name: "دوربین ماهان", city: "اصفهان", clickUrl: click }]);
  });
  it("turns search hits into unique shop domains without social networks", () => {
    const shops = hitsToShops([
      { link: "https://www.shop-a.ir/product/1", title: "میکروفون | فروشگاه الف - خرید" },
      { link: "https://shop-a.ir/other", title: "تکراری" },
      { link: "https://www.instagram.com/shop", title: "اینستاگرام" },
      { link: "https://shop-b.com", title: "فروشگاه ب" },
    ], "google", "میکروفون");
    expect(shops.map((x) => [x.domain, x.name])).toEqual([["shop-a.ir", "میکروفون"], ["shop-b.com", "فروشگاه ب"]]);
  });
  it("parses JSON replies with or without code fences", () => {
    expect(parseJsonReply('{"ok":true}')).toEqual({ ok: true });
    expect(parseJsonReply('نتیجه:\n```json\n{"items":[1]}\n```')).toEqual({ items: [1] });
    expect(() => parseJsonReply("نه JSON")).toThrow();
  });
  it("the CRM adapter is off by default", async () => {
    expect(offCrmAdapter.enabled).toBe(false);
    expect(await offCrmAdapter.findCustomer({ domain: "a.ir", businessName: "a" })).toBeNull();
    expect((await offCrmAdapter.ping()).ok).toBe(false);
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("web discovery with AI scoring", () => {
  const { db, close } = createDb(url!);
  const secretKey = randomBytes(32);
  const app = createApp({ db, secretKey, secureCookies: false });
  const realFetch = globalThis.fetch;
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;
  const login = async (u: string, p: string) => (await call("/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];
  let admin: string, sara: string, reqId: number, aiCalls = 0;

  /** ترب و OpenRouter با داده‌ای به شکل پاسخ‌های واقعی شبیه‌سازی می‌شوند؛ بقیهٔ fetchها (app.request) دست‌نخورده‌اند. */
  const mockNetwork = () => {
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input);
      if (u.includes("emalls.ir")) return new Response("");
      if (u.includes("api.torob.com/v4/base-product/search")) return Response.json({ results: [{ name1: "میکروفون گادفری", more_info_url: "https://api.torob.com/v4/base-product/details/?a=1", is_adv: false }, { name1: "تبلیغ", more_info_url: "https://api.torob.com/x", is_adv: true }] });
      if (u.includes("api.torob.com/v4/base-product/details")) return Response.json({ products_info: { result: [
        { shop_name: "فروشگاه الف", shop_name2: "تهران", shop_id: 1, page_url: "https://api.torob.com/redirect/1" },
        { shop_name: "فروشگاه ب", shop_name2: "شیراز", shop_id: 2, page_url: "https://api.torob.com/redirect/2" },
        { shop_name: "الف دوباره", shop_id: 1, page_url: "https://api.torob.com/redirect/1" },
      ] } });
      if (u.includes("api.torob.com/redirect/1")) return new Response('<a href="https://www.shop-alef.ir/p/1">x</a>');
      if (u.includes("api.torob.com/redirect/2")) return new Response('<a href="https://shop-be.com/p/2">x</a>');
      if (u.includes("openrouter.ai/api/v1/chat/completions")) {
        const body = JSON.parse(String(init?.body));
        // ساخت عبارت جست‌وجو جدا از امتیازدهی شمرده می‌شود
        if (body.messages[0].content.includes("search phrases") || body.messages[0].content.includes("INDEPENDENT SUPPLIERS")) {
          return Response.json({ choices: [{ message: { content: '{"queries":["میکروفون یقه‌ای"],"specific":true}' } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0 } });
        }
        if (body.messages[0].content.startsWith("You help classify purchase")) {
          return Response.json({ choices: [{ message: { content: '{"products":[],"categoryId":null,"uncertain":false}' } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0 } });
        }
        aiCalls++;
        expect(body.model).toBe("test/model");
        expect((init?.headers as Record<string, string>).authorization).toBe("Bearer sk-test");
        return Response.json({ choices: [{ message: { content: '{"items":[{"id":0,"answers":{"ai_relevance":{"value":0.91,"note":"فروشندهٔ مستقیم"}}},{"id":1,"answers":{"ai_relevance":{"value":0.2,"note":"نامرتبط"}}}]}' } }], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.4 } });
      }
      return realFetch(input, init);
    });
  };
  afterEach(() => vi.unstubAllGlobals());

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    // این تست‌ها خواندن سایت را نمی‌سنجند و شبکه ساختگی است؛ پروفایل پیش‌فرض بی‌خواندن سایت می‌ماند
    await ensureDefaultProfile(db);
    await db.execute(sql`update scoring_profiles set config = jsonb_set(config, '{fetchSites}', 'false'::jsonb) where is_default`);
    await db.insert(users).values({ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") });
    [admin, sara] = await Promise.all([login("admin", "admin-pass-123"), login("sara", "sara-pass-123")]);
    // این تست‌ها تحقیق شرکت‌ها را نمی‌سنجند (شبکهٔ ساختگی است و تحقیق اکنون پیش از امتیازدهی صبر می‌شود)
    await call("/settings/discovery.enrichTop", { method: "PUT", cookie: admin, body: { value: 0 } });
    reqId = (await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "میکروفون" } }))).id;
  });
  afterAll(() => close());

  const waitDone = async () => {
    for (let i = 0; i < 120; i++) {
      const r = await json(await call(`/discovery/${reqId}`, { cookie: sara }));
      if (r.job && !["queued", "running"].includes(r.job.status)) return r;
      await new Promise((r2) => setTimeout(r2, 100));
    }
    throw new Error("job did not finish");
  };

  it("finds shops via Torob without AI, then scores them with AI once configured", async () => {
    aiCalls = 0;
    mockNetwork();
    expect((await call("/discovery/start", { method: "POST", cookie: admin, body: { requestId: reqId, overrides: { sources: { torob: true, emalls: true, google: true, web: true, custom: true, ai: false } } } })).status).toBe(202);
    const first = await waitDone();
    expect(first.job.status).toBe("done");
    expect(first.job.aiScored).toBe(false);
    expect(first.candidates.map((c: any) => c.domain).sort()).toEqual(["shop-alef.ir", "shop-be.com"]);
    expect(first.candidates[0]).toMatchObject({ source: "torob", evidence: "میکروفون گادفری" });

    // تنظیم هوش مصنوعی و اجرای دوباره روی نیاز دیگر (کاندیدهای قبلی برای همین نیاز می‌مانند)
    await call("/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "sk-test" } });
    await call("/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "test/model" } });
    await call("/settings/ai.dailyCostCapUsd", { method: "PUT", cookie: admin, body: { value: 1 } });
    reqId = (await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "میکروفون دوم" } }))).id;
    await call("/discovery/start", { method: "POST", cookie: admin, body: { requestId: reqId, overrides: { sources: { torob: true, emalls: true, google: true, web: true, custom: true, ai: false } } } });
    const second = await waitDone();
    expect(second.job.aiScored).toBe(true);
    // دروازهٔ تطابق: فروشگاه با امتیاز مدل ۰٫۲ «نامرتبط» از فهرست نهایی حذف می‌شود؛ فروشگاه مرتبط می‌ماند.
    expect(second.candidates.map((c: any) => c.domain)).toEqual(["shop-alef.ir"]);
    expect(second.candidates.some((c: any) => c.domain === "shop-be.com")).toBe(false);
    expect(second.candidates[0].aiReason).toContain("فروشندهٔ مستقیم");
    expect(second.candidates[0].breakdown.find((b: any) => b.id === "ai_relevance")).toMatchObject({ value: 0.91, note: "فروشندهٔ مستقیم" });
    expect(aiCalls).toBe(1);
    expect(await json(await call("/integrations/ai/usage", { cookie: admin }))).toMatchObject({ configured: true, model: "test/model", spentTodayUsd: 0.4, capUsd: 1 });
  });

  it("stops calling the model once the daily cost cap is reached", async () => {
    aiCalls = 0;
    mockNetwork();
    await call("/settings/ai.dailyCostCapUsd", { method: "PUT", cookie: admin, body: { value: 0.3 } });
    const test = await json(await call("/integrations/ai/test", { method: "POST", cookie: admin, body: {} }));
    expect(test).toMatchObject({ ok: false });
    expect(test.message).toContain("سقف هزینه");
    // اگر سقف از اجرای قبلی همین فایل پر شده باشد، دیگر fetch امتیازدهی/تست زده نمی‌شود
    expect(aiCalls).toBeLessThanOrEqual(1);
    expect((await call("/integrations/ai/test", { method: "POST", cookie: sara, body: {} })).status).toBe(403);
  });

  it("adds Google results when a search provider is configured, skipping marketplaces", async () => {
    mockNetwork();
    const base = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).startsWith("https://www.googleapis.com/customsearch/v1")) {
        const u = new URL(String(input));
        expect(u.searchParams.get("cx")).toBe("cx-1");
        expect(u.searchParams.get("q")).toBe("خرید میکروفون سوم");
        return Response.json({ items: [{ link: "https://www.google-shop.ir/mic", title: "میکروفون - فروشگاه گوگلی" }, { link: "https://basalam.com/x/product/1", title: "باسلام" }] });
      }
      return base(input, init);
    });
    await call("/settings/discovery.webSearchProvider", { method: "PUT", cookie: admin, body: { value: "google_cse" } });
    await call("/settings/discovery.webSearchKey", { method: "PUT", cookie: admin, body: { value: "g-key" } });
    await call("/settings/discovery.googleCx", { method: "PUT", cookie: admin, body: { value: "cx-1" } });
    await call("/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "" } }); // بدون AI
    reqId = (await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "میکروفون سوم" } }))).id;
    await call("/discovery/start", { method: "POST", cookie: admin, body: { requestId: reqId, overrides: { sources: { torob: true, emalls: true, google: true, web: true, custom: true, ai: false } } } });
    const r = await waitDone();
    const bySource = Object.fromEntries(r.candidates.map((c: any) => [c.domain, c.source]));
    expect(bySource).toMatchObject({ "google-shop.ir": "google", "shop-alef.ir": "torob" });
    expect(Object.keys(bySource)).not.toContain("basalam.com");
    expect(r.job.log.join(" ")).toContain("بازارچه");
  });

  it("approving candidates creates suppliers and leads once; rejecting removes them from the queue", async () => {
    const r = await json(await call(`/discovery/${reqId}`, { cookie: sara }));
    const alef = r.candidates.find((c: any) => c.domain === "shop-alef.ir");
    expect((await json(await call("/discovery/decide", { method: "POST", cookie: sara, body: { ids: [alef.id], action: "approve" } })))).toMatchObject({ decided: 1, leadsCreated: 1 });
    expect((await json(await call("/discovery/decide", { method: "POST", cookie: sara, body: { ids: r.candidates.map((c: any) => c.id), action: "reject" } })))).toMatchObject({ decided: r.candidates.length - 1 }); // الف دیگر در انتظار نیست
    expect((await json(await call(`/discovery/${reqId}`, { cookie: sara }))).candidates).toEqual([]);
    const board = await json(await call(`/leads/board?requestId=${reqId}`, { cookie: sara }));
    expect(board.columns.queued.cards.map((c: any) => c.supplierName)).toEqual(["فروشگاه الف"]);
  });

  it("ignores per-run source overrides from specialists (cost control) and refuses closed requests", async () => {
    // کارشناس نمی‌تواند منبع‌ها را برای یک اجرا عوض کند؛ همان تنظیم پروفایل اعمال می‌شود
    const res = await call("/discovery/start", { method: "POST", cookie: sara, body: { requestId: reqId, overrides: { sources: { torob: true, google: true, web: true, ai: false } } } });
    expect([202, 409]).toContain(res.status);
    if (res.status === 202) {
      const job = (await json(await call(`/discovery/${reqId}`, { cookie: sara }))).job;
      const used = (await db.execute<{ s: any }>(sql`select profile_snapshot->'sources' s from discovery_jobs where id = ${job.id}`))[0].s;
      expect(used.torob).toBe(false);
    }
    await db.execute(sql`update barter_requests set status = 'cancelled' where id = ${reqId}`);
    expect((await call("/discovery/start", { method: "POST", cookie: admin, body: { requestId: reqId } })).status).toBe(409);
    expect((await call(`/requests/${reqId}/leads`, { method: "POST", cookie: admin, body: { supplierIds: ["00000000-0000-4000-8000-000000000000"] } })).status).toBe(409);
    await db.execute(sql`update barter_requests set status = 'open' where id = ${reqId}`);
  });

  it("saves a web candidate as a supplier without a lead and keeps it out of the queue", async () => {
    const [job] = await db.execute<{ id: number }>(sql`insert into discovery_jobs (request_id, status, query) values (${reqId}, 'done', 'q') returning id`);
    const [cand] = await db.execute<{ id: number }>(sql`insert into discovery_candidates (job_id, request_id, name, domain, source, score) values (${job.id}, ${reqId}, 'فروشگاه ذخیره', 'saved-later.ir', 'torob', 70) returning id`);
    const r = await json(await call("/discovery/save", { method: "POST", cookie: sara, body: { ids: [cand.id] } }));
    expect(r).toMatchObject({ saved: 1 });
    const [sup] = await db.execute<{ id: string }>(sql`select id from suppliers where domain = 'saved-later.ir'`);
    expect(sup).toBeTruthy();
    expect((await db.execute<{ n: number }>(sql`select count(*)::int n from leads where supplier_id = ${sup.id}`))[0].n).toBe(0);
    expect((await db.execute<{ status: string }>(sql`select status from discovery_candidates where id = ${cand.id}`))[0].status).toBe("saved");
    expect(await db.execute(sql`select domain from company_profiles where domain = 'saved-later.ir'`)).toHaveLength(0);
    // دوباره ذخیره‌کردن همان ردیف بی‌اثر است
    expect(await json(await call("/discovery/save", { method: "POST", cookie: sara, body: { ids: [cand.id] } }))).toMatchObject({ saved: 0 });
  });
  it("caps the final results by the per-run maxResults override", async () => {
    mockNetwork();
    reqId = (await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "میکروفون سقف" } }))).id;
    expect((await call("/discovery/start", { method: "POST", cookie: admin, body: { requestId: reqId, overrides: { maxResults: 1, sources: { torob: true, emalls: true, google: true, web: true, custom: true, ai: false } } } })).status).toBe(202);
    const r = await waitDone();
    expect(r.job.status).toBe("done");
    expect(r.candidates).toHaveLength(1);
  });

  it("asks the AI search to skip already known domains and sizes it by the result target", async () => {
    await call("/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "sk-test" } });
    await call("/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "test/model" } });
    await call("/settings/ai.dailyCostCapUsd", { method: "PUT", cookie: admin, body: { value: 0 } });
    const realFetch2 = globalThis.fetch;
    let body: any;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes("openrouter.ai/api/v1/chat/completions")) {
        body = JSON.parse(String(init?.body));
        return Response.json({ model: "test/model", choices: [{ message: { content: '{"shops":[]}', annotations: [{ type: "url_citation", url_citation: { url: "https://a.ir/x" } }] } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
      }
      return realFetch2(input, init);
    });
    const needCtx = buildNeed("میکروفون", null, [], null, false, [], ["خرید میکروفون"]);
    await searchWithAiModel({ db, secretKey, secureCookies: false }, "test/model", needCtx, ["خرید میکروفون"], reqId, () => {}, { resultTarget: 5, knownDomains: ["old-shop.ir", "old-shop.ir"] });
    const user = JSON.parse(body.messages[1].content);
    expect(user.alreadyKnownDomains).toEqual(["old-shop.ir"]);
    expect(body.messages[0].content).toContain("alreadyKnownDomains");
    expect(body.messages[0].content).toContain("at most 8 shops");
  });

});
