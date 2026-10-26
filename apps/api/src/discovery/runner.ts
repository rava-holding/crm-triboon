import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { barterRequests, discoveryCandidates, discoveryJobs, leads, products, suppliers } from "../db/schema";
import { aiConfig, chatJson } from "../ai/llm";
import { getCrmAdapter } from "../integrations/crm";
import { readSetting } from "../routes/settings";
import { searchWeb, hitsToShops } from "./websearch";
import { reachSearch } from "../integrations/reach";
import { isMarketplace, searchEmalls, searchGenericPage, searchTorob, type FoundShop } from "./sources";

/** جست‌وجوی وب برای یک نیاز؛ کار در پس‌زمینه اجرا می‌شود و پیشرفت در discovery_jobs می‌نشیند. */
export async function startDiscovery(deps: AppDeps, requestId: number, userId: string): Promise<number> {
  const [req] = await deps.db.select({ title: barterRequests.title, product: products.name }).from(barterRequests)
    .leftJoin(products, eq(products.id, barterRequests.productId)).where(eq(barterRequests.id, requestId));
  if (!req) throw new Error("نیاز پیدا نشد");
  const query = req.product ?? req.title;
  const [job] = await deps.db.insert(discoveryJobs).values({ requestId, query, startedBy: userId }).returning({ id: discoveryJobs.id });
  void runJob(deps, job.id, requestId, query, req.title).catch(async (e) => {
    await deps.db.update(discoveryJobs).set({ status: "failed", finishedAt: new Date(), log: sql`${discoveryJobs.log} || ${JSON.stringify([`خطا: ${e instanceof Error ? e.message : String(e)}`])}::jsonb` }).where(eq(discoveryJobs.id, job.id));
  });
  return job.id;
}

