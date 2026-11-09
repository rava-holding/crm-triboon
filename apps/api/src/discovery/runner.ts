import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { companyProfiles, discoveryCandidates, discoveryJobs, leads, suppliers } from "../db/schema";
import { getCrmAdapter } from "../integrations/crm";
import { readSetting } from "../routes/settings";
import { searchWeb, hitsToShops } from "./websearch";
import { reachSearch } from "../integrations/reach";
import { isForeignDomain, isMarketplace, searchEmalls, searchGenericPage, searchTorob, type FoundShop } from "./sources";
import { applyOverrides, sanitizeConfig, type ScoringConfig, type ScoringOverrides, faNum } from "@triboon/shared";
import { loadProfile } from "../scoring/profiles";
import { aiConfig } from "../ai/llm";
import { searchWithAiModel } from "./aisearch";
import { MARKETPLACE_QUERIES, loadRequestForQuery, resolveQueries, type RequestForQuery } from "./queries";
import { loadNeed } from "../scoring/need";
import { enrichTopCandidates } from "./enrich";
import { attachAiAnswers, attachSiteText, buildFacts, rankAll, type RawCandidate } from "../scoring/rank";

/** حداکثر زمان یک کشف خودکار؛ بعد از آن کار متوقف و «ناموفق» می‌شود تا دکمهٔ کشف قفل نماند. */
export const JOB_DEADLINE_MS = 8 * 60_000;
class JobStopped extends Error { constructor(message: string, readonly cancelled: boolean) { super(message); } }
const running = new Map<number, AbortController>();

/** لغو کشف خودکارِ در حال اجرا (همین فرایند)؛ false یعنی کاری در حال اجرا با این شناسه نیست. */
export function cancelRunningJob(jobId: number): boolean {
  const ctrl = running.get(jobId);
  if (!ctrl) return false;
  ctrl.abort(new JobStopped("کشف لغو شد", true));
  return true;
}

/** هنگام بالا آمدن سرور: کارهایی که «در حال اجرا» مانده‌اند (ری‌استارت/خرابی) بسته و پروفایل‌های نیمه‌کاره دوباره قابل تحقیق می‌شوند. */
export async function sweepOrphanJobs(db: AppDeps["db"]) {
  await db.update(discoveryJobs).set({ status: "failed", finishedAt: new Date(), log: sql`${discoveryJobs.log} || ${JSON.stringify(["کشف با ری‌استارت سرور متوقف شد؛ دوباره اجرا کنید"])}::jsonb` }).where(eq(discoveryJobs.status, "running"));
  await db.update(companyProfiles).set({ status: "failed", error: "ری‌استارت سرور", updatedAt: new Date() }).where(eq(companyProfiles.status, "pending"));
}

/** جست‌وجوی وب برای یک نیاز؛ کار در پس‌زمینه اجرا می‌شود و پیشرفت در discovery_jobs می‌نشیند. امتیاز با پروفایل انتخابی (و تغییرات همین اجرا) محاسبه می‌شود. */
export async function startDiscovery(deps: AppDeps, requestId: number, userId: string, opts: { profileId?: number | null; overrides?: ScoringOverrides | null } = {}): Promise<number> {
  const req = await loadRequestForQuery(deps, requestId);
  if (!req) throw new Error("نیاز پیدا نشد");
  const queries = resolveQueries(req);
  const query = queries[0] ?? req.title;
  const profile = await loadProfile(deps.db, opts.profileId);
  const cfg = applyOverrides(sanitizeConfig(profile.config), opts.overrides);
  // اگر کار فعال دیگری برای همین نیاز هست، اجرای دوم ساخته نمی‌شود
  const [job] = await deps.db.insert(discoveryJobs).values({ requestId, query, startedBy: userId, profileId: profile.id, profileSnapshot: cfg }).onConflictDoNothing().returning({ id: discoveryJobs.id });
  if (!job) throw new JobConflict();
  const ctrl = new AbortController();
  running.set(job.id, ctrl);
  const timer = setTimeout(() => ctrl.abort(new JobStopped("زمان کشف تمام شد (بیش از ۸ دقیقه)؛ منبع‌ها یا تعداد محصول را کمتر کنید", false)), JOB_DEADLINE_MS);
  void runJob(deps, job.id, requestId, queries, req, cfg, ctrl.signal).catch(async (e) => {
    const stop = e instanceof JobStopped ? e : null;
    try {
      await deps.db.update(discoveryJobs).set({ status: stop?.cancelled ? "cancelled" : "failed", finishedAt: new Date(), log: sql`${discoveryJobs.log} || ${JSON.stringify([stop ? stop.message : `خطا: ${e instanceof Error ? e.message : String(e)}`])}::jsonb` })
        .where(and(eq(discoveryJobs.id, job.id), eq(discoveryJobs.status, "running")));
    } catch (err) { console.error("ثبت پایان کشف ناموفق بود:", err); }
  }).finally(() => { clearTimeout(timer); running.delete(job.id); });
  return job.id;
}

