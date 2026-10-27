import { Hono } from "hono";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";
import { z } from "zod";
import {
  INFORMATIONAL, LINE_TYPES, LINE_TYPE_LABELS, milliToDecimal, periodLabel, toMilli, type LineType, type Payer,
} from "@triboon/shared";
import { commissionEntries, paySchemes, settlementEvents, settlementLines, settlements, users } from "../db/schema";
import { readSetting } from "./settings";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { tehranIsoDate } from "@triboon/shared";
import { generateSettlement, reconcileAdjustments, refreshTotals } from "../commissions/service";

const PERIOD = /^\d{4}-\d{2}$/;
const PAY_METHODS = { bank: "انتقال بانکی", cash: "نقدی", other: "سایر" } as const;
const STATUS_LABEL = { draft: "پیش‌نویس", manager_approved: "تأیید مدیر", finance_approved: "تأیید مالی", paid: "پرداخت‌شده" } as const;

export function settlementRoutes(deps: AppDeps) {
  const { db } = deps;

  const NoteBody = z.object({ note: z.string().trim().max(500).optional(), expectedTotal: z.number().int().optional() });
  const ReasonBody = z.object({ reason: z.string().trim().min(3, "دلیل را بنویسید").max(500) });
  const PayBody = NoteBody.extend({
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ پرداخت نامعتبر است").optional(),
    method: z.enum(["bank", "cash", "other"]).default("bank"), reference: z.string().trim().max(100).optional(),
  });


  async function load(period: string, payeeId?: string) {
    const mgr = alias(users, "mgr"), fin = alias(users, "fin"), payer = alias(users, "payer");
    const rows = await db.select({ s: settlements, payee: users.name, mgr: mgr.name, fin: fin.name, payer: payer.name }).from(settlements).innerJoin(users, eq(users.id, settlements.payeeId))
      .leftJoin(mgr, eq(mgr.id, settlements.managerApprovedBy)).leftJoin(fin, eq(fin.id, settlements.financeApprovedBy)).leftJoin(payer, eq(payer.id, settlements.paidBy))
      .where(and(eq(settlements.period, period), payeeId ? eq(settlements.payeeId, payeeId) : undefined)).orderBy(asc(users.name));
    const ids = rows.map((r) => r.s.id);
    const lines = ids.length ? await db.select().from(settlementLines).where(inArray(settlementLines.settlementId, ids)).orderBy(asc(settlementLines.id)) : [];
    const events = ids.length ? await db.select({ e: settlementEvents, by: users.name }).from(settlementEvents).leftJoin(users, eq(users.id, settlementEvents.actorId)).where(inArray(settlementEvents.settlementId, ids)).orderBy(asc(settlementEvents.at), asc(settlementEvents.id)) : [];
    return rows.map(({ s, payee, mgr: m, fin: f, payer: pb }) => ({
      id: s.id, period: s.period, payeeId: s.payeeId, payee, status: s.status, warnings: s.warnings,
      total: milliToDecimal(s.totalMilli), roundedTotal: s.roundedTotal,
      managerApprovedAt: s.managerApprovedAt?.toISOString() ?? null, financeApprovedAt: s.financeApprovedAt?.toISOString() ?? null, paidAt: s.paidAt?.toISOString() ?? null,
      managerApprovedBy: m ?? null, financeApprovedBy: f ?? null, paidBy: pb ?? null,
      payment: s.status === "paid" ? { paidOn: s.paidOn, method: s.paymentMethod, reference: s.paymentRef } : null,
      events: events.filter((x) => x.e.settlementId === s.id).map(({ e, by }) => ({ id: e.id, type: e.type, from: e.fromStatus, to: e.toStatus, by, note: e.note, extra: e.extra, at: e.at.toISOString() })),
      lines: lines.filter((l) => l.settlementId === s.id).map((l) => ({
        id: l.id, type: l.type, payer: l.payer, amount: milliToDecimal(l.amountMilli), label: l.label, manual: l.manual,
        informational: INFORMATIONAL.includes(l.type), sourceSettlementId: l.sourceSettlementId,
      })),
    }));
  }

  const logEvent = (id: number, e: { type: string; actorId: string; from?: string; to?: string; note?: string | null; extra?: Record<string, unknown> | null }) =>
    db.insert(settlementEvents).values({ settlementId: id, type: e.type, actorId: e.actorId, fromStatus: e.from ?? null, toStatus: e.to ?? null, note: e.note ?? null, extra: e.extra ?? null });

  async function ownedDraft(id: number) {
    const [s] = await db.select().from(settlements).where(eq(settlements.id, id));
    if (!s) fail(404, "تسویه پیدا نشد");
    return s;
  }

  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("commissions.view"))

    /** تسویه‌های یک ماه؛ کارشناس فقط تسویهٔ خودش را می‌بیند. */
    .get("/", async (c) => {
      const period = c.req.query("period");
      if (!period || !PERIOD.test(period)) fail(400, "دوره باید مثل 1405-05 باشد");
      const me = c.var.user;
      return c.json(await load(period, me.role === "specialist" ? me.id : undefined));
    })

    /** ساخت/به‌روزرسانی پیش‌نویس تسویهٔ همهٔ کارشناسان ماه (تسویه‌های تأییدشده دست نمی‌خورند). */
    .post("/generate", requirePerm("commissions.manage"), async (c) => {
      const { period } = await parseBody(c, z.object({ period: z.string().regex(PERIOD, "دوره نامعتبر است") }));
      const fromEntries = await db.selectDistinct({ id: commissionEntries.payeeId }).from(commissionEntries).where(eq(commissionEntries.period, period));
      const fromSchemes = await db.selectDistinct({ id: paySchemes.userId }).from(paySchemes);
      const existing = await db.select({ id: settlements.payeeId }).from(settlements).where(eq(settlements.period, period));
      const payees = [...new Set([...fromEntries, ...fromSchemes, ...existing].map((r) => r.id))];
      let generated = 0, skipped = 0;
      for (const payeeId of payees) {
        await db.transaction(async (tx) => {
          await reconcileAdjustments(tx, payeeId);
          const r = await generateSettlement(tx, period, payeeId);
          if (r.skipped) skipped++; else generated++;
        });
      }
      await audit(db, { actorId: c.var.user.id, action: "generate", entity: "settlement", entityId: period, after: { generated, skipped } });
      return c.json({ generated, skipped });
    })

    /** خط دستی (پیش‌پرداخت، بازپرداخت، کسر بدهی…)؛ فقط در پیش‌نویس. مبلغ علامت‌دار به تومان. */
    .post("/:id/lines", requirePerm("commissions.manage"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "تسویه پیدا نشد");
      const body = await parseBody(c, z.object({
        type: z.enum(LINE_TYPES), payer: z.enum(["triboon", "kousha"]).nullable().optional(),
        amount: z.number().min(-1e13).max(1e13).refine((n) => n !== 0, "مبلغ صفر مجاز نیست"), label: z.string().trim().min(2, "شرح را وارد کنید").max(200),
      }));
      const s = await ownedDraft(id);
      if (s.status !== "draft") fail(409, "فقط تسویهٔ پیش‌نویس قابل ویرایش است");
      const [line] = await db.insert(settlementLines).values({
        settlementId: id, type: body.type as LineType, payer: (body.payer ?? null) as Payer | null, amountMilli: toMilli(body.amount), label: body.label, manual: true, createdBy: c.var.user.id,
      }).returning({ id: settlementLines.id });
      await refreshTotals(db, id);
      await logEvent(id, { type: "line_added", actorId: c.var.user.id, note: body.label, extra: { amount: body.amount, lineType: body.type } });
      await audit(db, { actorId: c.var.user.id, action: "add_line", entity: "settlement", entityId: String(id), after: body });
      return c.json({ id: line.id }, 201);
    })

    .delete("/:id/lines/:lineId", requirePerm("commissions.manage"), async (c) => {
      const id = intParam(c.req.param("id")), lineId = intParam(c.req.param("lineId"));
      if (!id || !lineId) fail(404, "ردیف پیدا نشد");
      const s = await ownedDraft(id);
      if (s.status !== "draft") fail(409, "فقط تسویهٔ پیش‌نویس قابل ویرایش است");
      const [line] = await db.select().from(settlementLines).where(and(eq(settlementLines.id, lineId), eq(settlementLines.settlementId, id)));
      if (!line) fail(404, "ردیف پیدا نشد");
      if (!line.manual) fail(400, "فقط خطوط دستی قابل حذف‌اند؛ خطوط خودکار با «ساخت دوباره» تازه می‌شوند");
      await db.delete(settlementLines).where(eq(settlementLines.id, lineId));
      await refreshTotals(db, id);
      await logEvent(id, { type: "line_removed", actorId: c.var.user.id, note: line.label, extra: { amount: milliToDecimal(line.amountMilli) } });
      await audit(db, { actorId: c.var.user.id, action: "remove_line", entity: "settlement", entityId: String(id), before: { label: line.label, amount: milliToDecimal(line.amountMilli) } });
      return c.json({ ok: true });
    })

    .post("/:id/manager-approve", requirePerm("commissions.approve.manager"), (c) => transition(c, "manager-approve"))
    .post("/:id/finance-approve", requirePerm("commissions.approve.finance"), (c) => transition(c, "finance-approve"))
    .post("/:id/pay", requirePerm("commissions.approve.finance"), (c) => transition(c, "pay"))
    /** بازگشت به پیش‌نویس (قبل از پرداخت) برای اصلاح؛ فقط مدیر و با دلیل. */
    .post("/:id/reopen", requirePerm("commissions.approve.manager"), (c) => transition(c, "reopen"))
    /** برگشت پرداخت‌شده به «تأیید مالی» (پرداخت اشتباه ثبت شده یا فیش برگشت خورده)؛ فقط مالی و با دلیل. */
    .post("/:id/reverse-payment", requirePerm("commissions.approve.finance"), (c) => transition(c, "reverse"))

    /** یادداشت روی تسویه (در همهٔ وضعیت‌ها، حتی پرداخت‌شده). */
    .post("/:id/notes", requirePerm("commissions.manage"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "تسویه پیدا نشد");
      const body = await parseBody(c, z.object({ body: z.string().trim().min(2, "متن را بنویسید").max(1000) }));
      await ownedDraft(id);
      await logEvent(id, { type: "note", actorId: c.var.user.id, note: body.body });
      return c.json({ ok: true }, 201);
    })

    /** خروجی Excel تسویهٔ یک ماه. */
    .get("/export", requirePerm("commissions.manage"), async (c) => {
      const period = c.req.query("period");
      if (!period || !PERIOD.test(period)) fail(400, "دوره باید مثل 1405-05 باشد");
      const list = await load(period);
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(`تسویه ${period}`, { views: [{ rightToLeft: true }] });
      ws.columns = [
        { header: "کارشناس", width: 18 }, { header: "نوع", width: 22 }, { header: "پرداخت‌کننده", width: 14 },
        { header: "شرح", width: 46 }, { header: "مبلغ (تومان)", width: 18 }, { header: "وضعیت", width: 14 },
      ];
      ws.getRow(1).font = { bold: true };
      for (const s of list) {
        for (const l of s.lines) {
          ws.addRow([s.payee, LINE_TYPE_LABELS[l.type], l.payer === "triboon" ? "تریبون" : l.payer === "kousha" ? "کوشا" : "", l.label, l.informational ? "" : Number(l.amount), STATUS_LABEL[s.status]]);
        }
        const total = ws.addRow([s.payee, "جمع نهایی", "", `${periodLabel(period)} — گرد شده`, s.roundedTotal, STATUS_LABEL[s.status]]);
        total.font = { bold: true };
        ws.addRow([]);
      }
      ws.getColumn(5).numFmt = "#,##0.###";
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      return new Response(buf, { headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="settlement-${period}.xlsx"`,
      } });
    });

  async function transition(c: import("hono").Context<AppEnv>, act: "manager-approve" | "finance-approve" | "pay" | "reopen" | "reverse") {
    const id = intParam(c.req.param("id"));
    if (!id) fail(404, "تسویه پیدا نشد");
    const s = await ownedDraft(id);
    const me = c.var.user.id;
    const rule = {
      "manager-approve": { from: ["draft"], to: "manager_approved" },
      "finance-approve": { from: ["manager_approved"], to: "finance_approved" },
      pay: { from: ["finance_approved"], to: "paid" },
      reopen: { from: ["manager_approved", "finance_approved"], to: "draft" },
      reverse: { from: ["paid"], to: "finance_approved" },
    }[act] as { from: string[]; to: "draft" | "manager_approved" | "finance_approved" | "paid" };
    const body = await parseBody(c, act === "reopen" || act === "reverse" ? ReasonBody : act === "pay" ? PayBody : NoteBody);
    if (!rule.from.includes(s.status)) fail(409, `از وضعیت «${STATUS_LABEL[s.status]}» این اقدام ممکن نیست`);
    // تسویه‌ای که مبلغش بعد از دیدن کاربر عوض شده، بی‌صدا تأیید نمی‌شود
    const exp = (body as { expectedTotal?: number }).expectedTotal;
    if (exp !== undefined && exp !== s.roundedTotal) fail(409, `مبلغ تسویه در این فاصله عوض شده (اکنون ${s.roundedTotal.toLocaleString("en-US")} تومان)؛ صفحه را تازه کنید و دوباره بررسی کنید`);
    if ((act === "manager-approve" || act === "finance-approve" || act === "pay") && s.payeeId === me) fail(403, "تأیید یا پرداخت تسویهٔ خودتان ممکن نیست؛ یک نفر دیگر باید انجامش دهد");
    if (act === "finance-approve" && s.managerApprovedBy === me && (await readSetting(db, "settlements.separateApprovers"))) fail(403, "تأیید مالی را باید کسی غیر از تأییدکنندهٔ مدیر انجام دهد");
    if (act === "pay" && s.roundedTotal <= 0 && !(body as { note?: string }).note) fail(400, "برای تسویهٔ صفر یا منفی توضیح بنویسید", { note: "الزامی است" });

    const now = new Date();
    const pay = act === "pay" ? (body as z.infer<typeof PayBody>) : null;
    const patch =
      act === "manager-approve" ? { managerApprovedBy: me, managerApprovedAt: now }
      : act === "finance-approve" ? { financeApprovedBy: me, financeApprovedAt: now }
      : pay ? { paidBy: me, paidAt: now, paidOn: pay.paidOn ?? tehranIsoDate(now), paymentMethod: PAY_METHODS[pay.method], paymentRef: pay.reference || null }
      : act === "reverse" ? { paidBy: null, paidAt: null, paidOn: null, paymentMethod: null, paymentRef: null }
      : { managerApprovedBy: null, managerApprovedAt: null, financeApprovedBy: null, financeApprovedAt: null };
    const note = act === "reopen" || act === "reverse" ? (body as z.infer<typeof ReasonBody>).reason : (body as { note?: string }).note;
    await db.transaction(async (tx) => {
      await tx.update(settlements).set({ status: rule.to, updatedAt: now, ...patch }).where(eq(settlements.id, id));
      await tx.insert(settlementEvents).values({
        settlementId: id, type: act === "manager-approve" ? "manager_approve" : act === "finance-approve" ? "finance_approve" : act === "reverse" ? "reverse_payment" : act, actorId: me,
        fromStatus: s.status, toStatus: rule.to, note: note ?? null,
        extra: { total: s.roundedTotal, ...(pay ? { paidOn: patch.paidOn, method: patch.paymentMethod, reference: patch.paymentRef } : {}) },
      });
      await audit(tx, { actorId: me, action: `status_${rule.to}`, entity: "settlement", entityId: String(id), before: { status: s.status }, after: { act, note, total: s.roundedTotal } });
    });
    return c.json({ status: rule.to });
  }
}
