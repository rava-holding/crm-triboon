import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { siteTexts } from "./db/schema";
import { useFetchTransportForTests } from "./lib/safe-fetch";
import { clearSiteTextCache, fetchSiteText, fetchSites, registerSiteCache } from "./scoring/site";
useFetchTransportForTests();

vi.mock("node:dns/promises", async (orig) => ({
  ...(await orig<typeof import("node:dns/promises")>()),
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
}));

const html = (body: string) => new Response(`<html><body>${body}</body></html>`, { headers: { "content-type": "text/html" } });
const filler = "متن نمونهٔ فروشگاه برای عبور از آستانهٔ متن کم. ".repeat(12);
const realFetch = globalThis.fetch;
const hits: string[] = [];

function stubSite(pages: Record<string, string>) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const u = new URL(String(input));
    hits.push(u.pathname);
    if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
    const body = pages[u.pathname];
    return body === undefined ? new Response("", { status: 404 }) : html(body);
  }) as typeof fetch;
}

afterEach(() => { globalThis.fetch = realFetch; hits.length = 0; clearSiteTextCache(); registerSiteCache(null); delete process.env.SITE_CACHE; });

describe("خواندن چندصفحه‌ای سایت", () => {
  it("صفحهٔ تماس و درباره را هم می‌خواند و دیگر لینک‌ها را نه", async () => {
    stubSite({
      "/": `${filler}<a href="/contact-us">تماس</a><a href="/about">درباره ما</a><a href="/blog">وبلاگ</a><a href="https://other.com/contact">x</a>`,
      "/contact-us": `${filler} تلفن ۰۲۱۱۲۳۴`,
      "/about": `${filler} اینماد`,
      "/blog": "نباید خوانده شود",
    });
    const text = await fetchSiteText("shop.example.com");
    expect(text).toContain("تلفن ۰۲۱۱۲۳۴");
    expect(text).toContain("اینماد");
    expect(hits).not.toContain("/blog");
  });

  it("سقف دو زیرصفحه", async () => {
    stubSite({
      "/": `${filler}<a href="/contact">1</a><a href="/about">2</a><a href="/about-team">3</a><a href="/contact-sales">4</a>`,
      "/contact": filler, "/about": filler, "/about-team": filler, "/contact-sales": filler,
    });
    await fetchSiteText("shop.example.com");
    expect(hits.filter((p) => p !== "/" && p !== "/robots.txt")).toHaveLength(2);
  });

  it("فاصلهٔ بین درخواست‌های یک دامنه رعایت می‌شود", async () => {
    process.env.SITE_DOMAIN_GAP_MS = "120";
    stubSite({ "/": `${filler}<a href="/contact">تماس</a>`, "/contact": filler });
    const t0 = Date.now();
    await fetchSiteText("slow.example.com");
    delete process.env.SITE_DOMAIN_GAP_MS;
    // robots + صفحهٔ اصلی + تماس = سه درخواست ⇒ دست‌کم دو فاصله
    expect(Date.now() - t0).toBeGreaterThanOrEqual(220);
  });
});

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("کش ماندگار متن سایت", () => {
  const { db, close } = createDb(url!);
  beforeAll(async () => { await runMigrations(db); });
  afterAll(async () => { await close(); });

  it("با پاک‌شدن حافظه دوباره از پایگاه‌داده می‌خواند و درخواست نمی‌زند", async () => {
    process.env.SITE_CACHE = "1";
    registerSiteCache(db);
    stubSite({ "/": filler });
    const first = await fetchSiteText("persist.example.com");
    expect(first).toContain("متن نمونه");
    const before = hits.length;
    clearSiteTextCache(); // مثل ری‌استارت
    const second = await fetchSiteText("persist.example.com");
    expect(second).toBe(first);
    expect(hits.length).toBe(before);
    await db.delete(siteTexts);
  });

  it("سایت کند بقیه را معطل نمی‌کند و در بودجهٔ زمانی کنار می‌رود", async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = new URL(String(input));
      if (u.hostname === "hang.example.com") return new Promise<Response>(() => undefined);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      return u.pathname === "/" ? html(filler) : new Response("", { status: 404 });
    }) as typeof fetch;
    process.env.SITE_DOMAIN_GAP_MS = "0";
    const t0 = Date.now();
    const got = await fetchSites(["hang.example.com", "ok1.example.com", "ok2.example.com"], 2, undefined, { budgetMs: 2000, perSiteMs: 300 });
    delete process.env.SITE_DOMAIN_GAP_MS;
    expect(Date.now() - t0).toBeLessThan(1800);
    expect([...got.keys()].sort()).toEqual(["ok1.example.com", "ok2.example.com"]);
  });
});
