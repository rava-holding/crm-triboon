import { requestScope } from "../auth/request-scope";
import { checkSeoActivity } from "../scoring/seo";
import { Hono } from "hono";
import { and, asc, eq, ne } from "drizzle-orm";
import { z } from "zod";
import {
  CRITERION_KINDS, CRITERION_KIND_HINTS, CRITERION_KIND_LABELS, CRITERION_PRESETS, SCORING_TEMPLATES, SITE_SIGNALS, SITE_SIGNAL_LABELS,
  RETIRED_KINDS, defaultScoringConfig, normalizeDomain, sanitizeConfig, type ScoringConfig,
} from "@triboon/shared";
import { barterRequests, scoringProfiles } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { aiConfig } from "../ai/llm";
import { listAiModels } from "../discovery/aisearch";
import { searchModelProblems, sourcesAvailable } from "../discovery/availability";
import { ensureDefaultProfile, toProfile } from "../scoring/profiles";
import { buildFacts, rankAll, attachSiteText, type RawCandidate } from "../scoring/rank";
import { fetchSiteText } from "../scoring/site";
import { internalCandidates } from "./requests";

const ConfigIn = z.unknown().transform((v) => sanitizeConfig(v));
const Meta = z.object({ name: z.string().trim().min(2, "نام پروفایل را وارد کنید").max(60), description: z.string().trim().max(400).optional() });

