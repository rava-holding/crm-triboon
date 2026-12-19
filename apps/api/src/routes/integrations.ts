import { Hono } from "hono";
import { z } from "zod";
import { AiError, aiConfig, chatJson, queryModelOverride, spentTodayUsd } from "../ai/llm";
import { PROVIDER_ROLES, providerModel } from "../ai/providers";
import { searchModelProblems } from "../discovery/availability";
import { readSecret, readSetting } from "./settings";
import { rawWebSearch } from "../discovery/websearch";
import { searchUsageSummary, resetSerperBalanceCache } from "../discovery/search-usage";
import { reachSearchGated } from "../discovery/reach-gated";
import { testOpenPageRankConnection } from "../discovery/open-pagerank-gated";
import { buildSeoToolsHubDto, testSeoToolById } from "../seo-tools/hub";
import { and, desc, eq, sql } from "drizzle-orm";
import { aiUsage, barterRequests, discoveryCandidates, discoveryJobs } from "../db/schema";
import { aiCriteria, sanitizeConfig } from "@triboon/shared";
import { loadProfile } from "../scoring/profiles";
import { scoreWithModel, type RawCandidate } from "../scoring/rank";
import { loadNeed } from "../scoring/need";
import { audit } from "../lib/audit";
import { fail } from "../context";
import { getCrmAdapter } from "../integrations/crm";
import { MailError, mailStatus, sendMail } from "../integrations/mail";
import { parseBody, type AppDeps, type AppEnv } from "../context";
import { requireAuth, requirePerm } from "../auth/middleware";

const MailTestBody = z.object({ to: z.string().trim().toLowerCase().pipe(z.email("ایمیل نامعتبر است")) });

