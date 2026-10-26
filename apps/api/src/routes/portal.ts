import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { createHitLimiter } from "../lib/hit-limiter";
import { accountComments, accountEntries, accountFacilities, accountShareLinks } from "../db/schema";
import { fail, parseBody, type AppDeps } from "../context";
import { audit } from "../lib/audit";
import { isUuid } from "../lib/validate";
import { accountView } from "../accounts/service";
import { hashToken } from "./accounts";

/**
 * پورتال عمومی طرف‌حساب بدون ورود: فقط با لینک اشتراک (توکن ۱۹۲ بیتی که هش آن ذخیره می‌شود).
 * فقط داده‌های قابل‌نمایش همان طرف‌حساب برمی‌گردد؛ یادداشت داخلی، پیوست‌ها، لینک شاهد و نام کارکنان هرگز.
 * هر پاسخ نامعتبر/منقضی/ابطال‌شده یکسان ۴۰۴ است تا وجود لینک لو نرود.
 */
export function portalRoutes(deps: AppDeps) {
  const { db } = deps;
  const perIp = createHitLimiter(90, 60_000);
  const writes = createHitLimiter(20, 60 * 60_000);
  const ip = (c: { req: { header: (n: string) => string | undefined } }) => c.req.header("x-forwarded-for")?.split(",")[0].trim() || "local";

  const resolve = async (token: string) => {
    const [l] = await db.select().from(accountShareLinks).where(eq(accountShareLinks.tokenHash, hashToken(token)));
    if (!l || l.revokedAt || (l.expiresAt && l.expiresAt.getTime() < Date.now())) fail(404, "این لینک نامعتبر یا منقضی شده است");
    return l;
  };

  const app = new Hono();
  app.use(async (c, next) => {
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    if (!perIp.hit(ip(c))) return c.json({ error: "درخواست‌های زیاد؛ کمی بعد دوباره امتحان کنید" }, 429);
    await next();
  });

  app.get("/:token", async (c) => {
    const l = await resolve(c.req.param("token"));
    const v = await accountView(db, l.supplierId, { portal: true });
    if (!v) fail(404, "این لینک نامعتبر یا منقضی شده است");
    await db.update(accountShareLinks).set({ views: sql`${accountShareLinks.views} + 1`, lastViewedAt: new Date() }).where(eq(accountShareLinks.id, l.id));
    return c.json({
      supplier: { name: v.supplier.name },
      expiresAt: l.expiresAt?.toISOString() ?? null,
      summary: v.summary,
      facilities: v.facilities.map((f) => ({ ...f, evidenceUrl: null, ownerName: null, internalNote: null, attachments: [], dealId: null })),
      entries: v.entries.map((e) => ({ ...e, createdByName: null, dealId: null })),
      comments: v.comments.filter((m) => m.author === "counterparty" || m.public),
    });
  });

  /** تأیید یا اعتراض روی یک ردیف ریز حساب. */
  app.post("/:token/entries/:id/ack", async (c) => {
    const l = await resolve(c.req.param("token"));
    if (!writes.hit(`${l.id}`)) return c.json({ error: "تعداد ثبت‌ها زیاد است؛ بعداً دوباره امتحان کنید" }, 429);
    const id = c.req.param("id");
    if (!isUuid(id)) fail(404, "ردیف پیدا نشد");
    const body = await parseBody(c, z.object({ state: z.enum(["confirmed", "disputed"]), note: z.string().trim().max(500).optional(), name: z.string().trim().max(60).optional() }));
    if (body.state === "disputed" && (body.note?.length ?? 0) < 3) fail(400, "دلیل اعتراض را بنویسید", { note: "الزامی است" });
    const [e] = await db.select().from(accountEntries).where(and(eq(accountEntries.id, id), eq(accountEntries.supplierId, l.supplierId), eq(accountEntries.visible, true)));
    if (!e || e.voidedAt) fail(404, "ردیف پیدا نشد");
    await db.transaction(async (tx) => {
      await tx.update(accountEntries).set({ ack: body.state, ackNote: body.note ?? null, ackAt: new Date() }).where(eq(accountEntries.id, id));
      if (body.state === "disputed") await tx.insert(accountComments).values({ supplierId: l.supplierId, entryId: id, author: "counterparty", authorName: body.name || "طرف‌حساب", body: `اعتراض: ${body.note}` });
      await audit(tx, { actorId: null, action: body.state === "confirmed" ? "ack_confirm" : "ack_dispute", entity: "account_entry", entityId: id, after: { linkId: l.id, note: body.note } });
    });
    return c.json({ ok: true });
  });

  /** پیام آزاد از طرف‌حساب (مثلاً اعلام مغایرت کلی). */
  app.post("/:token/comments", async (c) => {
    const l = await resolve(c.req.param("token"));
    if (!writes.hit(`${l.id}`)) return c.json({ error: "تعداد ثبت‌ها زیاد است؛ بعداً دوباره امتحان کنید" }, 429);
    const body = await parseBody(c, z.object({ body: z.string().trim().min(2, "متن را بنویسید").max(1000), name: z.string().trim().max(60).optional(), entryId: z.string().refine(isUuid).nullable().optional(), facilityId: z.string().refine(isUuid).nullable().optional() }));
    if (body.facilityId) {
      const [f] = await db.select({ id: accountFacilities.id }).from(accountFacilities).where(and(eq(accountFacilities.id, body.facilityId), eq(accountFacilities.supplierId, l.supplierId)));
      if (!f) fail(404, "تعهد پیدا نشد");
    }
    if (body.entryId) {
      const [e] = await db.select({ id: accountEntries.id }).from(accountEntries).where(and(eq(accountEntries.id, body.entryId), eq(accountEntries.supplierId, l.supplierId), eq(accountEntries.visible, true)));
      if (!e) fail(404, "ردیف پیدا نشد");
    }
    const [row] = await db.insert(accountComments).values({ supplierId: l.supplierId, entryId: body.entryId ?? null, facilityId: body.facilityId ?? null, author: "counterparty", authorName: body.name || "طرف‌حساب", body: body.body }).returning({ id: accountComments.id });
    await audit(db, { actorId: null, action: "portal_comment", entity: "account", entityId: l.supplierId, after: { linkId: l.id } });
    return c.json({ id: row.id }, 201);
  });
  return app;
}
