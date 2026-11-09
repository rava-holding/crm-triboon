import { Hono } from "hono";
import { and, desc, eq, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { applyOverrides, can, sanitizeConfig, squashKey, type ScoringOverrides } from "@triboon/shared";
import { barterRequests, discoveryCandidates, discoveryJobs, leads, products, suppliers } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { recordLeadEvents } from "../lib/lead-events";
import { JobConflict, cancelRunningJob, startDiscovery } from "../discovery/runner";
import { sourcesAvailable, usableSources } from "../discovery/availability";
import { isForeignDomain, isMarketplace } from "../discovery/sources";
import { readSetting } from "./settings";
import { normalizeDomain } from "@triboon/shared";
import { loadProfile } from "../scoring/profiles";
import { scoringProfiles as scoringProfilesT } from "../db/schema";
import { loadNeed } from "../scoring/need";
import { suggestFromLeads } from "../catalog/tagging";
import { attachSiteText, buildFacts, rankAll, type RawCandidate } from "../scoring/rank";
import { asc } from "drizzle-orm";
import { ARCHIVED_MSG } from "./requests";
import { HTTPException } from "hono/http-exception";
import { enrichMany, enrichTopCandidates, loadProfiles, syncProfileContacts } from "../discovery/enrich";
import { suggestSupplierProducts } from "../catalog/tagging";
import { cleanQueries, loadRequestForQuery, prepareQueries, resolveQueries, suggestQueries } from "../discovery/queries";
import { OverridesSchema } from "../scoring/schema";

const STALE_MS = 10 * 60_000;

export function discoveryRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("pipeline.work"))

    .post("/start", async (c) => {
      const { requestId, profileId, overrides: rawOverrides, mode, force } = await parseBody(c, z.object({ requestId: z.number().int().positive(), profileId: z.number().int().positive().nullable().optional(), overrides: OverridesSchema.optional(), mode: z.enum(["builtin", "agent"]).optional(), force: z.boolean().optional() }));
      // منبع‌ها، مدل‌ها و تعداد محصول هزینه می‌سازند؛ فقط کسی که تنظیم کشف را دارد می‌تواند برای یک اجرا عوضشان کند
      const overrides = rawOverrides && !can(c.var.user.role, "discovery.configure") ? { ...rawOverrides, sources: undefined } : rawOverrides;
      // کار «در حال اجرا»ی قدیمی‌تر از مهلت (سرور قطع شده) بسته می‌شود تا ایندکس یکتا راه را باز کند
      await db.update(discoveryJobs).set({ status: "failed", finishedAt: new Date(), log: sql`${discoveryJobs.log} || ${JSON.stringify(["کشف بیش از حد طول کشید و بسته شد"])}::jsonb` })
        .where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "running"), lt(discoveryJobs.startedAt, new Date(Date.now() - STALE_MS))));
      const [running] = await db.select({ id: discoveryJobs.id }).from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "running"))).limit(1);
      if (running) fail(409, "کشف این نیاز هم‌اکنون در حال اجراست");
      const forQuery = await loadRequestForQuery(deps, requestId);
      if (!forQuery) fail(404, "نیاز پیدا نشد");
      const [st] = await db.select({ status: barterRequests.status, archivedAt: barterRequests.archivedAt }).from(barterRequests).where(eq(barterRequests.id, requestId));
      if (st?.archivedAt) fail(409, ARCHIVED_MSG);
      if (st && (st.status === "done" || st.status === "cancelled")) fail(409, "این نیاز بسته شده است؛ کشف برایش اجرا نمی‌شود");
      // نیاز مبهم قبل از خرج شدن زمان و هزینه متوقف می‌شود؛ کاربر عبارت می‌دهد یا با force ادامه می‌دهد
      const plan = await prepareQueries(deps, requestId, forQuery, force);
      if (!plan.specific) throw new HTTPException(409, { res: Response.json({ error: plan.reason ? `این نیاز برای جست‌وجو مبهم است: ${plan.reason}` : "این نیاز برای جست‌وجو مبهم است", needsDetail: true, reason: plan.reason, queries: plan.queries }, { status: 409 }) });
      if ((mode ?? (await readSetting(db, "discovery.mode"))) === "agent") {
        // کشف با ایجنت کاربر: فقط یک وظیفه ساخته می‌شود؛ ایجنت از طریق MCP آن را انجام می‌دهد
        const [req] = await db.select({ title: barterRequests.title }).from(barterRequests).where(eq(barterRequests.id, requestId));
        if (!req) fail(404, "نیاز پیدا نشد");
        const [waiting] = await db.select({ id: discoveryJobs.id }).from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "waiting_agent"))).limit(1);
        if (waiting) return c.json({ jobId: waiting.id, mode: "agent" }, 200);
        const profile = await loadProfile(db, profileId);
        const cfg = applyOverrides(sanitizeConfig(profile.config), overrides as ScoringOverrides | undefined);
        const [job] = await db.insert(discoveryJobs).values({ requestId, query: req.title, kind: "agent", status: "waiting_agent", startedBy: c.var.user.id, profileId: profile.id, profileSnapshot: cfg, log: ["وظیفه برای ایجنت ایجاد شد؛ منتظر انجام از طریق MCP"] }).returning({ id: discoveryJobs.id });
        return c.json({ jobId: job.id, mode: "agent" }, 202);
      }
      // اگر هیچ منبع روشن و آماده‌ای نیست، کشف بی‌صدا خالی تمام می‌شد؛ همین‌جا دلیلش را می‌گوییم
      const runCfg = applyOverrides(sanitizeConfig((await loadProfile(db, profileId)).config), overrides as ScoringOverrides | undefined);
      if (usableSources(runCfg, await sourcesAvailable(deps)).length === 0) {
        fail(409, runCfg.sources.ai && !runCfg.sources.aiModels.length
          ? "جست‌وجوی هوش مصنوعی روشن است ولی مدلی انتخاب نشده؛ در «سفارشی‌سازی» مدل انتخاب کنید"
          : "هیچ منبع آماده‌ای برای کشف نیست؛ کلید و مدل هوش مصنوعی را در تنظیمات وارد کنید یا یک منبع دیگر را روشن کنید");
      }
      try {
        const jobId = await startDiscovery(deps, requestId, c.var.user.id, { profileId, overrides: overrides as ScoringOverrides | undefined });
        return c.json({ jobId }, 202);
      } catch (e) {
        if (e instanceof JobConflict) fail(409, e.message);
        fail(409, `کشف شروع نشد: ${e instanceof Error ? e.message : "خطای ناشناخته"}`);
      }
    })

    /** معرفی ذخیره‌شدهٔ یک شرکت؛ null یعنی هنوز تحقیق نشده. */
    .get("/profile/:domain", async (c) => {
      const domain = normalizeDomain(c.req.param("domain"));
      if (!domain) fail(400, "دامنه نامعتبر است");
      return c.json((await loadProfiles(deps, [domain])).get(domain) ?? null);
    })

    /** تحقیق دربارهٔ یک شرکت در پس‌زمینه؛ برای تأمین‌کننده‌های قدیمی یا به‌روزرسانی دستی. */
    .post("/profile", async (c) => {
      const body = await parseBody(c, z.object({ domain: z.string().trim().min(3).max(300), name: z.string().trim().max(200).optional(), requestId: z.number().int().positive().optional() }));
      const domain = normalizeDomain(body.domain);
      if (!domain) fail(400, "دامنه نامعتبر است");
      await enrichMany(deps, [{ domain, name: body.name || domain }], { requestId: body.requestId, force: true });
      await audit(db, { actorId: c.var.user.id, action: "company_research", entity: "discovery", entityId: domain });
      return c.json({ domain, status: "pending" }, 202);
    })

    /** پیشنهاد عبارت‌های جست‌وجو از روی مشخصات نیاز؛ ذخیره نمی‌کند. */
    .post("/:requestId/suggest-queries", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const r = await loadRequestForQuery(deps, requestId);
      if (!r) fail(404, "نیاز پیدا نشد");
      return c.json(await suggestQueries(deps, requestId, r));
    })

    /** ثبت عبارت‌های جست‌وجو؛ کارشناس لازم نیست مسئول نیاز باشد چون این فقط ورودی کشف است. */
    .put("/:requestId/queries", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({ queries: z.array(z.string().max(400)).max(40) }));
      const searchQueries = cleanQueries(body.queries);
      const [row] = await db.update(barterRequests).set({ searchQueries }).where(eq(barterRequests.id, requestId)).returning({ id: barterRequests.id });
      if (!row) fail(404, "نیاز پیدا نشد");
      await audit(db, { actorId: c.var.user.id, action: "search_queries", entity: "request", entityId: String(requestId), after: { searchQueries } });
      return c.json({ searchQueries });
    })

    /** وظیفهٔ منتظر ایجنت را می‌بندد (ایجنتی که انجامش نمی‌دهد نباید دکمهٔ کشف را برای همیشه قفل کند). */
    .post("/tasks/:id/cancel", async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "وظیفه پیدا نشد");
      const [job] = await db.update(discoveryJobs).set({ status: "cancelled", finishedAt: new Date(), log: sql`${discoveryJobs.log} || ${JSON.stringify(["وظیفه لغو شد"])}::jsonb` })
        .where(and(eq(discoveryJobs.id, id), eq(discoveryJobs.status, "waiting_agent"))).returning({ id: discoveryJobs.id, requestId: discoveryJobs.requestId });
      if (!job) fail(404, "وظیفهٔ منتظر ایجنت پیدا نشد");
      await audit(db, { actorId: c.var.user.id, action: "agent_task_cancel", entity: "discovery", entityId: String(job.requestId), after: { jobId: id } });
      return c.json({ cancelled: id });
    })

    /** لغو کشف خودکارِ در حال اجرا؛ اگر در این فرایند نبود (سرور ری‌استارت شده)، فقط بسته می‌شود. */
    .post("/jobs/:id/cancel", async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "کشف پیدا نشد");
      const [job] = await db.select({ id: discoveryJobs.id, status: discoveryJobs.status, requestId: discoveryJobs.requestId }).from(discoveryJobs).where(eq(discoveryJobs.id, id));
      if (!job || job.status !== "running") fail(404, "کشف در حال اجرایی با این شناسه نیست");
      if (!cancelRunningJob(id)) {
        await db.update(discoveryJobs).set({ status: "cancelled", finishedAt: new Date(), log: sql`${discoveryJobs.log} || ${JSON.stringify(["کشف لغو شد"])}::jsonb` }).where(and(eq(discoveryJobs.id, id), eq(discoveryJobs.status, "running")));
      }
      await audit(db, { actorId: c.var.user.id, action: "discovery_cancel", entity: "discovery", entityId: String(job.requestId), after: { jobId: id } });
      return c.json({ cancelled: id });
    })

    /** تاریخچهٔ اجراهای کشف یک نیاز (تازه‌ترین اول). */
    .get("/:requestId/jobs", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const rows = await db.select().from(discoveryJobs).where(eq(discoveryJobs.requestId, requestId)).orderBy(desc(discoveryJobs.id)).limit(30);
      return c.json(rows.map((j) => ({ id: j.id, kind: j.kind, status: j.status, query: j.query, log: j.log, aiScored: j.aiScored, profileId: j.profileId, startedAt: j.startedAt.toISOString(), finishedAt: j.finishedAt?.toISOString() ?? null })));
    })

    /** وظایف کشفِ منتظر ایجنت (برای ابزار MCP). */
    .get("/tasks", async (c) => {
      const rows = await db.select({ j: discoveryJobs, r: barterRequests, product: products.name }).from(discoveryJobs)
        .innerJoin(barterRequests, eq(barterRequests.id, discoveryJobs.requestId)).leftJoin(products, eq(products.id, barterRequests.productId))
        .where(eq(discoveryJobs.status, "waiting_agent")).orderBy(discoveryJobs.id).limit(50);
      const needs = new Map(await Promise.all([...new Set(rows.map((x) => x.r.id))].map(async (rid) => [rid, await loadNeed(db, rid)] as const)));
      return c.json(rows.map(({ j, r, product }) => {
        const need = needs.get(r.id)!;
        const cfg = j.profileSnapshot ? sanitizeConfig(j.profileSnapshot) : null;
        return {
          taskId: j.id, requestId: r.id, code: r.code, title: r.title, searchQueries: resolveQueries({ title: r.title, product, searchQueries: r.searchQueries, products: need.products }), product, products: need.products.map((p) => ({ name: p.name, keywords: p.keywords })), category: need.category && { path: need.category.path, keywords: need.category.keywords }, description: r.description, links: r.links, quantity: r.quantity, estimatedValue: r.estimatedValue, createdAt: j.startedAt.toISOString(),
          // معیارهای مهم کاربر برای این جست‌وجو؛ ایجنت باید برای هر کاندید به همین معیارها پاسخ ۰ تا ۱ بدهد
          scoring: cfg && {
            criteria: cfg.criteria.filter((x) => x.enabled && ["keyword", "ai", "site_signal", "city"].includes(x.kind)).map((x) => ({ id: x.id, label: x.label, kind: x.kind, mode: x.mode, weight: x.weight, question: x.params.prompt || undefined, keywords: x.params.keywords, signal: x.params.signal, cities: x.params.cities })),
            extraQueries: cfg.extraQueries, excludeDomains: cfg.excludeDomains, excludeKeywords: cfg.excludeKeywords, minScore: cfg.minScore, maxResults: cfg.maxResults,
          },
        };
      }));
    })

    /** ایجنت کاندیدهای پیداشده و شرح روش کار را می‌فرستد؛ مثل کشف خودکار به صف تأیید کارشناس می‌رود. */
    .post("/:requestId/submit", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({
        candidates: z.array(z.object({
          name: z.string().trim().min(1).max(200), domain: z.string().trim().min(3).max(300), reason: z.string().trim().max(400).optional(),
          evidenceUrls: z.array(z.string().url()).max(5).optional(), relevance: z.number().int().min(0).max(100).optional(),
          city: z.string().trim().max(60).optional(),
          /** پاسخ ایجنت به معیارهای پروفایل (۰ تا ۱) و بخشی از متن سایت برای معیارهای کلیدواژه و نشانه */
          criteria: z.array(z.object({ id: z.string().max(60), value: z.number().min(0).max(1), note: z.string().max(200).optional() })).max(40).optional(),
          siteText: z.string().max(8000).optional(),
        })).min(1).max(60),
        method: z.object({ queries: z.array(z.string().max(300)).min(1).max(20), sourcesVisited: z.array(z.string().max(300)).max(40), steps: z.array(z.string().max(500)).min(1).max(40) }),
        client: z.string().trim().max(60).optional(),
      }));
      const [req] = await db.select({ id: barterRequests.id }).from(barterRequests).where(eq(barterRequests.id, requestId));
      if (!req) fail(404, "نیاز پیدا نشد");
      const client = body.client || "mcp";
      const seen = new Map<string, (typeof body.candidates)[number]>();
      let marketplaces = 0, invalid = 0;
      for (const cand of body.candidates) {
        const d = normalizeDomain(cand.domain);
        if (!d) { invalid++; continue; }
        if (isMarketplace(d) || isForeignDomain(d)) { marketplaces++; continue; }
        if (!seen.has(d)) seen.set(d, cand);
      }
      const domains = [...seen.keys()];
      const existing = domains.length ? await db.select({ id: suppliers.id, domain: suppliers.domain, dnc: suppliers.doNotContact }).from(suppliers).where(inArray(suppliers.domain, domains)) : [];
      const exBy = new Map(existing.map((s) => [s.domain!, s]));
      const alreadyLead = new Set(existing.length ? (await db.select({ sid: leads.supplierId }).from(leads).where(and(eq(leads.requestId, requestId), inArray(leads.supplierId, existing.map((e) => e.id))))).map((l) => l.sid) : []);
      const fresh = [...seen.entries()].filter(([d]) => { const e = exBy.get(d); return !e || (!e.dnc && !alreadyLead.has(e.id)); });
      const [waitingJob] = await db.select().from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "waiting_agent"))).orderBy(desc(discoveryJobs.id)).limit(1);
      const profile = await loadProfile(db, waitingJob?.profileId);
      const cfg = waitingJob?.profileSnapshot ? sanitizeConfig(waitingJob.profileSnapshot) : sanitizeConfig(profile.config);
      const raws: RawCandidate[] = fresh.map(([domain, cand]) => ({
        name: cand.name, domain, city: cand.city ?? null, sources: [`agent:${client}`], searchedSources: 1, rank: null, evidence: [cand.reason, ...(cand.evidenceUrls ?? [])].filter((x): x is string => !!x),
        existingSupplierId: exBy.get(domain)?.id ?? null, siteText: cand.siteText ?? null,
        external: {
          ...(cand.relevance != null ? { ai_relevance: { value: cand.relevance / 100, note: cand.reason } } : {}),
          ...Object.fromEntries((cand.criteria ?? []).map((x) => [x.id, { value: x.value, note: x.note }])),
        },
      }));
      await attachSiteText(cfg, raws, () => undefined, 30);
      const facts = await buildFacts(deps, requestId, raws);
      const ranked = rankAll(cfg, raws, facts);
      const log = [`ایجنت «${client}»: ${body.candidates.length} کاندید ارسال شد، ${fresh.length} مورد تازه، ${ranked.length} مورد بعد از فیلتر پروفایل «${profile.name}»`, ...(marketplaces ? [`${marketplaces} بازارچه یا سایت خارجی کنار گذاشته شد`] : []), ...(invalid ? [`${invalid} دامنهٔ نامعتبر رد شد`] : [])];
      const jobId = await db.transaction(async (tx) => {
        const [waiting] = await tx.select({ id: discoveryJobs.id }).from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "waiting_agent"))).orderBy(desc(discoveryJobs.id)).limit(1);
        let id = waiting?.id;
        if (id) await tx.update(discoveryJobs).set({ status: "done", finishedAt: new Date(), log, aiScored: true }).where(eq(discoveryJobs.id, id));
        else id = (await tx.insert(discoveryJobs).values({ requestId, query: body.method.queries[0], kind: "agent", status: "done", finishedAt: new Date(), startedBy: c.var.user.id, log, profileId: profile.id, profileSnapshot: cfg }).returning({ id: discoveryJobs.id }))[0].id;
        if (ranked.length) {
          const byDomain = new Map(fresh.map(([d, cand]) => [d, cand]));
          await tx.insert(discoveryCandidates).values(ranked.map((r) => {
            const cand = byDomain.get(r.raw.domain)!;
            return {
              jobId: id!, requestId, name: r.raw.name, domain: r.raw.domain, city: r.raw.city ?? null, source: `agent:${client}`, evidence: cand.evidenceUrls?.[0] ?? null, score: r.score, aiReason: r.reason ?? cand.reason ?? null,
              breakdown: r.breakdown, facts: { ...r.facts, siteText: r.facts.siteText ? r.facts.siteText.slice(0, 12000) : null } as unknown as Record<string, unknown>,
              existingSupplierId: r.raw.existingSupplierId ?? null,
              agentLog: { client, queries: body.method.queries, sourcesVisited: body.method.sourcesVisited, steps: body.method.steps, evidenceUrls: cand.evidenceUrls ?? [], reason: cand.reason ?? null },
            };
          })).onConflictDoNothing();
        }
        await audit(tx, { actorId: c.var.user.id, action: "agent_submit", entity: "discovery", entityId: String(requestId), after: { client, submitted: body.candidates.length, accepted: ranked.length, queries: body.method.queries, profileId: profile.id } });
        return id!;
      });
      await enrichTopCandidates(deps, ranked.map((r) => ({ domain: r.raw.domain, name: r.raw.name })), requestId).catch((e) => console.error(e));
      return c.json({ jobId, accepted: ranked.length, skipped: body.candidates.length - ranked.length, note: "کاندیدها در صف تأیید کارشناس قرار گرفتند" }, 201);
    })

    /** امتیازدهی دوباره به کاندیدهای در انتظار با پروفایل دیگر یا تنظیم تازه؛ بدون جست‌وجوی مجدد در وب. */
    .post("/:requestId/rescore", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const { profileId, overrides } = await parseBody(c, z.object({ profileId: z.number().int().positive().nullable().optional(), overrides: OverridesSchema.optional() }));
      const [req] = await db.select({ title: barterRequests.title }).from(barterRequests).where(eq(barterRequests.id, requestId));
      if (!req) fail(404, "نیاز پیدا نشد");
      const profile = await loadProfile(db, profileId);
      const cfg = applyOverrides(sanitizeConfig(profile.config), overrides as ScoringOverrides | undefined);
      const rows = await db.select().from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.status, "pending"))).orderBy(asc(discoveryCandidates.id));
      if (!rows.length) return c.json({ rescored: 0, hidden: 0, profile: profile.name });
      const raws: RawCandidate[] = rows.map((r) => {
        const f = (r.facts ?? {}) as { sources?: string[]; searchedSources?: number; rank?: number | null; evidence?: string[]; siteText?: string | null; external?: RawCandidate["external"] };
        return { name: r.name, domain: r.domain, city: r.city, sources: f.sources ?? r.source.split("+"), searchedSources: f.searchedSources, rank: f.rank ?? null, evidence: f.evidence ?? (r.evidence ? [r.evidence] : []), existingSupplierId: r.existingSupplierId, siteText: f.siteText ?? null, external: f.external };
      });
      await attachSiteText(cfg, raws, () => undefined, 40);
      const facts = await buildFacts(deps, requestId, raws);
      const ranked = rankAll(cfg, raws, facts, { keepExcluded: true });
      const byDomain = new Map(ranked.map((r) => [r.raw.domain, r]));
      let hidden = 0;
      await db.transaction(async (tx) => {
        for (const r of rows) {
          const x = byDomain.get(r.domain);
          if (!x) continue;
          // کاندیدی که فیلترهای پروفایل جدید را رد می‌کند حذف نمی‌شود؛ فقط امتیازش صفر و دلیلش نوشته می‌شود تا کارشناس تصمیم بگیرد
          if (x.excluded || x.score < cfg.minScore) {
            hidden++;
            await tx.update(discoveryCandidates).set({ score: 0, breakdown: x.breakdown, aiReason: x.excluded ? `رد شد: ${x.excludedReason}` : `زیر حداقل امتیاز (${cfg.minScore}) پروفایل «${profile.name}»` }).where(eq(discoveryCandidates.id, r.id));
            continue;
          }
          await tx.update(discoveryCandidates).set({ score: x.score, breakdown: x.breakdown, aiReason: x.reason ?? r.aiReason, facts: { ...x.facts, siteText: x.facts.siteText ? x.facts.siteText.slice(0, 12000) : null } as unknown as Record<string, unknown> }).where(eq(discoveryCandidates.id, r.id));
        }
        await audit(tx, { actorId: c.var.user.id, action: "rescore", entity: "discovery", entityId: String(requestId), after: { profileId: profile.id, rescored: rows.length - hidden, hidden } });
      });
      return c.json({ rescored: rows.length - hidden, hidden, profile: profile.name });
    })

    /** آخرین اجرا و کاندیدهای در انتظار تأیید یک نیاز. */
    .get("/:requestId", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      let [job] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.requestId, requestId)).orderBy(desc(discoveryJobs.id)).limit(1);
      if (job?.status === "running" && Date.now() - job.startedAt.getTime() > STALE_MS) {
        await db.update(discoveryJobs).set({ status: "failed", finishedAt: new Date() }).where(eq(discoveryJobs.id, job.id));
        job = { ...job, status: "failed" };
      }
      const profileName = job?.profileId ? (await db.select({ n: scoringProfilesT.name }).from(scoringProfilesT).where(eq(scoringProfilesT.id, job.profileId)))[0]?.n ?? null : null;
      const candidates = await db.select().from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.status, "pending")))
        .orderBy(desc(discoveryCandidates.score), discoveryCandidates.id);
      const forQuery = await loadRequestForQuery(deps, requestId);
      const profiles = await loadProfiles(deps, candidates.map((x) => x.domain));
      return c.json({
        mode: String(await readSetting(db, "discovery.mode")),
        searchQueries: forQuery?.searchQueries ?? [],
        effectiveQueries: forQuery ? resolveQueries(forQuery) : [],
        job: job ? { id: job.id, kind: job.kind, status: job.status, query: job.query, log: job.log, aiScored: job.aiScored, profileId: job.profileId, profileName: profileName, extras: job.profileSnapshot ? { extraQueries: sanitizeConfig(job.profileSnapshot).extraQueries, fetchSites: sanitizeConfig(job.profileSnapshot).fetchSites } : null, startedAt: job.startedAt.toISOString(), finishedAt: job.finishedAt?.toISOString() ?? null } : null,
        candidates: candidates.map((x) => ({ id: x.id, name: x.name, domain: x.domain, city: x.city, source: x.source, evidence: x.evidence, score: x.score, aiReason: x.aiReason, agentLog: x.agentLog, existing: !!x.existingSupplierId, breakdown: x.breakdown ?? null, profile: profiles.get(x.domain) ?? null })),
      });
    })

    /**
     * «ذخیره برای بعد»: فروشگاه بدون سرنخ به تأمین‌کننده‌ها اضافه می‌شود (برای نیازهای دیگر هم کاربرد دارد)،
     * از صف این نیاز بیرون می‌رود و برایش تحقیق و پیشنهاد محصول کاتالوگ اجرا می‌شود.
     */
    .post("/save", async (c) => {
      const body = await parseBody(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(100) }));
      const rows = await db.select().from(discoveryCandidates).where(and(inArray(discoveryCandidates.id, body.ids), eq(discoveryCandidates.status, "pending")));
      const saved: { supplierId: string; domain: string; name: string }[] = [];
      let skippedDnc = 0;
      await db.transaction(async (tx) => {
        for (const r of rows) {
          const [claim] = await tx.update(discoveryCandidates).set({ status: "saved", decidedBy: c.var.user.id }).where(and(eq(discoveryCandidates.id, r.id), eq(discoveryCandidates.status, "pending"))).returning({ id: discoveryCandidates.id });
          if (!claim) continue;
          let [ex] = await tx.select({ id: suppliers.id, dnc: suppliers.doNotContact }).from(suppliers).where(eq(suppliers.domain, r.domain));
          if (ex?.dnc) { skippedDnc++; continue; }
          if (!ex) {
            const [made] = await tx.insert(suppliers).values({ name: (/torob|emalls|agent:/.test(r.source) && r.name.trim()) || r.domain, nameKey: squashKey(r.domain), domain: r.domain, city: r.city, source: "ai", notes: `ذخیره‌شده از کشف (${r.source}): ${r.name}` }).onConflictDoNothing().returning({ id: suppliers.id });
            ex = made ? { id: made.id, dnc: false } : (await tx.select({ id: suppliers.id, dnc: suppliers.doNotContact }).from(suppliers).where(eq(suppliers.domain, r.domain)))[0];
          }
          if (!ex) continue;
          await tx.update(discoveryCandidates).set({ existingSupplierId: ex.id }).where(eq(discoveryCandidates.id, r.id));
          saved.push({ supplierId: ex.id, domain: r.domain, name: r.name });
        }
        await audit(tx, { actorId: c.var.user.id, action: "discovery_save", entity: "discovery", after: { ids: rows.map((r) => r.id), saved: saved.length, skippedDnc } });
      });
      // تحقیق دربارهٔ شرکت و پیشنهاد محصول برای تأمین‌کنندهٔ تازه (پس‌زمینه؛ خطا کار را خراب نمی‌کند)
      void (async () => {
        await enrichMany(deps, saved.map((x) => ({ domain: x.domain, name: x.name })), { force: false }).catch(() => undefined);
        for (const x of saved) await suggestSupplierProducts(deps, x.supplierId).catch(() => undefined);
      })();
      await Promise.all(saved.map((x) => syncProfileContacts(deps, x.domain).catch(() => undefined)));
      return c.json({ saved: saved.length, skippedDnc });
    })

    /** تأیید دسته‌ای = ساخت تأمین‌کننده (اگر نبود) + سرنخ در مرحلهٔ «جدید» برای کاربر جاری. رد = حذف از صف. */
    .post("/decide", async (c) => {
      const body = await parseBody(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(100), action: z.enum(["approve", "reject"]) }));
      const rows = await db.select().from(discoveryCandidates).where(and(inArray(discoveryCandidates.id, body.ids), eq(discoveryCandidates.status, "pending")));
      const reqIds = [...new Set(rows.map((r) => r.requestId))];
      if (body.action === "approve" && reqIds.length) {
        const closed = await db.select({ id: barterRequests.id }).from(barterRequests).where(and(inArray(barterRequests.id, reqIds), or(inArray(barterRequests.status, ["done", "cancelled"]), isNotNull(barterRequests.archivedAt))));
        if (closed.length) fail(409, "این نیاز بسته یا آرشیو شده است؛ کاندیدی به آن اضافه نمی‌شود");
      }
      let leadsCreated = 0, skippedDnc = 0, claimedRows: typeof rows = [];
      await db.transaction(async (tx) => {
        for (const r of rows) {
          // هر کاندید فقط یک بار «گرفته» می‌شود؛ دو کارشناسِ هم‌زمان نمی‌توانند هر دو تأیید کنند
          const [claim] = await tx.update(discoveryCandidates).set({ status: body.action === "approve" ? "approved" : "rejected", decidedBy: c.var.user.id }).where(and(eq(discoveryCandidates.id, r.id), eq(discoveryCandidates.status, "pending"))).returning({ id: discoveryCandidates.id });
          if (!claim) continue;
          if (body.action === "reject") { claimedRows.push(r); continue; }
          let supplierId = r.existingSupplierId;
          if (!supplierId) {
            const [ex] = await tx.select({ id: suppliers.id, dnc: suppliers.doNotContact }).from(suppliers).where(eq(suppliers.domain, r.domain));
            if (ex?.dnc) { skippedDnc++; await tx.update(discoveryCandidates).set({ status: "rejected" }).where(eq(discoveryCandidates.id, r.id)); continue; }
            supplierId = ex?.id ?? null;
            if (!supplierId) {
              const [made] = await tx.insert(suppliers).values({ name: (/torob|emalls|agent:/.test(r.source) && r.name.trim()) || r.domain, nameKey: squashKey(r.domain), domain: r.domain, city: r.city, source: "ai", notes: `کشف‌شده از ${r.source}: ${r.name}` }).onConflictDoNothing().returning({ id: suppliers.id });
              supplierId = made?.id ?? (await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.domain, r.domain)))[0]?.id ?? null;
            }
          } else {
            const [ex] = await tx.select({ dnc: suppliers.doNotContact }).from(suppliers).where(eq(suppliers.id, supplierId));
            if (ex?.dnc) { skippedDnc++; await tx.update(discoveryCandidates).set({ status: "rejected" }).where(eq(discoveryCandidates.id, r.id)); continue; }
          }
          if (!supplierId) continue;
          const [rq] = await tx.select({ assigneeId: barterRequests.assigneeId, status: barterRequests.status }).from(barterRequests).where(eq(barterRequests.id, r.requestId));
          const ownerId = rq?.assigneeId ?? c.var.user.id;
          const added = await tx.insert(leads).values({ requestId: r.requestId, supplierId, ownerId, stage: "queued" }).onConflictDoNothing().returning({ id: leads.id });
          await recordLeadEvents(tx, added.map((l) => ({ leadId: l.id, requestId: r.requestId, type: "created" as const, toStage: "queued", toOwner: ownerId, actorId: c.var.user.id })));
          leadsCreated += added.length;
          if (added.length) {
            await suggestFromLeads(tx, [supplierId], r.requestId);
            if (rq?.status === "open") await tx.update(barterRequests).set({ status: "in_progress" }).where(eq(barterRequests.id, r.requestId));
          }
          await tx.update(discoveryCandidates).set({ existingSupplierId: supplierId }).where(eq(discoveryCandidates.id, r.id));
          claimedRows.push(r);
        }
        await audit(tx, { actorId: c.var.user.id, action: `discovery_${body.action}`, entity: "discovery", after: { ids: claimedRows.map((r) => r.id), skippedDnc } });
      });
      if (body.action === "approve") await Promise.all(claimedRows.map((r) => syncProfileContacts(deps, r.domain).catch(() => undefined)));
      return c.json({ decided: claimedRows.length, leadsCreated, skippedDnc });
    })
}