/** پروفایل‌های امتیازدهی کشف و جست‌وجوی تأمین‌کننده: خواندن برای همهٔ کارشناسان، ساخت و ویرایش برای مدیر. */
export function scoringRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("pipeline.work"))

    /** فهرست معیارها، نمونه‌ها و قالب‌ها برای ویرایشگر. */
    .get("/catalog", async (c) => c.json({
      kinds: CRITERION_KINDS.filter((k) => !RETIRED_KINDS.includes(k)).map((k) => ({ kind: k, label: CRITERION_KIND_LABELS[k], hint: CRITERION_KIND_HINTS[k] })),
      siteSignals: SITE_SIGNALS.map((s) => ({ id: s, label: SITE_SIGNAL_LABELS[s] })),
      presets: CRITERION_PRESETS.map((p) => ({ key: p.key, title: p.title, criterion: p.build() })),
      templates: SCORING_TEMPLATES.map((t) => ({ key: t.key, name: t.name, description: t.description, config: t.build() })),
      aiAvailable: !!(await aiConfig(deps)),
      /** کدام منبع‌های کشف الان واقعاً کار می‌کنند (برای نشان‌دادن فقط منبع‌های فعال به کارشناس) */
      sourcesAvailable: await sourcesAvailable(deps),
    }))

    /** فهرست زندهٔ مدل‌های OpenRouter برای انتخاب مدل جست‌وجوی هوش مصنوعی. */
    .get("/ai-models", async (c) => {
      // مدلی که آخرین جست‌وجویش از این سرور ۴۰۳ گرفت علامت می‌خورد
      const problems = await searchModelProblems(db);
      return c.json((await listAiModels(deps)).map((m) => (problems.has(m.id) ? { ...m, blocked: true, problem: problems.get(m.id) } : m)));
    })

    .get("/profiles", async (c) => {
      await ensureDefaultProfile(db);
      const rows = await db.select().from(scoringProfiles).where(eq(scoringProfiles.archived, false)).orderBy(asc(scoringProfiles.id));
      return c.json(rows.map((r) => toProfile(r)));
    })

    .get("/profiles/:id", async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "پروفایل پیدا نشد");
      const [r] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.id, id));
      if (!r) fail(404, "پروفایل پیدا نشد");
      return c.json(toProfile(r));
    })

    .post("/profiles", requirePerm("discovery.configure"), async (c) => {
      const body = await parseBody(c, Meta.extend({ config: ConfigIn.optional(), templateKey: z.string().optional() }));
      const tpl = SCORING_TEMPLATES.find((t) => t.key === body.templateKey);
      const config: ScoringConfig = body.config ?? tpl?.build() ?? defaultScoringConfig();
      await ensureDefaultProfile(db);
      const [row] = await db.insert(scoringProfiles).values({ name: body.name, description: body.description ?? tpl?.description ?? "", config, createdBy: c.var.user.id, updatedBy: c.var.user.id }).returning();
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "scoring_profile", entityId: String(row.id), after: { name: row.name } });
      return c.json(toProfile(row), 201);
    })

    .put("/profiles/:id", requirePerm("discovery.configure"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "پروفایل پیدا نشد");
      const body = await parseBody(c, Meta.partial().extend({ config: ConfigIn.optional() }));
      const [before] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.id, id));
      if (!before || before.archived) fail(404, "پروفایل پیدا نشد");
      const [row] = await db.update(scoringProfiles).set({
        ...(body.name ? { name: body.name } : {}), ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.config ? { config: body.config } : {}), version: before.version + 1, updatedBy: c.var.user.id, updatedAt: new Date(),
      }).where(eq(scoringProfiles.id, id)).returning();
      await audit(db, { actorId: c.var.user.id, action: "update", entity: "scoring_profile", entityId: String(id), before: { name: before.name, version: before.version, config: before.config }, after: { name: row.name, version: row.version, config: row.config } });
      return c.json(toProfile(row));
    })

    .post("/profiles/:id/duplicate", requirePerm("discovery.configure"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "پروفایل پیدا نشد");
      const [src] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.id, id));
      if (!src) fail(404, "پروفایل پیدا نشد");
      const [row] = await db.insert(scoringProfiles).values({ name: `${src.name} (کپی)`.slice(0, 60), description: src.description, config: src.config, createdBy: c.var.user.id, updatedBy: c.var.user.id }).returning();
      await audit(db, { actorId: c.var.user.id, action: "duplicate", entity: "scoring_profile", entityId: String(row.id), after: { from: id } });
      return c.json(toProfile(row), 201);
    })

    .post("/profiles/:id/default", requirePerm("discovery.configure"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "پروفایل پیدا نشد");
      const [p] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.id, id));
      if (!p || p.archived) fail(404, "پروفایل پیدا نشد");
      await db.transaction(async (tx) => {
        await tx.update(scoringProfiles).set({ isDefault: false }).where(ne(scoringProfiles.id, id));
        await tx.update(scoringProfiles).set({ isDefault: true }).where(eq(scoringProfiles.id, id));
      });
      await audit(db, { actorId: c.var.user.id, action: "set_default", entity: "scoring_profile", entityId: String(id) });
      return c.json({ ok: true });
    })

    .delete("/profiles/:id", requirePerm("discovery.configure"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "پروفایل پیدا نشد");
      const [p] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.id, id));
      if (!p || p.archived) fail(404, "پروفایل پیدا نشد");
      if (p.isDefault) fail(400, "پروفایل پیش‌فرض را نمی‌شود حذف کرد؛ اول پروفایل دیگری را پیش‌فرض کنید");
      await db.update(scoringProfiles).set({ archived: true, updatedBy: c.var.user.id, updatedAt: new Date() }).where(and(eq(scoringProfiles.id, id)));
      await audit(db, { actorId: c.var.user.id, action: "archive", entity: "scoring_profile", entityId: String(id), before: { name: p.name } });
      return c.json({ ok: true });
    })

    /** آزمایشگاه: با پیکربندی ذخیره‌نشده، تأمین‌کننده‌های داخلی یک نیاز را امتیاز می‌دهد تا اثر تغییر دیده شود. */
    .post("/preview", async (c) => {
      const body = await parseBody(c, z.object({ requestId: z.number().int().positive(), config: ConfigIn, q: z.string().trim().max(80).optional() }));
      const [req] = await db.select({ id: barterRequests.id }).from(barterRequests).where(and(eq(barterRequests.id, body.requestId), requestScope(c.var.user, barterRequests.id)));
      if (!req) fail(404, "نیاز پیدا نشد");
      return c.json(await internalCandidates(deps, body.requestId, body.config, body.q, true));
    })

    /** آزمایشگاه: یک دامنه را زنده بررسی می‌کند (در صورت نیاز متن سایت را می‌خواند) و ریز امتیازش را نشان می‌دهد. */
    .post("/preview-domain", async (c) => {
      const body = await parseBody(c, z.object({ requestId: z.number().int().positive(), config: ConfigIn, domain: z.string().trim().min(3).max(200) }));
      const domain = normalizeDomain(body.domain);
      if (!domain) fail(400, "دامنه نامعتبر است", { domain: "مثل example.ir وارد کنید" });
      const [req] = await db.select({ title: barterRequests.title }).from(barterRequests).where(and(eq(barterRequests.id, body.requestId), requestScope(c.var.user, barterRequests.id)));
      if (!req) fail(404, "نیاز پیدا نشد");
      const { suppliers } = await import("../db/schema");
      const [ex] = await db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.domain, domain));
      const raw: RawCandidate = { name: ex?.name ?? domain, domain, sources: ["manual"], rank: null, evidence: [], existingSupplierId: ex?.id ?? null };
      const notes: string[] = [];
      await attachSiteText(body.config, [raw], (m) => notes.push(m));
      if (!raw.siteText && body.config.fetchSites) raw.siteText = await fetchSiteText(domain);
      const facts = await buildFacts(deps, body.requestId, [raw]);
      if (body.config.criteria.some((x) => x.enabled && x.kind === "seo_activity")) {
        const seo = await checkSeoActivity(deps, domain, raw.name);
        if (seo.facts) facts[0].seo = seo.facts; else facts[0].seoNote = seo.reason ?? null;
      }
      const [r] = rankAll(body.config, [raw], facts, { keepExcluded: true });
      return c.json({ domain, existing: !!ex, siteRead: !!raw.siteText, score: r.score, excluded: r.excluded, excludedReason: r.excludedReason, breakdown: r.breakdown, notes });
    });
}

