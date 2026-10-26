import { eq } from "drizzle-orm";
import type { CommissionRule, Payer } from "@triboon/shared";
import type { Db } from "../db/client";
import { commissionRuleSets, commissionRules } from "../db/schema";

/** قواعد پیش‌فرض از شیت هادی؛ همه از صفحهٔ تنظیمات قابل ویرایش‌اند. */
export const DEFAULT_RULES: Record<Payer, CommissionRule[]> = {
  triboon: [
    { priority: 1, label: "تحویل‌گیرنده کوشا", conditions: { recipientOrgs: ["kousha"] }, ratePct: "0", fixedAmount: null },
    { priority: 2, label: "نقد، شارژ پنل و سایر (خارج از لیست)", conditions: { kinds: ["cash_received", "other", "yektanet_panel"] }, ratePct: "0", fixedAmount: null },
    { priority: 3, label: "دارایی از لیست", conditions: { kinds: ["list_media"], isAsset: true }, ratePct: "3.5", fixedAmount: null },
    { priority: 4, label: "از لیست (غیردارایی)", conditions: { kinds: ["list_media"] }, ratePct: "2", fixedAmount: null },
  ],
  // نرخ کوشا (۲٪ تا ۶٪) قاعدهٔ قابل استنتاج ندارد؛ تا تعریف قاعده، با override دستی ثبت می‌شود.
  kousha: [{ priority: 1, label: "بدون قاعده (override دستی)", conditions: {}, ratePct: "0", fixedAmount: null }],
};

export async function ensureDefaultRules(db: Db): Promise<number> {
  let created = 0;
  for (const payer of ["triboon", "kousha"] as Payer[]) {
    const [has] = await db.select({ id: commissionRuleSets.id }).from(commissionRuleSets).where(eq(commissionRuleSets.payer, payer)).limit(1);
    if (has) continue;
    const [set] = await db.insert(commissionRuleSets).values({ payer, effectiveFrom: "2020-01-01", note: "قواعد اولیه از شیت هادی" }).returning({ id: commissionRuleSets.id });
    await db.insert(commissionRules).values(DEFAULT_RULES[payer].map((r) => ({
      ruleSetId: set.id, priority: r.priority, label: r.label, conditions: r.conditions, ratePct: r.ratePct, fixedAmount: r.fixedAmount,
    })));
    created++;
  }
  return created;
}
