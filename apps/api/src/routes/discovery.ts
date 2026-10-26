import { Hono } from "hono";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { squashKey } from "@triboon/shared";
import { barterRequests, discoveryCandidates, discoveryJobs, leads, products, suppliers } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { recordLeadEvents } from "../lib/lead-events";
import { startDiscovery } from "../discovery/runner";
import { isMarketplace } from "../discovery/sources";
import { readSetting } from "./settings";
import { normalizeDomain } from "@triboon/shared";

const STALE_MS = 10 * 60_000;

export function discoveryRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("pipeline.work"))

    .post("/start", async (c) => {
      const { requestId } = await parseBody(c, z.object({ requestId: z.number().int().positive() }));
      const [running] = await db.select().from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "running"))).orderBy(desc(discoveryJobs.id)).limit(1);
      if (running && Date.now() - running.startedAt.getTime() < STALE_MS) fail(409, "کشف این نیاز هم‌اکنون در حال اجراست");
      if ((await readSetting(db, "discovery.mode")) === "agent") {
        // کشف با ایجنت کاربر: فقط یک وظیفه ساخته می‌شود؛ ایجنت از طریق MCP آن را انجام می‌دهد
        const [req] = await db.select({ title: barterRequests.title }).from(barterRequests).where(eq(barterRequests.id, requestId));
        if (!req) fail(404, "نیاز پیدا نشد");
        const [waiting] = await db.select({ id: discoveryJobs.id }).from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "waiting_agent"))).limit(1);
        if (waiting) return c.json({ jobId: waiting.id, mode: "agent" }, 200);
        const [job] = await db.insert(discoveryJobs).values({ requestId, query: req.title, kind: "agent", status: "waiting_agent", startedBy: c.var.user.id, log: ["وظیفه برای ایجنت ایجاد شد؛ منتظر انجام از طریق MCP"] }).returning({ id: discoveryJobs.id });
        return c.json({ jobId: job.id, mode: "agent" }, 202);
      }
      try {
        const jobId = await startDiscovery(deps, requestId, c.var.user.id);
        return c.json({ jobId }, 202);
      } catch { fail(404, "نیاز پیدا نشد"); }
    })

    /** وظایف کشفِ منتظر ایجنت (برای ابزار MCP). */
    .get("/tasks", async (c) => {
      const rows = await db.select({ j: discoveryJobs, r: barterRequests, product: products.name }).from(discoveryJobs)
        .innerJoin(barterRequests, eq(barterRequests.id, discoveryJobs.requestId)).leftJoin(products, eq(products.id, barterRequests.productId))
        .where(eq(discoveryJobs.status, "waiting_agent")).orderBy(discoveryJobs.id).limit(50);
      return c.json(rows.map(({ j, r, product }) => ({ taskId: j.id, requestId: r.id, code: r.code, title: r.title, product, quantity: r.quantity, estimatedValue: r.estimatedValue, createdAt: j.startedAt.toISOString() })));
    })

    /** ایجنت کاندیدهای پیداشده و شرح روش کار را می‌فرستد؛ مثل کشف خودکار به صف تأیید کارشناس می‌رود. */
    .post("/:requestId/submit", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({
        candidates: z.array(z.object({
          name: z.string().trim().min(1).max(200), domain: z.string().trim().min(3).max(300), reason: z.string().trim().max(400).optional(),
          evidenceUrls: z.array(z.string().url()).max(5).optional(), relevance: z.number().int().min(0).max(100).optional(),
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
        if (isMarketplace(d)) { marketplaces++; continue; }
        if (!seen.has(d)) seen.set(d, cand);
      }
      const domains = [...seen.keys()];
      const existing = domains.length ? await db.select({ id: suppliers.id, domain: suppliers.domain, dnc: suppliers.doNotContact }).from(suppliers).where(inArray(suppliers.domain, domains)) : [];
      const exBy = new Map(existing.map((s) => [s.domain!, s]));
      const alreadyLead = new Set(existing.length ? (await db.select({ sid: leads.supplierId }).from(leads).where(and(eq(leads.requestId, requestId), inArray(leads.supplierId, existing.map((e) => e.id))))).map((l) => l.sid) : []);
      const fresh = [...seen.entries()].filter(([d]) => { const e = exBy.get(d); return !e || (!e.dnc && !alreadyLead.has(e.id)); });
      const log = [`ایجنت «${client}»: ${body.candidates.length} کاندید ارسال شد، ${fresh.length} مورد تازه`, ...(marketplaces ? [`${marketplaces} بازارچه کنار گذاشته شد`] : []), ...(invalid ? [`${invalid} دامنهٔ نامعتبر رد شد`] : [])];
      const jobId = await db.transaction(async (tx) => {
        const [waiting] = await tx.select({ id: discoveryJobs.id }).from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "waiting_agent"))).orderBy(desc(discoveryJobs.id)).limit(1);
        let id = waiting?.id;
        if (id) await tx.update(discoveryJobs).set({ status: "done", finishedAt: new Date(), log }).where(eq(discoveryJobs.id, id));
        else id = (await tx.insert(discoveryJobs).values({ requestId, query: body.method.queries[0], kind: "agent", status: "done", finishedAt: new Date(), startedBy: c.var.user.id, log }).returning({ id: discoveryJobs.id }))[0].id;
        if (fresh.length) {
          await tx.insert(discoveryCandidates).values(fresh.map(([domain, cand]) => ({
            jobId: id!, requestId, name: cand.name, domain, source: `agent:${client}`, evidence: cand.evidenceUrls?.[0] ?? null, score: cand.relevance ?? 60, aiReason: cand.reason ?? null,
            existingSupplierId: exBy.get(domain)?.id ?? null,
            agentLog: { client, queries: body.method.queries, sourcesVisited: body.method.sourcesVisited, steps: body.method.steps, evidenceUrls: cand.evidenceUrls ?? [], reason: cand.reason ?? null },
          }))).onConflictDoNothing();
        }
        await audit(tx, { actorId: c.var.user.id, action: "agent_submit", entity: "discovery", entityId: String(requestId), after: { client, submitted: body.candidates.length, accepted: fresh.length, queries: body.method.queries } });
        return id!;
      });
      return c.json({ jobId, accepted: fresh.length, skipped: body.candidates.length - fresh.length, note: "کاندیدها در صف تأیید کارشناس قرار گرفتند" }, 201);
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
      const candidates = await db.select().from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.status, "pending")))
        .orderBy(desc(discoveryCandidates.score), discoveryCandidates.id);
      return c.json({
        mode: String(await readSetting(db, "discovery.mode")),
        job: job ? { id: job.id, kind: job.kind, status: job.status, query: job.query, log: job.log, aiScored: job.aiScored, startedAt: job.startedAt.toISOString(), finishedAt: job.finishedAt?.toISOString() ?? null } : null,
        candidates: candidates.map((x) => ({ id: x.id, name: x.name, domain: x.domain, city: x.city, source: x.source, evidence: x.evidence, score: x.score, aiReason: x.aiReason, agentLog: x.agentLog, existing: !!x.existingSupplierId })),
      });
    })

    /** تأیید دسته‌ای = ساخت تأمین‌کننده (اگر نبود) + سرنخ در مرحلهٔ «جدید» برای کاربر جاری. رد = حذف از صف. */
    .post("/decide", async (c) => {
      const body = await parseBody(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(100), action: z.enum(["approve", "reject"]) }));
      const rows = await db.select().from(discoveryCandidates).where(and(inArray(discoveryCandidates.id, body.ids), eq(discoveryCandidates.status, "pending")));
      let leadsCreated = 0;
      await db.transaction(async (tx) => {
        for (const r of rows) {
          if (body.action === "reject") {
            await tx.update(discoveryCandidates).set({ status: "rejected", decidedBy: c.var.user.id }).where(eq(discoveryCandidates.id, r.id));
            continue;
          }
          let supplierId = r.existingSupplierId;
          if (!supplierId) {
            const [ex] = await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.domain, r.domain));
            supplierId = ex?.id ?? (await tx.insert(suppliers).values({ name: r.domain, nameKey: squashKey(r.domain), domain: r.domain, city: r.city, source: "ai", notes: `کشف‌شده از ${r.source}: ${r.name}` }).returning({ id: suppliers.id }))[0].id;
          }
          const [rq] = await tx.select({ assigneeId: barterRequests.assigneeId }).from(barterRequests).where(eq(barterRequests.id, r.requestId));
          const ownerId = rq?.assigneeId ?? c.var.user.id;
          const added = await tx.insert(leads).values({ requestId: r.requestId, supplierId, ownerId, stage: "new" }).onConflictDoNothing().returning({ id: leads.id });
          await recordLeadEvents(tx, added.map((l) => ({ leadId: l.id, requestId: r.requestId, type: "created" as const, toStage: "new", toOwner: ownerId, actorId: c.var.user.id })));
          leadsCreated += added.length;
          await tx.update(discoveryCandidates).set({ status: "approved", decidedBy: c.var.user.id, existingSupplierId: supplierId }).where(eq(discoveryCandidates.id, r.id));
        }
        await audit(tx, { actorId: c.var.user.id, action: `discovery_${body.action}`, entity: "discovery", after: { ids: rows.map((r) => r.id) } });
      });
      return c.json({ decided: rows.length, leadsCreated });
    });
}