export function integrationRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .use(requireAuth(deps))

    .get("/ai/usage", requirePerm("settings.view"), async (c) => {
      const cfg = await aiConfig(deps);
      return c.json({ configured: !!cfg, model: cfg?.model ?? null, spentTodayUsd: await spentTodayUsd(deps.db), capUsd: cfg?.capUsd ?? null });
    })

    /**
     * گزارش مصرف هوش مصنوعی: جمع، تفکیک روز/مدل/کاربرد و تک‌تک فراخوانی‌ها (۵۰ مورد در هر صفحه).
     * فیلتر: days (پیش‌فرض ۳۰)، purpose، model، requestId، page. هزینه از خودِ OpenRouter می‌آید، نه تخمین ما.
     */
    .get("/ai/usage/report", requirePerm("settings.view"), async (c) => {
      const q = c.req.query();
      const days = Math.min(365, Math.max(1, Number(q.days) || 30));
      const page = Math.max(1, Number(q.page) || 1);
      const requestId = Number(q.requestId) || null;
      const since = new Date(Date.now() - days * 86_400_000).toISOString();
      const where = sql`${aiUsage.at} >= ${since}::timestamptz ${q.purpose ? sql`and ${aiUsage.purpose} = ${q.purpose}` : sql``} ${q.model ? sql`and ${aiUsage.model} = ${q.model}` : sql``} ${requestId ? sql`and ${aiUsage.requestId} = ${requestId}` : sql``}`;
      const [totals] = await deps.db.execute<{ calls: number; prompt: string; completion: string; cost: string }>(sql`
        select count(*)::int calls, coalesce(sum(prompt_tokens),0)::text prompt, coalesce(sum(completion_tokens),0)::text completion, coalesce(sum(cost_usd),0)::text cost from ai_usage where ${where}`);
      const group = async (col: ReturnType<typeof sql.raw>) => deps.db.execute<{ k: string; calls: number; cost: string }>(sql`
        select ${col} k, count(*)::int calls, coalesce(sum(cost_usd),0)::text cost from ai_usage where ${where} group by 1 order by 3 desc limit 60`);
      const [byDay, byModel, byPurpose] = await Promise.all([
        deps.db.execute<{ k: string; calls: number; cost: string }>(sql`select to_char(at at time zone 'Asia/Tehran','YYYY-MM-DD') k, count(*)::int calls, coalesce(sum(cost_usd),0)::text cost from ai_usage where ${where} group by 1 order by 1 desc limit 60`),
        group(sql.raw("model")), group(sql.raw("purpose")),
      ]);
      const rows = await deps.db.execute<{ id: string; at: string; purpose: string; model: string; prompt_tokens: number; completion_tokens: number; cost_usd: string; request_id: number | null; code: string | null; provider: string | null }>(sql`
        select ai_usage.id::text id, ai_usage.at, ai_usage.purpose, ai_usage.model, ai_usage.prompt_tokens, ai_usage.completion_tokens, ai_usage.cost_usd::text cost_usd, ai_usage.request_id, r.code, ap.name provider
        from ai_usage left join barter_requests r on r.id = ai_usage.request_id left join ai_providers ap on ap.id = ai_usage.provider_id where ${where}
        order by ai_usage.at desc limit 50 offset ${(page - 1) * 50}`);
      const cfg = await aiConfig(deps);
      return c.json({
        days, page, spentTodayUsd: await spentTodayUsd(deps.db), capUsd: cfg?.capUsd ?? null,
        totals: { calls: totals?.calls ?? 0, promptTokens: Number(totals?.prompt ?? 0), completionTokens: Number(totals?.completion ?? 0), costUsd: Number(totals?.cost ?? 0) },
        byDay: byDay.map((r) => ({ day: r.k, calls: r.calls, costUsd: Number(r.cost) })),
        byModel: byModel.map((r) => ({ model: r.k, calls: r.calls, costUsd: Number(r.cost) })),
        byPurpose: byPurpose.map((r) => ({ purpose: r.k, calls: r.calls, costUsd: Number(r.cost) })),
        rows: rows.map((r) => ({ id: r.id, at: new Date(r.at).toISOString(), purpose: r.purpose, model: r.model, promptTokens: r.prompt_tokens, completionTokens: r.completion_tokens, costUsd: Number(r.cost_usd), requestId: r.request_id, requestCode: r.code, provider: r.provider })),
      });
    })

    /** تست اتصال: یک پرسش کوتاه؛ نتیجه (و هزینه) در ai_usage ثبت می‌شود. */
    /**
     * وضعیت مدل‌ها: هر مدلی که سیستم به آن تکیه دارد (اصلی، سبک، پشتیبان، جست‌وجوی فروشگاه پروفایل پیش‌فرض) با نقش‌هایش.
     * `blocked` یعنی آخرین جست‌وجو با آن از این سرور ۴۰۳ گرفت؛ نتیجهٔ تست زنده را `POST /ai/test` می‌دهد.
     */
    .get("/ai/models-health", requirePerm("settings.view"), async (c) => {
      const cfg = await aiConfig(deps);
      const roles = new Map<string, string[]>();
      const add = (m: string | null | undefined, role: string) => { if (m?.trim()) roles.set(m.trim(), [...(roles.get(m.trim()) ?? []), role]); };
      // ارائه‌دهندهٔ سفارشی فعال: فقط مدل‌های نقش‌های او استفاده می‌شوند و سابقهٔ ۴۰۳ مدل‌های OpenRouter بی‌ربط است
      if (cfg?.provider) {
        const label: Record<string, string> = { main: "اصلی", light: "کارهای سبک", suggest: "پیشنهاد هوشمند", search: "جست‌وجوی وب" };
        for (const r of PROVIDER_ROLES) add(providerModel(cfg.provider, r), label[r]);
        return c.json({ configured: true, provider: cfg.provider.name, models: [...roles].map(([id, r]) => ({ id, roles: r, blocked: false })) });
      }
      add(cfg?.model, "اصلی");
      add(await queryModelOverride(deps), "کارهای سبک");
      add(String(await readSetting(deps.db, "ai.fallbackModel") ?? ""), "پشتیبان");
      const profile = await loadProfile(deps.db, null);
      const search = sanitizeConfig(profile.config).sources;
      if (search.ai) for (const m of search.aiModels) add(m, "جست‌وجوی فروشگاه");
      const blocked = await searchModelProblems(deps.db);
      return c.json({ configured: !!cfg, models: [...roles].map(([id, r]) => ({ id, roles: r, blocked: blocked.has(id) })) });
    })

    /** تست یک پرسش کوتاه (هزینهٔ ناچیز)؛ با `model` همان مدل را می‌سنجد، بدون آن مدل اصلی را. `status` برای نمایش وضعیت است. */
    /**
     * تست اتصال جست‌وجوی وب: موتور رسمی انتخاب‌شده (گوگل CSE/SerpAPI/Serper) و agent-reach (Exa) جدا امتحان می‌شوند
     * تا معلوم شود کلید درست است، اعتبار مانده، و کدام موتور خراب است. هزینه: یک جست‌وجو برای هر موتور.
     */
    .get("/search/usage", requirePerm("settings.view"), async (c) => c.json(await searchUsageSummary(deps)))

    .post("/open-pagerank/test", requirePerm("settings.manage"), async (c) => {
      const t0 = Date.now();
      const result = await testOpenPageRankConnection(deps, c.req.raw.signal);
      return c.json({ ...result, ms: Date.now() - t0 });
    })

    .get("/seo-tools", requirePerm("settings.view"), async (c) => c.json(await buildSeoToolsHubDto(deps)))

    .post("/seo-tools/:id/test", requirePerm("settings.manage"), async (c) => {
      const id = c.req.param("id");
      const body = (await c.req.json().catch(() => ({}))) as { confirmPaid?: boolean };
      const result = await testSeoToolById(deps, id, c.req.raw.signal, { confirmPaid: body.confirmPaid === true });
      return c.json(result);
    })

    .post("/search/test", requirePerm("settings.manage"), async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as { confirmPaid?: boolean };
      if (body.confirmPaid !== true) {
        return c.json({
          ok: false,
          engines: [],
          message: "برای تست زنده حدود ۱ اعتبار Serper مصرف می‌شود؛ دوباره با تأیید بزنید.",
          needsConfirm: true,
        });
      }
      resetSerperBalanceCache();
      type Engine = { name: string; label: string; ok: boolean; message: string; ms?: number; results?: number };
      const engines: Engine[] = [];
      const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
      const hasKey = !!(await readSecret(deps, "discovery.webSearchKey"));
      const LABEL: Record<string, string> = { google_cse: "Google Programmable Search", serpapi: "SerpAPI", serper: "Serper.dev" };
      if (provider === "none") engines.push({ name: "provider", label: "جست‌وجوی گوگل", ok: false, message: "ارائه‌دهنده‌ای ذخیره نشده؛ گزینه را انتخاب و «ذخیره» را بزنید" });
      else if (!hasKey) engines.push({ name: "provider", label: LABEL[provider] ?? provider, ok: false, message: "کلید API ذخیره نشده" });
      else {
        const t0 = Date.now();
        try {
          const r = await rawWebSearch(deps, "فروشگاه اینترنتی لوازم تحریر", undefined, { purpose: "test" });
          engines.push({ name: "provider", label: LABEL[provider] ?? provider, ok: r.hits.length > 0, message: r.hits.length ? `${r.hits.length} نتیجه برگشت` : "پاسخ آمد ولی بدون نتیجه", ms: Date.now() - t0, results: r.hits.length });
        } catch (e) {
          const m = e instanceof Error ? e.message : "خطا";
          const why = /\b(401|403)\b/.test(m) ? "کلید نامعتبر است یا اجازه ندارد" : /credit|quota|limit|402|429/i.test(m) ? "اعتبار یا سهمیه تمام شده" : m;
          engines.push({ name: "provider", label: LABEL[provider] ?? provider, ok: false, message: why, ms: Date.now() - t0 });
        }
      }
      if ((await readSetting(deps.db, "reach.enabled")) === true) {
        const t0 = Date.now();
        try {
          const r = await reachSearchGated(deps, "فروشگاه اینترنتی لوازم تحریر", 2, { purpose: "test" });
          engines.push({ name: "reach", label: "agent-reach (Exa)", ok: r.length > 0, message: r.length ? `${r.length} نتیجه برگشت` : "پاسخ آمد ولی بدون نتیجه", ms: Date.now() - t0, results: r.length });
        } catch (e) {
          const m = e instanceof Error ? e.message : "خطا";
          engines.push({ name: "reach", label: "agent-reach (Exa)", ok: false, message: /paused/i.test(m) ? "موقتاً متوقف شده (سرویس بیرونی خراب است؛ خودش برمی‌گردد)" : m.slice(0, 160), ms: Date.now() - t0 });
        }
      }
      const ok = engines.some((e) => e.ok);
      const u = await searchUsageSummary(deps);
      const usage = u.cap ? `مصرف: ${u.used} از ${u.cap} اعتبار` : `مصرف: ${u.used} اعتبار`;
      return c.json({
        ok,
        engines,
        message: `${ok ? "جست‌وجوی وب کار می‌کند" : "هیچ موتور جست‌وجویی جواب نداد"} — ${usage}`,
        balance: u.balance,
      });
    })

    .post("/ai/test", requirePerm("settings.manage"), async (c) => {
      const started = Date.now();
      const body = z.object({ model: z.string().trim().regex(/^[\w.\-:/@]{3,100}$/).optional() }).safeParse(await c.req.json().catch(() => ({})));
      if (!body.success) fail(400, "شناسهٔ مدل نامعتبر است");
      if (body.data.model && (await aiConfig(deps))?.provider) fail(400, "با ارائه‌دهندهٔ سفارشی فعال، تست مدل مشخص ممکن نیست؛ مدل‌ها را در تب هوش مصنوعی تنظیم کنید یا ارائه‌دهنده را غیرفعال کنید");
      try {
        const reply = await chatJson(deps, "test", "Reply with JSON only: {\"ok\":true}", "ping", { timeoutMs: 30_000, model: body.data.model }) as { ok?: boolean };
        return c.json({ ok: reply.ok === true, status: reply.ok === true ? "ok" : "error", message: reply.ok === true ? "اتصال برقرار است" : "پاسخ غیرمنتظره", ms: Date.now() - started });
      } catch (e) {
        const st = e instanceof AiError ? e.status : undefined;
        const status = st === 403 ? "blocked" : st === 401 ? "key" : st === 402 ? "credit" : st === 404 ? "notfound" : "error";
        return c.json({ ok: false, status, message: e instanceof AiError ? e.message : "خطای نامشخص", ms: Date.now() - started });
      }
    })

    /**
     * مقایسهٔ چند مدل روی کاندیدهای واقعی یک نیاز: همان پرسش امتیازدهی با هر مدل، بدون ذخیرهٔ نتیجه.
     * خروجی هزینه، زمان و میزان اختلاف هر مدل با مدل اول را می‌دهد تا ارزان‌ترین مدلِ هم‌نظر با بقیه انتخاب شود.
     */
    .post("/ai/compare", requirePerm("settings.manage"), async (c) => {
      const body = await parseBody(c, z.object({ requestId: z.number().int().positive(), models: z.array(z.string().trim().min(3).max(100)).min(1).max(5), limit: z.number().int().min(3).max(40).optional() }));
      if (!(await aiConfig(deps))) fail(400, "اول کلید OpenRouter و یک مدل پیش‌فرض را در تنظیمات وارد کنید");
      if ((await aiConfig(deps))?.provider) fail(400, "مقایسهٔ مدل‌ها فقط روی OpenRouter ممکن است؛ اول ارائه‌دهندهٔ سفارشی را غیرفعال کنید");
      const { db } = deps;
      const [req] = await db.select({ title: barterRequests.title }).from(barterRequests).where(eq(barterRequests.id, body.requestId));
      if (!req) fail(404, "نیاز پیدا نشد");
      const need = await loadNeed(db, body.requestId);
      const rows = await db.select().from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, body.requestId), eq(discoveryCandidates.status, "pending"))).orderBy(desc(discoveryCandidates.score)).limit(body.limit ?? 20);
      if (!rows.length) fail(400, "این نیاز کاندید کشف‌شده ندارد؛ اول یک کشف اجرا کنید");
      const [job] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.requestId, body.requestId)).orderBy(desc(discoveryJobs.id)).limit(1);
      const profile = await loadProfile(db, job?.profileId);
      const crit = aiCriteria(sanitizeConfig(profile.config)).map((x) => ({ id: x.id, question: x.params.prompt || x.label }));
      const criteria = crit.length ? crit : [{ id: "relevance", question: "How suitable is this store as a supplier for the stated need? (0 = unrelated, 1 = ideal)" }];
      const raws: RawCandidate[] = rows.map((r) => {
        const f = (r.facts ?? {}) as { sources?: string[]; evidence?: string[]; siteText?: string | null };
        return { name: r.name, domain: r.domain, city: r.city, sources: f.sources ?? [r.source], rank: null, evidence: f.evidence ?? (r.evidence ? [r.evidence] : []), existingSupplierId: r.existingSupplierId, siteText: f.siteText ?? null };
      });
      type Answer = { domain: string; criterion: string; value: number; note?: string };
      type Result = { model: string; ok: boolean; error?: string; ms?: number; costUsd?: number; siteOmitted?: boolean; preview?: string; promptTokens?: number; completionTokens?: number; answers: Answer[] };
      const results: Result[] = [];
      for (const model of body.models) {
        try {
          const r = await scoreWithModel(deps, model, need, criteria, raws, body.requestId);
          results.push({ ...r.usage, model, ok: true, answers: r.answers, siteOmitted: r.siteOmitted, preview: r.preview });
        } catch (e) { results.push({ model, ok: false, error: e instanceof AiError ? e.message : "خطا", answers: [] }); }
      }
      // اختلاف میانگین مطلق هر مدل با اولین مدلی که پاسخ داده روی پاسخ‌های مشترک (کمتر = هم‌نظرتر)
      const base = new Map(results.find((r) => r.answers.length)?.answers.map((a) => [`${a.domain}|${a.criterion}`, a.value]));
      const summary = results.map((r) => {
        const diffs = r.answers.flatMap((a) => (base.has(`${a.domain}|${a.criterion}`) ? [Math.abs(a.value - base.get(`${a.domain}|${a.criterion}`)!)] : []));
        return { model: r.model, ok: r.ok, error: r.error, siteOmitted: r.siteOmitted ?? false, replyPreview: r.ok && !r.answers.length ? r.preview : undefined, answered: r.answers.length, expected: raws.length * criteria.length, ms: r.ms ?? null, costUsd: r.costUsd ?? null, promptTokens: r.promptTokens ?? null, completionTokens: r.completionTokens ?? null, meanAbsDiffVsFirst: diffs.length ? Number((diffs.reduce((s, x) => s + x, 0) / diffs.length).toFixed(3)) : null };
      });
      // نتیجهٔ هر دامنه در هر مدل کنار هم، برای اینکه کاربر با چشم خودش قضاوت کند
      const perDomain = raws.map((r) => ({ domain: r.domain, scores: Object.fromEntries(results.map((x) => { const v = x.answers.filter((a) => a.domain === r.domain); return [x.model, v.length ? Number((v.reduce((s, a) => s + a.value, 0) / v.length).toFixed(2)) : null]; })) }));
      await audit(db, { actorId: c.var.user.id, action: "ai_compare", entity: "discovery", entityId: String(body.requestId), after: { models: body.models, candidates: raws.length } });
      return c.json({ requestId: body.requestId, candidates: raws.length, criteria: criteria.map((x) => x.id), summary, perDomain });
    })

    .post("/crm/test", requirePerm("settings.manage"), async (c) => c.json(await (await getCrmAdapter(deps)).ping()))

    .get("/mail/status", requirePerm("settings.view"), (c) => c.json(mailStatus()))

    /** ایمیل آزمایشی به آدرسی که مدیر می‌دهد. */
    .post("/mail/test", requirePerm("settings.manage"), async (c) => {
      const { to } = await parseBody(c, MailTestBody);
      const started = Date.now();
      try {
        await sendMail({ to, subject: "ایمیل آزمایشی CRM تریبون", text: "این یک ایمیل آزمایشی از سامانه CRM تریبون است. اگر آن را می‌بینید، ارسال ایمیل درست کار می‌کند." });
        return c.json({ ok: true, message: `ایمیل به ${to} ارسال شد`, ms: Date.now() - started });
      } catch (e) {
        return c.json({ ok: false, message: e instanceof MailError ? e.message : "خطای نامشخص", ms: Date.now() - started });
      }
    });
}
