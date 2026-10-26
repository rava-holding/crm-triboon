import { Hono } from "hono";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { squashKey } from "@triboon/shared";
import { barterRequests, discoveryCandidates, discoveryJobs, leads, suppliers } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { recordLeadEvents } from "../lib/lead-events";
import { startDiscovery } from "../discovery/runner";

const STALE_MS = 10 * 60_000;

export function discoveryRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("pipeline.work"))

    .post("/start", async (c) => {
      const { requestId } = await parseBody(c, z.object({ requestId: z.number().int().positive() }));
      const [running] = await db.select().from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "running"))).orderBy(desc(discoveryJobs.id)).limit(1);
      if (running && Date.now() - running.startedAt.getTime() < STALE_MS) fail(409, "کشف این نیاز هم‌اکنون در حال اجراست");
      try {
        const jobId = await startDiscovery(deps, requestId, c.var.user.id);
        return c.json({ jobId }, 202);
      } catch { fail(404, "نیاز پیدا نشد"); }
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
        job: job ? { id: job.id, status: job.status, query: job.query, log: job.log, aiScored: job.aiScored, startedAt: job.startedAt.toISOString(), finishedAt: job.finishedAt?.toISOString() ?? null } : null,
        candidates: candidates.map((x) => ({ id: x.id, name: x.name, domain: x.domain, city: x.city, source: x.source, evidence: x.evidence, score: x.score, aiReason: x.aiReason, existing: !!x.existingSupplierId })),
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
