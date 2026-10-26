import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import { normalizeDomain, squashKey, toEnDigits } from "@triboon/shared";
import { cellText } from "./cell";
import type { Db } from "../db/client";
import { suppliers, type PartnerInfo } from "../db/schema";

export interface PartnerRow {
  name: string;
  domain: string | null;
  advertiserId: string | null;
  info: PartnerInfo;
}


/** «﷼۱۱٬۰۲۶٬۴۰۰٬۰۰۳» (ریال) → تومان صحیح */
export function rialTextToToman(v: string | null): number | null {
  if (!v) return null;
  const digits = toEnDigits(v).replace(/\D/g, "");
  return digits ? Math.round(Number(digits) / 10) : null;
}

export async function readPartners(path: string): Promise<PartnerRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const sheet = wb.getWorksheet("خلاصه پارتنرها");
  if (!sheet) throw new Error("شیت «خلاصه پارتنرها» پیدا نشد");

  // شیت mapping: نام پارتنر ← دامنه و Advertiser ID. ستون‌های Website/Advertiser ID در شیت اصلی XLOOKUP همین‌اند؛
  // خودمان محاسبه می‌کنیم تا به مقدار cache‌شدهٔ اکسل وابسته نباشیم.
  const mappingByName = new Map<string, { domain: string | null; advertiserId: string | null }>();
  wb.getWorksheet("mapping")?.eachRow((r, i) => {
    if (i === 1) return;
    const partner = cellText(r.getCell(3).value);
    if (!partner) return;
    mappingByName.set(squashKey(partner), {
      domain: normalizeDomain(cellText(r.getCell(1).value)),
      advertiserId: cellText(r.getCell(2).value)?.replace(/\.0$/, "") ?? null,
    });
  });

  const out: PartnerRow[] = [];
  sheet.eachRow((r, i) => {
    if (i === 1) return;
    const name = cellText(r.getCell(2).value);
    if (!name) return;
    const mapped = mappingByName.get(squashKey(name));
    const domain = mapped?.domain ?? normalizeDomain(cellText(r.getCell(4).value));
    // شناسهٔ پنل یکتانت (ستون «شناسه یکتانت»)؛ اگر نبود، Advertiser ID سایت
    const advertiserId = cellText(r.getCell(15).value)?.replace(/\.0$/, "") ?? mapped?.advertiserId ?? null;
    out.push({
      name, domain, advertiserId,
      info: {
        category: cellText(r.getCell(3).value),
        totalToman: rialTextToToman(cellText(r.getCell(7).value)),
        netToman: rialTextToToman(cellText(r.getCell(8).value)),
        firstCooperation: cellText(r.getCell(9).value),
        lastCooperation: cellText(r.getCell(10).value),
        requesters: cellText(r.getCell(11).value),
      },
    });
  });
  return out;
}

export async function applyPartners(db: Db, partners: PartnerRow[]) {
  const report = { created: 0, matchedByDomain: 0, matchedByName: 0 };
  await db.transaction(async (tx) => {
    const existing = await tx.select({ id: suppliers.id, domain: suppliers.domain, nameKey: suppliers.nameKey, name: suppliers.name }).from(suppliers);
    const byDomain = new Map(existing.filter((s) => s.domain).map((s) => [s.domain!, s]));
    const byName = new Map(existing.map((s) => [s.nameKey, s]));
    for (const p of partners) {
      const nameKey = squashKey(p.name);
      const hit = (p.domain ? byDomain.get(p.domain) : undefined) ?? byName.get(nameKey);
      if (hit) {
        if (p.domain && byDomain.get(p.domain)) report.matchedByDomain++; else report.matchedByName++;
        await tx.update(suppliers).set({
          partnerInfo: p.info, yektanetAdvertiserId: p.advertiserId,
          // نام دامنه‌ای با نام فارسی پارتنر جایگزین می‌شود
          ...(hit.name === hit.domain ? { name: p.name, nameKey } : {}),
        }).where(eq(suppliers.id, hit.id));
      } else {
        const [row] = await tx.insert(suppliers).values({
          name: p.name, nameKey, domain: p.domain, source: "partners",
          yektanetAdvertiserId: p.advertiserId, partnerInfo: p.info,
        }).returning({ id: suppliers.id });
        const rec = { id: row.id, domain: p.domain, nameKey, name: p.name };
        if (p.domain) byDomain.set(p.domain, rec);
        byName.set(nameKey, rec);
        report.created++;
      }
    }
  });
  return report;
}
