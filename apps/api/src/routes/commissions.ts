import { Hono } from "hono";
import { and, asc, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  DEAL_LINE_KINDS, PAY_MODES, computeSettlement, evaluateDeal, milliToDecimal, periodRange, roundSettlement,
  tehranIsoDate, toMilli, type CommissionRule, type Payer, type PayScheme,
} from "@triboon/shared";
import {
  commissionEntries, commissionRuleSets, commissionRules, deals, paySchemes, settlements, suppliers, users,
} from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { isUuid, intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import {
  PAYERS, currentRounding, dealFacts, entryTotals, finalMilli, recomputePeriod, reconcileAdjustments, rulesAt, salesByPayee, schemeAt, syncDealEntries,
} from "../commissions/service";

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ نامعتبر است").refine((s) => !Number.isNaN(Date.parse(s)), "تاریخ نامعتبر است");
const Conditions = z.object({
  kinds: z.array(z.enum(DEAL_LINE_KINDS)).max(4).optional(),
  isAsset: z.boolean().optional(),
  recipientOrgs: z.array(z.string().max(40)).max(10).optional(),
  notRecipientOrgs: z.array(z.string().max(40)).max(10).optional(),
  resold: z.boolean().optional(),
  minAmount: z.number().int().min(0).optional(),
  maxAmount: z.number().int().min(0).optional(),
  specialistIds: z.array(z.string().refine(isUuid)).max(20).optional(),
}).strict();
const RuleBody = z.object({
  priority: z.number().int().min(0).max(1000),
  label: z.string().trim().min(1, "عنوان قاعده را وارد کنید").max(120),
  conditions: Conditions,
  ratePct: z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, "درصد نامعتبر است").nullable(),
  fixedAmount: z.number().int().min(0).max(1e12).nullable(),
}).refine((r) => (r.ratePct === null) !== (r.fixedAmount === null), { message: "یا درصد یا مبلغ ثابت (فقط یکی)", path: ["ratePct"] });
const RulesBody = z.object({ effectiveFrom: isoDay, note: z.string().trim().max(300).optional(), rules: z.array(RuleBody).max(50) });

const SchemeBody = z.object({
  mode: z.enum(PAY_MODES),
  salary: z.number().int().min(0).max(1e12),
  baseKinds: z.array(z.enum(DEAL_LINE_KINDS)).min(1, "حداقل یک نوع ردیف انتخاب کنید"),
  floor: z.number().int().min(0).max(1e13),
  belowFloor: z.enum(["none", "warn", "prorate"]),
  tierMethod: z.enum(["total", "marginal"]),
  draw: z.enum(["none", "non_recoverable", "recoverable"]),
  tiers: z.array(z.object({ from: z.number().int().min(0).max(1e13), ratePct: z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, "درصد نامعتبر است") })).max(12),
});

/** تغییر قواعد/طرح فقط از تاریخی ممکن است که بعد از آخرین ماه بسته‌شده باشد. */
async function assertAfterLocked(db: AppDeps["db"], effectiveFrom: string) {
  const locked = await db.select({ period: settlements.period }).from(settlements).where(ne(settlements.status, "draft"));
  const lastEnd = locked.map((l) => periodRange(l.period).endExclusive).sort().pop();
  if (lastEnd && effectiveFrom < lastEnd) fail(400, "تاریخ اجرا باید بعد از آخرین ماه بسته‌شده باشد", { effectiveFrom: `حداقل ${lastEnd}` });
}

const ruleDto = (r: CommissionRule) => ({ id: r.id ?? null, priority: r.priority, label: r.label, conditions: r.conditions, ratePct: r.ratePct, fixedAmount: r.fixedAmount });

