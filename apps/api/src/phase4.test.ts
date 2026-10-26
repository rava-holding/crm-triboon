import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";
import { parseJsonReply } from "./ai/llm";
import { shopDomainFromRedirectPage } from "./discovery/sources";
import { offCrmAdapter } from "./integrations/crm";

describe("pure helpers", () => {
  it("finds the shop domain in Torob's redirect page and ignores assets", () => {
    const html = `<html><link href="https://www.w3.org/1999/xlink"><script src="https://static.torob.com/x.js"></script>
      <a href="https://www.kgkala.ir/product/samsung?utm_source=torob">برو</a></html>`;
    expect(shopDomainFromRedirectPage(html)).toBe("kgkala.ir");
    expect(shopDomainFromRedirectPage("<html>no links</html>")).toBeNull();
  });
  it("parses JSON replies with or without code fences", () => {
    expect(parseJsonReply('{"ok":true}')).toEqual({ ok: true });
    expect(parseJsonReply('نتیجه:\n```json\n{"items":[1]}\n```')).toEqual({ items: [1] });
    expect(() => parseJsonReply("نه JSON")).toThrow();
  });
  it("the CRM adapter is off by default", async () => {
    expect(offCrmAdapter.enabled).toBe(false);
    expect(await offCrmAdapter.findCustomer({ domain: "a.ir", name: "a" })).toBeNull();
    expect((await offCrmAdapter.ping()).ok).toBe(false);
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("web discovery with AI scoring", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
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
      if (u.includes("api.torob.com/v4/base-product/search")) return Response.json({ results: [{ name1: "میکروفون گادفری", more_info_url: "https://api.torob.com/v4/base-product/details/?a=1", is_adv: false }, { name1: "تبلیغ", more_info_url: "https://api.torob.com/x", is_adv: true }] });
      if (u.includes("api.torob.com/v4/base-product/details")) return Response.json({ products_info: { result: [
        { shop_name: "فروشگاه الف", shop_name2: "تهران", shop_id: 1, page_url: "https://api.torob.com/redirect/1" },
        { shop_name: "فروشگاه ب", shop_name2: "شیراز", shop_id: 2, page_url: "https://api.torob.com/redirect/2" },
        { shop_name: "الف دوباره", shop_id: 1, page_url: "https://api.torob.com/redirect/1" },
      ] } });
      if (u.includes("api.torob.com/redirect/1")) return new Response('<a href="https://www.shop-alef.ir/p/1">x</a>');
      if (u.includes("api.torob.com/redirect/2")) return new Response('<a href="https://shop-be.com/p/2">x</a>');
      if (u.includes("openrouter.ai/api/v1/chat/completions")) {
        aiCalls++;
        const body = JSON.parse(String(init?.body));
        expect(body.model).toBe("test/model");
        expect((init?.headers as Record<string, string>).authorization).toBe("Bearer sk-test");
        return Response.json({ choices: [{ message: { content: '{"items":[{"id":0,"relevance":91,"reason":"فروشندهٔ مستقیم"},{"id":1,"relevance":20,"reason":"نامرتبط"}]}' } }], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.4 } });
      }
      return realFetch(input, init);
    });
  };
  afterEach(() => vi.unstubAllGlobals());

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.insert(users).values({ username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") });
    [admin, sara] = await Promise.all([login("admin", "admin-pass-123"), login("sara", "sara-pass-123")]);
    reqId = (await json(await call("/requests", { method: "POST", cookie: sara, body: { title: "میکروفون" } }))).id;
  });
  afterAll(() => close());

  const waitDone = async () => {
    for (let i = 0; i < 40; i++) {
      const r = await json(await call(`/discovery/${reqId}`, { cookie: sara }));
      if (r.job?.status !== "running") return r;
      await new Promise((r2) => setTimeout(r2, 100));
    }
    throw new Error("job did not finish");
  };

  it("finds shops via Torob without AI, then scores them with AI once configured", async () => {
    mockNetwork();
    expect((await call("/discovery/start", { method: "POST", cookie: sara, body: { requestId: reqId } })).status).toBe(202);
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
    await call("/discovery/start", { method: "POST", cookie: sara, body: { requestId: reqId } });
    const second = await waitDone();
    expect(second.job.aiScored).toBe(true);
    expect(second.candidates.map((c: any) => [c.domain, c.score, c.aiReason])).toEqual([["shop-alef.ir", 91, "فروشندهٔ مستقیم"], ["shop-be.com", 20, "نامرتبط"]]);
    expect(aiCalls).toBe(1);
    expect(await json(await call("/integrations/ai/usage", { cookie: admin }))).toMatchObject({ configured: true, model: "test/model", spentTodayUsd: 0.4, capUsd: 1 });
  });

  it("stops calling the model once the daily cost cap is reached", async () => {
    mockNetwork();
    await call("/settings/ai.dailyCostCapUsd", { method: "PUT", cookie: admin, body: { value: 0.3 } });
    const test = await json(await call("/integrations/ai/test", { method: "POST", cookie: admin, body: {} }));
    expect(test).toMatchObject({ ok: false });
    expect(test.message).toContain("سقف هزینه");
    expect(aiCalls).toBe(1);
    expect((await call("/integrations/ai/test", { method: "POST", cookie: sara, body: {} })).status).toBe(403);
  });

  it("approving candidates creates suppliers and leads once; rejecting removes them from the queue", async () => {
    const r = await json(await call(`/discovery/${reqId}`, { cookie: sara }));
    const [alef, be] = [r.candidates.find((c: any) => c.domain === "shop-alef.ir"), r.candidates.find((c: any) => c.domain === "shop-be.com")];
    expect((await json(await call("/discovery/decide", { method: "POST", cookie: sara, body: { ids: [alef.id], action: "approve" } })))).toEqual({ decided: 1, leadsCreated: 1 });
    expect((await json(await call("/discovery/decide", { method: "POST", cookie: sara, body: { ids: [alef.id, be.id], action: "reject" } })))).toMatchObject({ decided: 1 }); // الف دیگر در انتظار نیست
    expect((await json(await call(`/discovery/${reqId}`, { cookie: sara }))).candidates).toEqual([]);
    const board = await json(await call(`/leads/board?requestId=${reqId}`, { cookie: sara }));
    expect(board.columns.new.cards.map((c: any) => c.supplierName)).toEqual(["shop-alef.ir"]);
  });
});
