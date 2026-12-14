import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "./server";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { enrichDomain, extractContacts, groundedProfileName } from "./discovery/enrich";
import { useFetchTransportForTests } from "./lib/safe-fetch";
useFetchTransportForTests();

vi.mock("node:dns/promises", async (orig) => ({ ...(await orig<typeof import("node:dns/promises")>()), lookup: async () => [{ address: "93.184.216.34", family: 4 }] }));

const url = process.env.TEST_DATABASE_URL;
const HOME = `<html><body>
  <a href="tel:02188776655">تلفن</a> <a href="tel:+989121234567">موبایل</a> <a href="mailto:Info@shop.ir?subject=x">ایمیل</a>
  <a href="https://instagram.com/shop_ir/">اینستا</a> <a href="https://t.me/shopir">تلگرام</a> <a href="https://www.linkedin.com/company/shop">لینکدین</a>
  <a href="https://www.facebook.com/sharer/sharer.php?u=x">اشتراک</a> <a href="https://t.me/share/url?url=x">اشتراک</a>
  <a href="/contact-us">تماس با ما</a> <a href="/about">درباره ما</a> <a href="https://other.com/contact">دیگری</a>
  <p>تلفن‌های ما: ۰۲۱-۴۴۵۵۶۶۷۷ و 0311 222 3344 و تکراری 021 88776655 — sales@shop.ir</p><script>var a="09999999999"</script>
</body></html>`;

describe("extractContacts", () => {
  it("keeps every phone and email, real social accounts only, and same-site contact pages", () => {
    const c = extractContacts(HOME, "https://www.shop.ir/");
    expect(c.phones.sort()).toEqual(["02144556677", "02188776655", "03112223344", "09121234567"]);
    expect(c.emails.sort()).toEqual(["info@shop.ir", "sales@shop.ir"]);
    expect(c.socials.map((s) => s.platform).sort()).toEqual(["instagram", "linkedin", "telegram"]);
    expect(c.subpages.sort()).toEqual(["https://www.shop.ir/about", "https://www.shop.ir/contact-us"]);
  });

  it("preserves WhatsApp numbers, profile links, and structured contact points without share buttons", () => {
    const found = extractContacts(`
      <script type="application/ld+json">{"@graph":[{"@type":"Organization","contactPoint":[{"telephone":"+982144446666","email":"sales@brand.ir"}],"sameAs":["https://ble.ir/acme"]}]}</script>
      <a href="https://api.whatsapp.com/send?phone=989121234567&amp;text=سلام">پیام</a>
      <a href="tg://resolve?domain=brand">گفت‌وگو</a><a href="https://wa.me/?text=share">ارسال</a>
      <a href="tel:%2B982188877766;ext=2">تلفن</a><a href="/%E0%A4%A">صفحه</a>
      <a href="https://evil.example/contact">تماس</a>
      <p>۰۲۱ ۴۴۴۴ ۵۵۵۵، ۰۲۱-۲۲۲۲-۳۳۳۳</p><p>https://eitaa.com/example</p>
    `, "https://brand.ir");
    expect(found.phones.sort()).toEqual(["02122223333", "02144445555", "02144446666", "02188877766", "09121234567"]);
    expect(found.emails).toEqual(["sales@brand.ir"]);
    expect(found.socials.map((s) => s.url).sort()).toEqual(["https://ble.ir/acme", "https://eitaa.com/example", "https://t.me/brand", "https://wa.me/989121234567"]);
    expect(found.subpages).toEqual([]);
  });

  it("accepts a company name only when the same-domain pages contain it", () => {
    const pages = ["فروشگاه اینترنتی تکنولایف؛ خرید موبایل، لپ‌تاپ و کالای دیجیتال"];
    expect(groundedProfileName("تکنولایف", "شهر تکنولوژی فافا", "technolife.com", pages)).toBe("تکنولایف");
    expect(groundedProfileName("شهر تکنولوژی فافا", "نام اشتباه", "technolife.com", pages)).toBe("technolife.com");
  });
});

