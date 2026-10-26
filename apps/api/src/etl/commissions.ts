import { and, eq, isNull, isNotNull, or } from "drizzle-orm";
import { decimalToMilli } from "@triboon/shared";
import type { Db } from "../db/client";
import { commissionEntries, deals } from "../db/schema";
import { ensureDefaultRules } from "../commissions/defaults";
import { syncDealEntries } from "../commissions/service";

/** کمیسیون ثبت‌شده در اکسل را برای توافق‌های واردشده نگه می‌دارد: هرجا قاعده با اکسل نخواند، override با همان مبلغ. */
export async function applyLegacyCommissions(db: Db) {
  const rulesCreated = await ensureDefaultRules(db);
  const rows = await db.select().from(deals).where(and(eq(deals.source, "import"), or(isNotNull(deals.legacyCommissionTriboon), isNotNull(deals.legacyCommissionKousha))));
  const report = { rulesCreated, deals: rows.length, matchedByRules: 0, overrides: 0, entries: 0 };
  for (const d of rows) {
    await db.transaction(async (tx) => {
      await syncDealEntries(tx, d.id);
      for (const [payer, legacy] of [["triboon", d.legacyCommissionTriboon], ["kousha", d.legacyCommissionKousha]] as const) {
        const [e] = await tx.select().from(commissionEntries).where(and(eq(commissionEntries.dealId, d.id), eq(commissionEntries.payer, payer)));
        if (!e) continue;
        report.entries++;
        const want = decimalToMilli(legacy);
        if (want === e.suggestedMilli) { if (payer === "triboon") report.matchedByRules++; continue; }
        if (e.overrideMilli !== null) continue; // override دستی قبلی را بازنویسی نمی‌کنیم
        await tx.update(commissionEntries).set({ overrideMilli: want, overrideReason: "کمیسیون ثبت‌شده در اکسل (import)" }).where(eq(commissionEntries.id, e.id));
        report.overrides++;
      }
    });
  }
  return report;
}

export async function legacyTotals(db: Db) {
  const rows = await db.select().from(commissionEntries).where(isNull(commissionEntries.overrideBy));
  const t = { triboon: 0n, kousha: 0n };
  for (const e of rows) t[e.payer] += e.overrideMilli ?? e.suggestedMilli;
  return { triboon: Number(t.triboon) / 1000, kousha: Number(t.kousha) / 1000 };
}
