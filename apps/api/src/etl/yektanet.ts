import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import * as XLSX from "xlsx";
import { jalaliToIso, normalizeDomain, parseJalali, squashKey } from "@triboon/shared";
import type { Db } from "../db/client";
import { creditLedger, suppliers } from "../db/schema";

/** یک ردیف «گزارش شارژهای تهاتری پنل» (خروجی .xls یکتانت)؛ مبلغ‌ها در فایل ریال‌اند. */
export interface PanelCharge {
  key: string; // yektanet:<آیدی درخواست شارژ>
  domain: string | null;
  customer: string;
  dateIso: string;
  toman: number;
  note: string | null;
}
export interface PanelChargePlan { charges: PanelCharge[]; rejected: { id: string; reason: "bad_date" | "bad_amount" | "not_paid" }[] }

const col = (row: Record<string, string>, name: string) => (row[name] ?? "").toString().trim();

export function planPanelCharges(rows: Record<string, string>[]): PanelChargePlan {
  const plan: PanelChargePlan = { charges: [], rejected: [] };
  for (const r of rows) {
    const id = col(r, "آیدی درخواست شارژ");
    if (!id) continue;
    // فقط شارژهای پرداخت‌شده و تأییدشده اعتبار واقعی‌اند
    if (col(r, "وضعیت پرداخت") !== "paid" || col(r, "وضعیت تراکنش") !== "تایید شده") { plan.rejected.push({ id, reason: "not_paid" }); continue; }
    const j = parseJalali(col(r, "زمان شمسی ساخت"), "ymd");
    if (!j) { plan.rejected.push({ id, reason: "bad_date" }); continue; }
    const rial = Number(col(r, "مبلغ تراکنش").replace(/\D/g, ""));
    if (!rial) { plan.rejected.push({ id, reason: "bad_amount" }); continue; }
    const customer = col(r, "نام مشتری");
    plan.charges.push({
      key: `yektanet:${id}`, customer, domain: normalizeDomain(customer), dateIso: jalaliToIso(j),
      toman: Math.round(rial / 10), note: col(r, "توضیحات").split(/\r?\n/)[0].slice(0, 300) || null,
    });
  }
  return plan;
}

export async function readPanelChargeFile(path: string): Promise<Record<string, string>[]> {
  const wb = XLSX.read(await readFile(path), { type: "buffer" });
  return XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets[wb.SheetNames[0]], { raw: false, defval: "" });
}

export async function applyPanelCharges(db: Db, plan: PanelChargePlan) {
  return db.transaction(async (tx) => {
    const report = { inserted: 0, skippedExisting: 0, suppliersCreated: [] as string[], totalToman: 0 };
    for (const c of plan.charges) {
      let [sup] = c.domain
        ? await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.domain, c.domain))
        : await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.nameKey, squashKey(c.customer)));
      if (!sup) {
        [sup] = await tx.insert(suppliers).values({ name: c.customer, nameKey: squashKey(c.customer), domain: c.domain, source: "import" }).returning({ id: suppliers.id });
        report.suppliersCreated.push(c.customer);
      }
      const res = await tx.insert(creditLedger).values({
        supplierId: sup.id, kind: "yektanet_panel", entryType: "grant", amount: c.toman, occurredOn: c.dateIso,
        note: c.note ?? "شارژ پنل یکتانت (import)", importKey: c.key,
      }).onConflictDoNothing().returning({ id: creditLedger.id });
      if (res.length) { report.inserted++; report.totalToman += c.toman; } else report.skippedExisting++;
    }
    return report;
  });
}