const fillQuery = (tpl: string, product: string) => tpl.replace(/\{product\}/g, product).trim();

/** کشف دیگری برای همین نیاز در حال اجراست. */
export class JobConflict extends Error { constructor() { super("کشف این نیاز هم‌اکنون در حال اجراست"); } }

async function runJob(deps: AppDeps, jobId: number, requestId: number, queries: string[], req: RequestForQuery, cfg: ScoringConfig, signal: AbortSignal) {
  const title = req.title;
  const { db } = deps;
  const lines: string[] = [];
  // لاگ حین اجرا ذخیره می‌شود تا کاربر پیشرفت را ببیند و با خرابی سرور از بین نرود
  let writing: Promise<unknown> = Promise.resolve();
  const log = (m: string) => {
    lines.push(m);
    const snapshot = [...lines];
    writing = writing.then(() => db.update(discoveryJobs).set({ log: snapshot }).where(and(eq(discoveryJobs.id, jobId), eq(discoveryJobs.status, "running")))).catch(() => undefined);
  };
  const checkpoint = () => { if (signal.aborted) throw signal.reason; };
  const found: FoundShop[] = [];
  const searchedSet = new Set<string>();
  const src = cfg.sources;
  const query = queries[0] ?? title;
  log(`عبارت‌های جست‌وجو: ${queries.join("، ")}`);

  const products = src.products ?? Number(await readSetting(db, "discovery.torobProducts"));
  const shopsPerProduct = src.shopsPerProduct ?? Number(await readSetting(db, "discovery.shopsPerProduct"));
  if (src.torob) {
    searchedSet.add("torob");
    for (const q of queries.slice(0, MARKETPLACE_QUERIES)) {
      try { found.push(...await searchTorob(q, { products, shopsPerProduct, category: req.torobRef }, log)); }
      catch (e) { log(`ترب: ${e instanceof Error ? e.message : "خطا"}`); }
    }
  }
  checkpoint();
  if (src.emalls && (await readSetting(db, "discovery.emallsEnabled"))) {
    searchedSet.add("emalls");
    for (const q of queries.slice(0, MARKETPLACE_QUERIES)) {
      try { found.push(...await searchEmalls(q, { products, shopsPerProduct, category: req.emallsRef }, log)); }
      catch (e) { log(`ایمالز: ${e instanceof Error ? e.message : "خطا"}`); }
    }
  }
  // عبارت‌های جست‌وجوی وب: خود نیاز + عبارت‌های اضافهٔ پروفایل (مثلاً «عمده {product}»)
  const webQueries = [...queries, ...cfg.extraQueries.map((t) => fillQuery(t, query)).filter(Boolean)];
  checkpoint();
  if (src.google) {
    searchedSet.add("google");
    for (const q of webQueries) {
      try { const hits = await searchWeb(deps, q, log); hits.forEach((x, i) => { x.rank = i; }); found.push(...hits); }
      catch (e) { log(`گوگل «${q}»: ${e instanceof Error ? e.message : "خطا"}`); }
    }
  }
  checkpoint();
  if (src.web && (await readSetting(db, "reach.enabled"))) {
    searchedSet.add("web");
    for (const q of webQueries) {
      try {
        const hits = (await Promise.all([reachSearch(`خرید ${q}`, 8), reachSearch(`فروشگاه اینترنتی ${q}`, 8)])).flat().filter((h) => h.url).map((h) => ({ link: h.url!, title: h.title ?? "" }));
        const shops = hitsToShops(hits, "web", q);
        log(`جست‌وجوی وب (Exa) «${q}»: ${faNum(shops.length)} دامنه`);
        found.push(...shops);
      } catch (e) { log(`جست‌وجوی وب: ${e instanceof Error ? e.message : "خطا"}`); }
    }
  }
  checkpoint();
  const extra = String(await readSetting(db, "discovery.extraSearchUrl") ?? "").trim();
  if (extra && src.custom) {
    searchedSet.add("custom");
    try { found.push(...await searchGenericPage(extra, query, "custom", log)); }
    catch (e) { log(`منبع سفارشی: ${e instanceof Error ? e.message : "خطا"}`); }
  }

  checkpoint();
  if (src.ai) {
    const models = src.aiModels;
    if (!models.length) log("جست‌وجوی هوش مصنوعی روشن است ولی مدلی انتخاب نشده");
    else if (!(await aiConfig(deps))) log("جست‌وجوی هوش مصنوعی: کلید یا مدل هوش مصنوعی در تنظیمات وارد نشده است");
    else {
      searchedSet.add("ai");
      const need = await loadRequestForQuery(deps, requestId);
      // هر مدل جدا و هم‌زمان؛ خطای یکی بقیه را متوقف نمی‌کند
      const runs = await Promise.allSettled(models.map((m) => searchWithAiModel(deps, m, need ?? { title, product: null, category: null, description: null, searchQueries: queries }, queries, requestId, log)));
      runs.forEach((r, i) => {
        if (r.status === "fulfilled") found.push(...r.value);
        else log(`هوش مصنوعی «${models[i]}»: ${r.reason instanceof Error ? r.reason.message : "خطا"}`);
      });
    }
  }

  checkpoint();
  // یکتاسازی بر اساس دامنه؛ منبع‌ها و رتبه‌ها ادغام می‌شوند تا «یافت‌شدن در چند منبع» قابل‌سنجش باشد
  const byDomain = new Map<string, RawCandidate>();
  let marketplaces = 0, foreign = 0;
  for (const s of found) {
    if (isMarketplace(s.domain)) { marketplaces++; continue; }
    if (isForeignDomain(s.domain)) { foreign++; continue; }
    // «رتبه در نتایج» فقط از گوگل؛ ترتیب فروشگاه‌ها در ترب/ایمالز/هوش مصنوعی رتبهٔ جست‌وجو نیست
    const rank: number | null = (s.source === "google" || s.source === "serpapi") && s.rank != null ? s.rank : null;
    const cur = byDomain.get(s.domain);
    if (!cur) byDomain.set(s.domain, { name: s.name, domain: s.domain, city: s.city, sources: [s.source], rank, evidence: s.evidence ? [s.evidence] : [] });
    else {
      if (!cur.sources.includes(s.source)) cur.sources.push(s.source);
      if (rank != null) cur.rank = Math.min(cur.rank ?? rank, rank);
      if (s.evidence && !cur.evidence.includes(s.evidence)) cur.evidence.push(s.evidence);
      if (!cur.city && s.city) cur.city = s.city;
    }
  }
  // «یافت‌شدن در چند منبع» فقط وقتی معنا دارد که دست‌کم دو منبع جست‌وجو شده باشد
  const searched = searchedSet.size;
  for (const c of byDomain.values()) c.searchedSources = searched;
  if (marketplaces) log(`${faNum(marketplaces)} نتیجه از بازارچه‌ها (باسلام، دیجی‌کالا…) کنار گذاشته شد`);
  if (foreign) log(`${faNum(foreign)} نتیجه از سایت‌های خارجی کنار گذاشته شد`);
  const domains = [...byDomain.keys()];
  const existing = domains.length ? await db.select({ id: suppliers.id, domain: suppliers.domain, dnc: suppliers.doNotContact }).from(suppliers).where(inArray(suppliers.domain, domains)) : [];
  const existingBy = new Map(existing.map((s) => [s.domain!, s]));
  const alreadyLead = new Set(existing.length
    ? (await db.select({ sid: leads.supplierId }).from(leads).where(and(eq(leads.requestId, requestId), inArray(leads.supplierId, existing.map((e) => e.id))))).map((l) => l.sid)
    : []);
  // دامنه‌ای که برای همین نیاز قبلاً پیشنهاد شده (در صف، تأییدشده یا ردشده) دوباره امتیاز/سایت‌خوانی نمی‌شود
  const known = byDomain.size ? new Set((await db.select({ d: discoveryCandidates.domain }).from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), inArray(discoveryCandidates.domain, [...byDomain.keys()])))).map((x) => x.d)) : new Set<string>();
  const fresh = [...byDomain.values()].filter((s) => {
    if (known.has(s.domain)) return false;
    const ex = existingBy.get(s.domain);
    return !ex || (!ex.dnc && !alreadyLead.has(ex.id));
  });
  for (const r of fresh) r.existingSupplierId = existingBy.get(r.domain)?.id ?? null;
  const seenBefore = [...byDomain.keys()].filter((d) => known.has(d)).length;
  log(`${faNum(fresh.length)} فروشگاه تازه (از ${faNum(byDomain.size)} یافت‌شده${seenBefore ? `؛ ${faNum(seenBefore)} مورد قبلاً برای این نیاز پیشنهاد شده بود` : ""})`);

  // امتیازدهی با پروفایل: سایت‌ها و پاسخ هوشمند فقط وقتی معیارش هست
  await attachSiteText(cfg, fresh, log);
  // پرسش هوشمند فقط ۶۰ فروشگاه را می‌بیند؛ اگر بیشتر بود، ۶۰ تای بهتر (امتیاز بدون هوش مصنوعی) اول بروند نه ۶۰ تای اولِ یافته‌ها
  if (fresh.length > 60) {
    const pre = rankAll(cfg, fresh, await buildFacts(deps, requestId, fresh));
    const order = new Map(pre.map((t, i) => [t.raw, i]));
    fresh.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
  }
  const aiScored = await attachAiAnswers(deps, cfg, await loadNeed(db, requestId), fresh, log, requestId);
  const facts = await buildFacts(deps, requestId, fresh);

  const crm = await getCrmAdapter(deps);
  const ranked = rankAll(cfg, fresh, facts);
  if (crm.enabled) {
    for (const t of ranked.slice(0, 15)) {
      try { const c = await crm.findCustomer({ domain: t.raw.domain, name: t.raw.name }); if (c) { t.score = Math.min(100, t.score + 10); t.reason = [t.reason, "سابقه در CRM تریبون"].filter(Boolean).join(" · "); } } catch { /* CRM در دسترس نیست */ }
    }
    ranked.sort((a, b) => b.score - a.score);
  }
  const dropped = fresh.length - ranked.length;
  if (dropped > 0) log(`${faNum(dropped)} کاندید طبق فیلترهای پروفایل (حداقل امتیاز ${faNum(cfg.minScore)}، شرط‌های الزامی، فهرست حذف) کنار گذاشته شد`);

  if (ranked.length < 3) log("نتیجهٔ کم؛ عبارت‌های جست‌وجو را دقیق‌تر یا متنوع‌تر کنید و دوباره کشف بزنید");

  checkpoint();
  if (ranked.length) {
    await db.insert(discoveryCandidates).values(ranked.map(({ raw, score, reason, breakdown, facts: f }) => ({
      jobId, requestId, name: raw.name.slice(0, 200), domain: raw.domain, city: raw.city ?? null, source: raw.sources.join("+"), evidence: raw.evidence[0]?.slice(0, 300) ?? null,
      score, aiReason: reason, breakdown, facts: { ...f, siteText: f.siteText ? f.siteText.slice(0, 12000) : null } as unknown as Record<string, unknown>,
      existingSupplierId: raw.existingSupplierId ?? null,
    }))).onConflictDoNothing();
  }
  const researching = await enrichTopCandidates(deps, ranked.map((r) => ({ domain: r.raw.domain, name: r.raw.name })), requestId);
  if (researching) log(`تحقیق دربارهٔ ${faNum(researching)} شرکت در پس‌زمینه شروع شد`);
  checkpoint();
  await writing;
  await db.update(discoveryJobs).set({ status: "done", finishedAt: new Date(), log: lines, aiScored }).where(and(eq(discoveryJobs.id, jobId), eq(discoveryJobs.status, "running")));
}

export const latestJob = (db: AppDeps["db"], requestId: number) =>
  db.select().from(discoveryJobs).where(eq(discoveryJobs.requestId, requestId)).orderBy(desc(discoveryJobs.id)).limit(1);