async function runJob(deps: AppDeps, jobId: number, requestId: number, query: string, title: string) {
  const { db } = deps;
  const lines: string[] = [];
  const log = (m: string) => { lines.push(m); };
  const found: FoundShop[] = [];

  const products = Number(await readSetting(db, "discovery.torobProducts"));
  const shopsPerProduct = Number(await readSetting(db, "discovery.shopsPerProduct"));
  try { found.push(...await searchTorob(query, { products, shopsPerProduct }, log)); }
  catch (e) { log(`ترب: ${e instanceof Error ? e.message : "خطا"}`); }
  if (await readSetting(db, "discovery.emallsEnabled")) {
    try { found.push(...await searchEmalls(query, { products, shopsPerProduct }, log)); }
    catch (e) { log(`ایمالز: ${e instanceof Error ? e.message : "خطا"}`); }
  }
  try { found.push(...await searchWeb(deps, query, log)); }
  catch (e) { log(`گوگل: ${e instanceof Error ? e.message : "خطا"}`); }
  if (await readSetting(db, "reach.enabled")) {
    try {
      const hits = (await Promise.all([reachSearch(`خرید ${query}`, 8), reachSearch(`فروشگاه اینترنتی ${query}`, 8)])).flat().filter((h) => h.url).map((h) => ({ link: h.url!, title: h.title ?? "" }));
      const shops = hitsToShops(hits, "web", query);
      log(`جست‌وجوی وب (Exa): ${shops.length} دامنه`);
      found.push(...shops);
    } catch (e) { log(`جست‌وجوی وب: ${e instanceof Error ? e.message : "خطا"}`); }
  }
  const extra = String(await readSetting(db, "discovery.extraSearchUrl") ?? "").trim();
  if (extra) {
    try { found.push(...await searchGenericPage(extra, query, "custom", log)); }
    catch (e) { log(`منبع سفارشی: ${e instanceof Error ? e.message : "خطا"}`); }
  }

  // یکتاسازی بر اساس دامنه؛ تأمین‌کننده‌های موجود و سرنخ‌های همین نیاز حذف/علامت‌گذاری می‌شوند
  const byDomain = new Map<string, FoundShop>();
  let marketplaces = 0;
  for (const s of found) {
    if (isMarketplace(s.domain)) { marketplaces++; continue; }
    if (!byDomain.has(s.domain)) byDomain.set(s.domain, s);
  }
  if (marketplaces) log(`${marketplaces} نتیجه از بازارچه‌ها (باسلام، دیجی‌کالا…) کنار گذاشته شد`);
  const domains = [...byDomain.keys()];
  const existing = domains.length ? await db.select({ id: suppliers.id, domain: suppliers.domain, dnc: suppliers.doNotContact }).from(suppliers).where(inArray(suppliers.domain, domains)) : [];
  const existingBy = new Map(existing.map((s) => [s.domain!, s]));
  const alreadyLead = new Set(existing.length
    ? (await db.select({ sid: leads.supplierId }).from(leads).where(and(eq(leads.requestId, requestId), inArray(leads.supplierId, existing.map((e) => e.id))))).map((l) => l.sid)
    : []);
  const fresh = [...byDomain.values()].filter((s) => {
    const ex = existingBy.get(s.domain);
    return !ex || (!ex.dnc && !alreadyLead.has(ex.id));
  });
  log(`${fresh.length} فروشگاه تازه (از ${byDomain.size} یافت‌شده)`);

  // امتیاز: ترتیب منبع + مدل زبانی (اختیاری) + سابقهٔ CRM (اختیاری)
  const scored = fresh.map((s, i) => ({ s, score: Math.max(30, 70 - Math.floor(i / 2)), reason: null as string | null }));
  let aiScored = false;
  if (scored.length && (await aiConfig(deps))) {
    try {
      const reply = await chatJson(deps, "discovery_score",
        "You rate Iranian online stores as barter partners. Reply with JSON only: {\"items\":[{\"id\":number,\"relevance\":0-100,\"reason\":\"short Persian sentence\"}]}. relevance = how likely this store sells the requested need.",
        JSON.stringify({ need: title, stores: scored.slice(0, 60).map((x, id) => ({ id, name: x.s.name, domain: x.s.domain, product: x.s.evidence })) }));
      const items = (reply as { items?: { id: number; relevance: number; reason?: string }[] }).items ?? [];
      for (const it of items) {
        const t = scored[it.id];
        if (t && Number.isFinite(it.relevance)) { t.score = Math.max(0, Math.min(100, Math.round(it.relevance))); t.reason = it.reason?.slice(0, 200) ?? null; }
      }
      aiScored = true;
      log("امتیازدهی هوش مصنوعی انجام شد");
    } catch (e) { log(`هوش مصنوعی: ${e instanceof Error ? e.message : "خطا"}`); }
  } else if (scored.length) log("هوش مصنوعی تنظیم نشده؛ امتیاز فقط از ترتیب نتایج");

  const crm = await getCrmAdapter(deps);
  if (crm.enabled) {
    for (const t of scored.slice(0, 15)) {
      try { const c = await crm.findCustomer({ domain: t.s.domain, name: t.s.name }); if (c) { t.score = Math.min(100, t.score + 10); t.reason = [t.reason, "سابقه در CRM تریبون"].filter(Boolean).join(" · "); } } catch { /* CRM در دسترس نیست */ }
    }
  }

  if (scored.length) {
    await db.insert(discoveryCandidates).values(scored.map(({ s, score, reason }) => ({
      jobId, requestId, name: s.name.slice(0, 200), domain: s.domain, city: s.city, source: s.source, evidence: s.evidence.slice(0, 300), score, aiReason: reason,
      existingSupplierId: existingBy.get(s.domain)?.id ?? null,
    }))).onConflictDoNothing();
  }
  await db.update(discoveryJobs).set({ status: "done", finishedAt: new Date(), log: lines, aiScored }).where(eq(discoveryJobs.id, jobId));
}

export const latestJob = (db: AppDeps["db"], requestId: number) =>
  db.select().from(discoveryJobs).where(eq(discoveryJobs.requestId, requestId)).orderBy(desc(discoveryJobs.id)).limit(1);