describe.skipIf(!url)("company profiles", () => {
  const { db, close } = createDb(url!);
  const deps = { db, secretKey: randomBytes(32), secureCookies: false };
  const { app } = createServer(deps);
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as any;
  const realFetch = globalThis.fetch;
  let admin: string, aiCalls = 0;

  /** سایت‌های ساختگی؛ فقط shop.ir در دسترس است. dns هم با آدرس عمومی پاسخ می‌دهد. */
  const mockNetwork = () => vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input instanceof URL ? input.toString() : input);
    const html = (b: string) => new Response(b, { headers: { "content-type": "text/html" } });
    if (u.startsWith("https://shop.ir/contact-us")) return html('<p>دفتر مرکزی: تهران، خیابان ولیعصر، پلاک ۱ — 021-22334455</p>');
    if (u.startsWith("https://shop.ir/about")) return html("<p>شرکت شاپ از سال ۱۳۹۰ فعال است.</p>");
    if (u.startsWith("https://shop.ir/")) return html(HOME.replace(/https:\/\/www\.shop\.ir/g, ""));
    if (u.includes("openrouter.ai")) { aiCalls++; return Response.json({ choices: [{ message: { content: '{"name":"شاپ","summary":"شرکت شاپ از سال ۱۳۹۰ فعال است.","activity":"فروش آنلاین","foundedYear":1390,"addresses":[{"label":"دفتر مرکزی","text":"تهران، خیابان ولیعصر، پلاک ۱"}]}' } }], usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.001 } }); }
    if (u.startsWith("http://localhost") || u.startsWith("/")) return realFetch(input, init);
    throw new Error("network off");
  });
  const waitProfile = async (domain: string) => {
    for (let i = 0; i < 100; i++) {
      const p = await json(await req(`/api/discovery/profile/${domain}`, { cookie: admin }));
      if (p && p.status !== "pending") return p;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("پروفایل تمام نشد");
  };

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await req("/api/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "sk-or-v1-abc" } });
    await req("/api/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "test/model" } });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  afterAll(async () => { await close(); });

  it("researches a candidate after submit, shows it in the queue, and copies phones on approve", async () => {
    mockNetwork();
    const id = (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "کیف چرم مردانه" } }))).id;
    await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["کیف چرم مردانه"] } });
    const sub = await json(await req(`/api/discovery/${id}/submit`, { method: "POST", cookie: admin, body: { candidates: [{ name: "نام فروشگاه دیگری", domain: "shop.ir" }], method: { queries: ["q"], sourcesVisited: [], steps: ["s"] } } }));
    expect(sub.accepted).toBe(1);

    const p = await waitProfile("shop.ir");
    expect(p).toMatchObject({ status: "done", name: "شاپ", foundedYear: 1390, addresses: [{ label: "دفتر مرکزی", text: "تهران، خیابان ولیعصر، پلاک ۱" }] });
    expect(p.phones).toEqual(expect.arrayContaining(["02188776655", "09121234567", "02144556677", "02122334455"]));
    expect(p.phoneSources).toMatchObject({
      "02188776655": "https://shop.ir/",
      "02122334455": "https://shop.ir/contact-us",
    });
    expect(p.socials.map((s: any) => s.platform).sort()).toEqual(["instagram", "linkedin", "telegram"]);
    expect(p.sources.length).toBeGreaterThanOrEqual(2);
    expect(aiCalls).toBe(1);
    const usage = await json(await req("/api/integrations/ai/usage/report?purpose=company_profile", { cookie: admin }));
    expect(usage.rows[0].requestId).toBe(id);

    const queue = await json(await req(`/api/discovery/${id}`, { cookie: admin }));
    expect(queue.candidates[0].name).toBe("شاپ");
    expect(queue.candidates[0].profile.summary).toContain("شاپ");

    await req("/api/discovery/decide", { method: "POST", cookie: admin, body: { ids: [queue.candidates[0].id], action: "approve" } });
    const [{ id: supplierId }] = await db.execute<{ id: string }>(sql`select id from suppliers where domain = 'shop.ir'`);
    const s = await json(await req(`/api/suppliers/${supplierId}`, { cookie: admin }));
    expect(s.name).toBe("شاپ");
    expect(s.profile.status).toBe("done");
    expect(s.contacts.map((c: any) => c.phone)).toEqual(expect.arrayContaining(["02188776655", "09121234567"]));
    expect(s.contacts.every((c: any) => c.role === "از سایت")).toBe(true);
  });

  it("one valid home variant leaves room for contacts and preserves evidence when AI fails", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const url = String(input);
      if (url.includes("openrouter.ai")) throw new Error("model offline");
      urls.push(url);
      const html = url.endsWith("/contact")
        ? '<p>نشانی: تهران، میدان ونک، پلاک ۵</p><a href="tel:02112345678">تماس</a><a href="https://ble.ir/brand">بله</a>'
        : '<meta name="description" content="تولید و فروش انواع محصولات چرمی در تهران"><a href="/contact">تماس</a>';
      return new Response(html, { headers: { "content-type": "text/html" } });
    });
    await db.execute(sql`insert into company_profiles (domain,status) values ('brand.ir','pending')`);
    await enrichDomain(deps, "brand.ir", "برند");
    const p = await waitProfile("brand.ir");
    expect(urls.filter((url) => url.includes("brand.ir"))).toEqual(["https://brand.ir/", "https://brand.ir/contact"]);
    expect(p).toMatchObject({
      status: "done", summary: "تولید و فروش انواع محصولات چرمی در تهران",
      phones: ["02112345678"], phoneSources: { "02112345678": "https://brand.ir/contact" },
      addresses: [{ text: "تهران، میدان ونک، پلاک ۵", source: "https://brand.ir/contact" }],
      socials: [{ platform: "bale", url: "https://ble.ir/brand" }],
    });
  });

  it("reuses a fresh profile for the next request and records unreachable sites as failed", async () => {
    mockNetwork();
    const id = (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "کفش چرم مردانه" } }))).id;
    await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["کفش چرم"] } });
    await req(`/api/discovery/${id}/submit`, { method: "POST", cookie: admin, body: { candidates: [{ name: "شاپ", domain: "shop.ir" }, { name: "خراب", domain: "broken.ir" }], method: { queries: ["q"], sourcesVisited: [], steps: ["s"] } } });
    const bad = await waitProfile("broken.ir");
    expect(bad.status).toBe("failed");
    expect(aiCalls).toBe(1); // shop.ir دوباره تحقیق نشد
  });
});