export function commissionRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps))

    /* ---------- قواعد ---------- */
    .get("/rules", requirePerm("commissions.config"), async (c) => {
      const today = tehranIsoDate(new Date());
      const out: Record<string, unknown> = {};
      for (const payer of PAYERS) {
        const { setId, rules } = await rulesAt(db, payer, today);
        const versions = await db.select().from(commissionRuleSets).where(eq(commissionRuleSets.payer, payer)).orderBy(desc(commissionRuleSets.effectiveFrom), desc(commissionRuleSets.id));
        out[payer] = { setId, rules: rules.map(ruleDto), versions: versions.map((v) => ({ id: v.id, effectiveFrom: v.effectiveFrom, note: v.note, createdAt: v.createdAt.toISOString() })) };
      }
      return c.json(out);
    })

    .put("/rules/:payer", requirePerm("commissions.config"), async (c) => {
      const payer = c.req.param("payer") as Payer;
      if (!PAYERS.includes(payer)) fail(404, "پرداخت‌کننده نامعتبر است");
      const body = await parseBody(c, RulesBody);
      await assertAfterLocked(db, body.effectiveFrom);
      const setId = await db.transaction(async (tx) => {
        const [set] = await tx.insert(commissionRuleSets).values({ payer, effectiveFrom: body.effectiveFrom, note: body.note ?? null, createdBy: c.var.user.id }).returning({ id: commissionRuleSets.id });
        if (body.rules.length) {
          await tx.insert(commissionRules).values(body.rules.map((r) => ({ ruleSetId: set.id, priority: r.priority, label: r.label, conditions: r.conditions, ratePct: r.ratePct, fixedAmount: r.fixedAmount })));
        }
        await audit(tx, { actorId: c.var.user.id, action: "rules_version", entity: "commission_rules", entityId: String(set.id), after: { payer, ...body } });
        return set.id;
      });
      // توافق‌های از تاریخ اجرا به بعد با قواعد تازه محاسبه می‌شوند
      const affected = await db.select({ id: deals.id }).from(deals).where(gte(deals.dealDate, body.effectiveFrom));
      for (const d of affected) await db.transaction((tx) => syncDealEntries(tx, d.id));
      return c.json({ setId, recomputed: affected.length }, 201);
    })

    /** پیش‌نمایش: قواعد پیشنهادی روی توافق‌های یک ماه، در مقایسه با قواعد فعلی. */
    .post("/rules/preview", requirePerm("commissions.config"), async (c) => {
      const body = await parseBody(c, z.object({ payer: z.enum(["triboon", "kousha"]), period: z.string().regex(/^\d{4}-\d{2}$/), rules: z.array(RuleBody).max(50) }));
      const rows = await db.select({ id: deals.id, name: suppliers.name, date: deals.dealDate }).from(deals).innerJoin(suppliers, eq(suppliers.id, deals.supplierId)).where(eq(deals.period, body.period));
      let current = 0n, proposed = 0n;
      const items: { dealId: string; supplier: string; base: number; current: string; proposed: string }[] = [];
      for (const d of rows) {
        const facts = await dealFacts(db, d.id);
        if (!facts) continue;
        const cur = evaluateDeal((await rulesAt(db, body.payer, d.date)).rules, facts);
        const prop = evaluateDeal(body.rules as CommissionRule[], facts);
        current += cur.suggested; proposed += prop.suggested;
        if (cur.suggested !== prop.suggested) items.push({ dealId: d.id, supplier: d.name, base: cur.base, current: milliToDecimal(cur.suggested), proposed: milliToDecimal(prop.suggested) });
      }
      return c.json({ deals: rows.length, current: milliToDecimal(current), proposed: milliToDecimal(proposed), changed: items.slice(0, 50) });
    })

    /* ---------- طرح‌های پرداخت ---------- */
    .get("/schemes", requirePerm("commissions.config"), async (c) => {
      const today = tehranIsoDate(new Date());
      const people = await db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(inArray(users.role, ["admin", "manager", "specialist"])).orderBy(asc(users.name));
      const out = [];
      for (const u of people) {
        const versions = await db.select().from(paySchemes).where(eq(paySchemes.userId, u.id)).orderBy(desc(paySchemes.effectiveFrom), desc(paySchemes.id));
        out.push({ userId: u.id, name: u.name, role: u.role, scheme: await schemeAt(db, u.id, today), hasScheme: versions.length > 0, versions: versions.map((v) => ({ id: v.id, effectiveFrom: v.effectiveFrom, config: v.config })) });
      }
      return c.json(out);
    })

    .put("/schemes/:userId", requirePerm("commissions.config"), async (c) => {
      const userId = c.req.param("userId");
      if (!isUuid(userId)) fail(404, "کاربر پیدا نشد");
      const body = await parseBody(c, z.object({ effectiveFrom: isoDay, config: SchemeBody }));
      const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
      if (!u) fail(404, "کاربر پیدا نشد");
      await assertAfterLocked(db, body.effectiveFrom);
      const [row] = await db.insert(paySchemes).values({ userId, effectiveFrom: body.effectiveFrom, config: body.config as PayScheme, createdBy: c.var.user.id }).returning({ id: paySchemes.id });
      await audit(db, { actorId: c.var.user.id, action: "scheme_version", entity: "pay_scheme", entityId: String(row.id), after: { userId, ...body } });
      return c.json({ id: row.id }, 201);
    })

    /** شبیه‌ساز: طرح (ذخیره‌نشده) را روی اعداد دستی یا روی ماه واقعی یک کارشناس اجرا می‌کند. */
    .post("/simulate", requirePerm("commissions.config"), async (c) => {
      const body = await parseBody(c, z.object({
        scheme: SchemeBody,
        sales: z.number().int().min(0).max(1e13).optional(),
        triboon: z.number().min(0).max(1e13).optional(),
        kousha: z.number().min(0).max(1e13).optional(),
        carryIn: z.number().min(-1e13).max(1e13).optional(),
        /** اگر داده شود، اعداد از توافق‌های واقعی همین ماه و کارشناس می‌آیند */
        real: z.object({ period: z.string().regex(/^\d{4}-\d{2}$/), payeeId: z.string().refine(isUuid) }).optional(),
      }));
      let sales = body.sales ?? 0;
      let dealMilli: Partial<Record<Payer, bigint>> = { triboon: toMilli(body.triboon ?? 0), kousha: toMilli(body.kousha ?? 0) };
      if (body.real) {
        sales = (await salesByPayee(db, body.real.period, body.scheme.baseKinds, body.real.payeeId)).get(body.real.payeeId) ?? 0;
        dealMilli = (await entryTotals(db, body.real.period, body.real.payeeId)).get(body.real.payeeId) ?? {};
      }
      const calc = computeSettlement({ scheme: body.scheme as PayScheme, dealMilli, sales, carryIn: toMilli(body.carryIn ?? 0) });
      return c.json({
        inputs: { sales, triboon: milliToDecimal(dealMilli.triboon ?? 0n), kousha: milliToDecimal(dealMilli.kousha ?? 0n) },
        lines: calc.lines.map((l) => ({ type: l.type, payer: l.payer, amount: milliToDecimal(l.milli), label: l.label })),
        warnings: calc.warnings, total: milliToDecimal(calc.total), rounded: roundSettlement(calc.total, await currentRounding(db)),
      });
    })

    /** دوره‌هایی که کمیسیون یا تسویه دارند، تازه‌ترین اول (پیش‌فرض صفحهٔ گزارش). */
    .get("/periods", requirePerm("commissions.view"), async (c) => {
      const rows = await db.execute<{ period: string }>(sql`select period from commission_entries union select period from settlements order by period desc limit 24`);
      return c.json(rows.map((r) => r.period));
    })

    /* ---------- کمیسیون توافق‌ها ---------- */
    .get("/entries", requirePerm("commissions.view"), async (c) => {
      const me = c.var.user;
      const period = c.req.query("period");
      if (!period || !/^\d{4}-\d{2}$/.test(period)) fail(400, "دوره باید مثل 1405-05 باشد");
      const seeAll = me.role !== "specialist";
      const payeeId = seeAll ? c.req.query("payeeId") : me.id;
      if (payeeId && !isUuid(payeeId)) fail(400, "شناسهٔ کارشناس نامعتبر است");
      const rows = await db.select({ e: commissionEntries, supplier: suppliers.name, payee: users.name, dealDate: deals.dealDate, isAsset: deals.isAsset })
        .from(commissionEntries)
        .innerJoin(deals, eq(deals.id, commissionEntries.dealId)).innerJoin(suppliers, eq(suppliers.id, deals.supplierId)).innerJoin(users, eq(users.id, commissionEntries.payeeId))
        .where(and(eq(commissionEntries.period, period), payeeId ? eq(commissionEntries.payeeId, payeeId) : undefined))
        .orderBy(asc(deals.dealDate), asc(commissionEntries.payer));
      return c.json(rows.map(({ e, supplier, payee, dealDate, isAsset }) => ({
        id: e.id, dealId: e.dealId, supplier, payee, payeeId: e.payeeId, payer: e.payer, dealDate, isAsset, base: e.base,
        suggested: milliToDecimal(e.suggestedMilli), override: e.overrideMilli === null ? null : milliToDecimal(e.overrideMilli), overrideReason: e.overrideReason,
        final: milliToDecimal(finalMilli(e)), breakdown: e.breakdown,
      })));
    })

    .patch("/entries/:id", requirePerm("commissions.manage"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "ردیف پیدا نشد");
      const body = await parseBody(c, z.object({
        /** مبلغ دستی به تومان؛ null = برگشت به پیشنهاد قواعد */
        amount: z.number().min(0).max(1e13).nullable(),
        reason: z.string().trim().max(300).optional(),
      }));
      if (body.amount !== null && !body.reason) fail(400, "دلیل تغییر دستی الزامی است", { reason: "الزامی است" });
      const [e] = await db.select().from(commissionEntries).where(eq(commissionEntries.id, id));
      if (!e) fail(404, "ردیف پیدا نشد");
      await db.transaction(async (tx) => {
        await tx.update(commissionEntries).set({
          overrideMilli: body.amount === null ? null : toMilli(body.amount), overrideReason: body.amount === null ? null : body.reason!,
          overrideBy: body.amount === null ? null : c.var.user.id, updatedAt: new Date(),
        }).where(eq(commissionEntries.id, id));
        await reconcileAdjustments(tx, e.payeeId);
        await audit(tx, { actorId: c.var.user.id, action: "override", entity: "commission_entry", entityId: String(id), before: { override: e.overrideMilli === null ? null : milliToDecimal(e.overrideMilli) }, after: body });
      });
      return c.json({ ok: true });
    })

    .post("/recompute", requirePerm("commissions.manage"), async (c) => {
      const body = await parseBody(c, z.object({ period: z.string().regex(/^\d{4}-\d{2}$/) }));
      return c.json({ deals: await recomputePeriod(db, body.period) });
    });
}

