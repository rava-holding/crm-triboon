import { Hono } from "hono";
import { and, asc, eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";
import { z } from "zod";
import {
  INFORMATIONAL, LINE_TYPES, LINE_TYPE_LABELS, milliToDecimal, periodLabel, toMilli, type LineType, type Payer,
} from "@triboon/shared";
import { commissionEntries, paySchemes, settlementLines, settlements, users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { generateSettlement, reconcileAdjustments, refreshTotals } from "../commissions/service";

const PERIOD = /^\d{4}-\d{2}$/;
const STATUS_LABEL = { draft: "پیش‌نویس", manager_approved: "تأیید مدیر", finance_approved: "تأیید مالی", paid: "پرداخت‌شده" } as const;

export function settlementRoutes(deps: AppDeps) {
  const { db } = deps;

  async function load(period: string, payeeId?: string) {
    const rows = await db.select({ s: settlements, payee: users.name }).from(settlements).innerJoin(users, eq(users.id, settlements.payeeId))
      .where(and(eq(settlements.period, period), payeeId ? eq(settlements.payeeId, payeeId) : undefined)).orderBy(asc(users.name));
    const lines = rows.length ? await db.select().from(settlementLines).where(inArray(settlementLines.settlementId, rows.map((r) => r.s.id))).orderBy(asc(settlementLines.id)) : [];
    return rows.map(({ s, payee }) => ({
      id: s.id, period: s.period, payeeId: s.payeeId, payee, status: s.status, warnings: s.warnings,
      total: milliToDecimal(s.totalMilli), roundedTotal: s.roundedTotal,
      managerApprovedAt: s.managerApprovedAt?.toISOString() ?? null, financeApprovedAt: s.financeApprovedAt?.toISOString() ?? null, paidAt: s.paidAt?.toISOString() ?? null,
      lines: lines.filter((l) => l.settlementId === s.id).map((l) => ({
        id: l.id, type: l.type, payer: l.payer, amount: milliToDecimal(l.amountMilli), label: l.label, manual: l.manual,
        informational: INFORMATIONAL.includes(l.type), sourceSettlementId: l.sourceSettlementId,
      })),
    }));
  }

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
      await audit(db, { actorId: c.var.user.id, action: "remove_line", entity: "settlement", entityId: String(id), before: { label: line.label, amount: milliToDecimal(line.amountMilli) } });
      return c.json({ ok: true });
    })

    .post("/:id/manager-approve", requirePerm("commissions.approve.manager"), (c) => transition(c, "draft", "manager_approved"))
    .post("/:id/finance-approve", requirePerm("commissions.approve.finance"), (c) => transition(c, "manager_approved", "finance_approved"))
    .post("/:id/pay", requirePerm("commissions.approve.finance"), (c) => transition(c, "finance_approved", "paid"))
    /** بازگشت به پیش‌نویس (قبل از پرداخت) برای اصلاح؛ فقط مدیر. */
    .post("/:id/reopen", requirePerm("commissions.approve.manager"), (c) => transition(c, ["manager_approved", "finance_approved"], "draft"))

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

  async function transition(c: import("hono").Context<AppEnv>, from: string | string[], to: "draft" | "manager_approved" | "finance_approved" | "paid") {
    const id = intParam(c.req.param("id"));
    if (!id) fail(404, "تسویه پیدا نشد");
    const s = await ownedDraft(id);
    if (!([] as string[]).concat(from).includes(s.status)) fail(409, `از وضعیت «${STATUS_LABEL[s.status]}» این اقدام ممکن نیست`);
    const now = new Date(), me = c.var.user.id;
    const patch =
      to === "manager_approved" ? { managerApprovedBy: me, managerApprovedAt: now }
      : to === "finance_approved" ? { financeApprovedBy: me, financeApprovedAt: now }
      : to === "paid" ? { paidBy: me, paidAt: now }
      : { managerApprovedBy: null, managerApprovedAt: null, financeApprovedBy: null, financeApprovedAt: null };
    await db.update(settlements).set({ status: to, updatedAt: now, ...patch }).where(eq(settlements.id, id));
    await audit(db, { actorId: me, action: `status_${to}`, entity: "settlement", entityId: String(id), before: { status: s.status } });
    return c.json({ status: to });
  }
}

