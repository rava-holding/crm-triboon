import ExcelJS from "exceljs";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { jalaliToIso, parseJalali, periodOfIso, squashKey } from "@triboon/shared";
import type { Db } from "../db/client";
import { callLogs, dealLines, deals, leads, organizations, suppliers, users, creditLedger } from "../db/schema";
import { cellText } from "./cell";

/**
 * نام شرکت در گزارش‌ها → دامنه در لاگ تماس.
 * «verified»: محصول گزارش با محصول ثبت‌شدهٔ همان سایت در لاگ تماس هم‌خوان است.
 * «name»: فقط شباهت نام (کرمی=karami)؛ در گزارش import برای بازبینی علامت می‌خورد.
 * «سفیر اسپرت» (کفش) و «تشک آنلاین» عمداً نیستند: سایت‌های نزدیک (safirstores = عطر، zest = تشک) قطعی نیست.
 */
export const DEAL_NAME_TO_DOMAIN: Record<string, { domain: string; confidence: "verified" | "name" }> = {
  "اصل تبریز": { domain: "asletabriz.com", confidence: "verified" },
  "میکالند": { domain: "mikaland.ir", confidence: "verified" },
  "نقش پلیمر": { domain: "naghshpolymer.com", confidence: "verified" },
  "قهوه ریو": { domain: "rio.coffee", confidence: "verified" },
  "صدا استور": { domain: "sedastore.com", confidence: "verified" },
  "بار و بندیل": { domain: "baarobandil.shop", confidence: "verified" },
  "کاویان هم افزا": { domain: "kavianhamafza.com", confidence: "verified" },
  "دیاکو سورن": { domain: "diakosoren.com", confidence: "verified" },
  "ابزار برج": { domain: "abzarborj.com", confidence: "verified" },
  "ایران کافی": { domain: "irancoffe.com", confidence: "verified" },
  "ربیع": { domain: "rabi.ir", confidence: "verified" },
  "چندسو": { domain: "chandsoo.com", confidence: "verified" },
  "ماشینت": { domain: "mashinet.co", confidence: "verified" },
  "خرید اکانت": { domain: "kharidaccount.ir", confidence: "verified" },
  "الفبای سفر": { domain: "alefbatour.com", confidence: "verified" },
  "تجهیز فود": { domain: "tajhizfood.com", confidence: "verified" },
  "کارن پرینت": { domain: "karenprint.com", confidence: "verified" },
  "آشپزون": { domain: "ashpazoon.com", confidence: "verified" },
  "دیجیتال رو": { domain: "digitalro.ir", confidence: "verified" },
  "استیل زرین": { domain: "steel-zarrin.com", confidence: "verified" },
  "گسترش صدا": { domain: "gostaresh-seda.com", confidence: "verified" },
  "آریانا ماساژ": { domain: "arianamassage.com", confidence: "verified" },
  "کافه ارز": { domain: "cafearz.com", confidence: "verified" },
  "کرمی پرینت": { domain: "karamiprint.ir", confidence: "name" },
  "تیم گرافیک": { domain: "teamgraphic.ir", confidence: "name" },
};

/** کارشناس هر شیت. «امیرمحسنی» هنوز مشخص نیست کیست؛ تا روشن شدن، یک کاربر تستی جدا (بدون رمز و غیرفعال) است. */
const SHEET_SPECIALIST: Record<string, { username: string; name: string }> = {
  "هادی": { username: "hadi", name: "هادی" },
  "ایلیا": { username: "ilya", name: "ایلیا" },
  "وضعیت": { username: "amirmohseni", name: "امیرمحسنی (تستی)" },
};

const RECIPIENT_ORG: Record<string, string> = { "تریبون": "triboon", "آویشه": "avisheh", "کوشا": "kousha" };

export type DealLineKind = "list_media" | "yektanet_panel" | "cash_received" | "other";

export interface RawDeal {
  key: string; // کلید یکتا برای import مجدد
  sheet: string;
  name: string;
  dateIso: string | null;
  amount: number;
  fromList: number;
  offList: number;
  goods: string | null;
  note: string | null;
  recipient: string | null;
  commissionTriboon: number | null;
  commissionKousha: number | null;
}

const num = (v: ExcelJS.CellValue): number => {
  const t = cellText(v);
  return t === null ? 0 : Number(t.replace(/,/g, "")) || 0;
};
const optNum = (v: ExcelJS.CellValue): number | null => (cellText(v) === null ? null : num(v));

/** گزارش «اردیبهشت تا خرداد»: شیت‌های هادی و ایلیا. */
export async function readOrdKhordadDeals(path: string): Promise<RawDeal[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const out: RawDeal[] = [];
  const hadi = wb.getWorksheet("هادی");
  hadi?.eachRow((r, i) => {
    const name = cellText(r.getCell(1).value), date = cellText(r.getCell(2).value);
    if (i === 1 || !name || !date) return; // ردیف جمع نام و تاریخ ندارد
    out.push({
      key: `ordkho:هادی:${i}`, sheet: "هادی", name, dateIso: toIso(date), amount: num(r.getCell(3).value),
      fromList: num(r.getCell(4).value), offList: num(r.getCell(5).value), goods: cellText(r.getCell(7).value),
      note: cellText(r.getCell(8).value), recipient: cellText(r.getCell(9).value),
      commissionTriboon: optNum(r.getCell(6).value), commissionKousha: optNum(r.getCell(10).value),
    });
  });
  wb.getWorksheet("ایلیا")?.eachRow((r, i) => {
    const date = cellText(r.getCell(1).value), name = cellText(r.getCell(2).value);
    if (i === 1 || !name || !date) return;
    out.push({
      key: `ordkho:ایلیا:${i}`, sheet: "ایلیا", name, dateIso: toIso(date), amount: num(r.getCell(3).value),
      fromList: num(r.getCell(4).value), offList: num(r.getCell(5).value), goods: cellText(r.getCell(9).value),
      note: cellText(r.getCell(10).value), recipient: null,
      commissionTriboon: optNum(r.getCell(6).value), commissionKousha: optNum(r.getCell(8).value),
    });
  });
  return out;
}

/** گزارش ماه ۰۵ (شیت «وضعیت»). */
export async function readMonthReportDeals(path: string, tag: string): Promise<RawDeal[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const ws = wb.worksheets[0];
  const out: RawDeal[] = [];
  ws.eachRow((r, i) => {
    const name = cellText(r.getCell(1).value), date = cellText(r.getCell(2).value);
    if (i < 3 || !name || !date) return;
    out.push({
      key: `${tag}:${ws.name}:${i}`, sheet: "وضعیت", name, dateIso: toIso(date), amount: num(r.getCell(3).value),
      fromList: num(r.getCell(4).value), offList: num(r.getCell(5).value), goods: cellText(r.getCell(7).value),
      note: cellText(r.getCell(8).value), recipient: null,
      commissionTriboon: optNum(r.getCell(6).value), commissionKousha: null,
    });
  });
  return out;
}

function toIso(jalali: string): string | null {
  const j = parseJalali(jalali, "ymd");
  return j ? jalaliToIso(j) : null;
}

/* ---------- برنامه (خالص) ---------- */
export interface PlannedDeal {
  raw: RawDeal;
  supplierKey: string; // دامنه یا name:<key>
  match: "verified" | "name" | "new";
  recipientOrg: string | null;
  specialist: { username: string; name: string };
  isAsset: boolean;
  usage: "unknown" | "used" | "unused";
  resoldTo: string | null;
  lines: { kind: DealLineKind; amount: number; providerOrg: string }[];
}
export interface DealPlan {
  deals: PlannedDeal[];
  rejected: { key: string; name: string; reason: "bad_date" | "bad_amount" }[];
  /** مجموع خطوط با مبلغ توافق نمی‌خواند */
  mismatched: { key: string; name: string; amount: number; linesTotal: number }[];
}

const ASSET_RATE = 0.035; // در شیت هادی، کمیسیون دارایی ۳.۵٪ است

function planLines(d: RawDeal): { kind: DealLineKind; amount: number; providerOrg: string }[] {
  const lines: { kind: DealLineKind; amount: number; providerOrg: string }[] = [];
  if (d.fromList > 0) lines.push({ kind: "list_media", amount: d.fromList, providerOrg: "triboon" });
  if (d.offList > 0) {
    const text = `${d.goods ?? ""} ${d.note ?? ""}`;
    if (/شارژ پنل یکتانت/.test(text)) lines.push({ kind: "yektanet_panel", amount: d.offList, providerOrg: "yektanet" });
    else if (/وجه نقد/.test(text)) lines.push({ kind: "cash_received", amount: d.offList, providerOrg: "triboon" });
    else lines.push({ kind: "other", amount: d.offList, providerOrg: "triboon" });
  }
  return lines;
}

export function planDealImport(rows: RawDeal[]): DealPlan {
  const plan: DealPlan = { deals: [], rejected: [], mismatched: [] };
  for (const d of rows) {
    if (!d.dateIso) { plan.rejected.push({ key: d.key, name: d.name, reason: "bad_date" }); continue; }
    if (d.amount <= 0) { plan.rejected.push({ key: d.key, name: d.name, reason: "bad_amount" }); continue; }
    const mapped = DEAL_NAME_TO_DOMAIN[d.name];
    const lines = planLines(d);
    const linesTotal = lines.reduce((s, l) => s + l.amount, 0);
    if (linesTotal !== d.amount) plan.mismatched.push({ key: d.key, name: d.name, amount: d.amount, linesTotal });
    const text = `${d.goods ?? ""} ${d.note ?? ""}`;
    plan.deals.push({
      raw: d,
      supplierKey: mapped?.domain ?? `name:${squashKey(d.name)}`,
      match: mapped?.confidence ?? "new",
      recipientOrg: d.recipient ? RECIPIENT_ORG[d.recipient] ?? null : null,
      specialist: SHEET_SPECIALIST[d.sheet],
      isAsset: d.commissionTriboon !== null && Math.abs(d.commissionTriboon / d.amount - ASSET_RATE) < 1e-4,
      usage: /استفاده نشده/.test(text) ? "unused" : "unknown",
      resoldTo: text.match(/به (.+?) فروخته/)?.[1]?.trim() ?? null,
      lines,
    });
  }
  return plan;
}

/* ---------- اعمال روی DB ---------- */
export interface DealApplyReport {
  deals: { created: number; skippedExisting: number };
  suppliersCreated: string[];
  leadsMarkedWon: number;
  usersCreated: string[];
  ledgerGrants: number;
}

const fixed3 = (n: number | null) => (n === null ? null : n.toFixed(3));

export async function applyDealImport(db: Db, plan: DealPlan): Promise<DealApplyReport> {
  return db.transaction(async (tx) => {
    const report: DealApplyReport = { deals: { created: 0, skippedExisting: 0 }, suppliersCreated: [], leadsMarkedWon: 0, usersCreated: [], ledgerGrants: 0 };
    const orgId = new Map((await tx.select().from(organizations)).map((o) => [o.code, o.id]));

    // کارشناس‌ها (غیرفعال و بدون رمز، مثل ETL تماس‌ها)
    const userId = new Map<string, string>();
    for (const sp of new Set(plan.deals.map((d) => JSON.stringify(d.specialist)))) {
      const { username, name } = JSON.parse(sp) as { username: string; name: string };
      let [u] = await tx.select({ id: users.id }).from(users).where(eq(users.username, username));
      if (!u) {
        [u] = await tx.insert(users).values({ username, name, role: "specialist", organizationId: orgId.get("triboon") ?? null, passwordHash: "!", isActive: false }).returning({ id: users.id });
        report.usersCreated.push(username);
      }
      userId.set(username, u.id);
    }

    // تأمین‌کننده‌ها
    const existing = await tx.select({ id: suppliers.id, domain: suppliers.domain, nameKey: suppliers.nameKey }).from(suppliers);
    const supId = new Map(existing.map((s) => [s.domain ?? `name:${s.nameKey}`, s.id]));
    for (const d of plan.deals) {
      if (supId.has(d.supplierKey)) continue;
      const isDomain = !d.supplierKey.startsWith("name:");
      const [row] = await tx.insert(suppliers).values({
        name: d.raw.name, nameKey: squashKey(d.raw.name), domain: isDomain ? d.supplierKey : null, source: "import",
      }).returning({ id: suppliers.id });
      supId.set(d.supplierKey, row.id);
      report.suppliersCreated.push(d.raw.name);
    }

    const already = new Set((await tx.select({ k: deals.importKey }).from(deals).where(eq(deals.source, "import"))).map((r) => r.k));
    // ردیف‌هایی که پیش از ثبت درجهٔ تطبیق وارد شده بودند، همین‌جا تکمیل می‌شوند
    for (const d of plan.deals) {
      if (already.has(d.raw.key)) {
        await tx.update(deals).set({ specialistId: userId.get(d.specialist.username)! }).where(and(eq(deals.source, "import"), eq(deals.importKey, d.raw.key)));
        await tx.update(deals).set({ matchConfidence: d.match }).where(and(eq(deals.source, "import"), eq(deals.importKey, d.raw.key), isNull(deals.matchConfidence)));
      }
    }
    for (const d of plan.deals) {
      if (already.has(d.raw.key)) { report.deals.skippedExisting++; continue; }
      const supplierId = supId.get(d.supplierKey)!;

      // سرنخ: آخرین سرنخی که با این تأمین‌کننده تماس داشته (تقریبی؛ در گزارش import ذکر می‌شود)
      const [lead] = await tx.select({ id: leads.id, stage: leads.stage }).from(leads)
        .innerJoin(callLogs, eq(callLogs.leadId, leads.id)).where(eq(leads.supplierId, supplierId))
        .orderBy(desc(callLogs.calledAt)).limit(1);
      if (lead && lead.stage !== "won") {
        await tx.update(leads).set({ stage: "won", nextFollowUpAt: null, loseReason: null, loseNote: null }).where(eq(leads.id, lead.id));
        report.leadsMarkedWon++;
      }

      const [deal] = await tx.insert(deals).values({
        supplierId, leadId: lead?.id ?? null, recipientOrgId: d.recipientOrg ? orgId.get(d.recipientOrg) ?? null : null,
        specialistId: userId.get(d.specialist.username)!, dealDate: d.raw.dateIso!, period: periodOfIso(d.raw.dateIso!),
        goods: d.raw.goods, note: d.raw.note, isAsset: d.isAsset, resoldTo: d.resoldTo, usage: d.usage,
        source: "import", importKey: d.raw.key, matchConfidence: d.match,
        legacyCommissionTriboon: fixed3(d.raw.commissionTriboon), legacyCommissionKousha: fixed3(d.raw.commissionKousha),
      }).returning({ id: deals.id });
      report.deals.created++;

      await tx.insert(dealLines).values(d.lines.map((l) => ({
        dealId: deal.id, kind: l.kind, amount: l.amount, providerOrgId: orgId.get(l.providerOrg) ?? null,
        listKind: null,
      })));

      // اعتباری که به تأمین‌کننده داده‌ایم (رسانه از لیست، شارژ پنل) در دفتر اعتبار ثبت می‌شود
      const grants = d.lines.filter((l) => l.kind === "list_media" || l.kind === "yektanet_panel");
      if (grants.length) {
        await tx.insert(creditLedger).values(grants.map((l) => ({
          supplierId, kind: l.kind, entryType: "grant" as const, amount: l.amount, dealId: deal.id, occurredOn: d.raw.dateIso!,
          note: "ثبت خودکار از توافق (import)",
        })));
        report.ledgerGrants += grants.length;
      }
    }
    return report;
  });
}

export async function dealTotals(db: Db) {
  const [r] = await db.execute<{ deals: number; amount: string; list_media: string; legacy_triboon: string | null }>(sql`
    select count(*)::int deals,
           (select coalesce(sum(amount),0) from deal_lines)::text amount,
           (select coalesce(sum(amount),0) from deal_lines where kind = 'list_media')::text list_media,
           sum(legacy_commission_triboon)::text legacy_triboon
    from deals`);
  return r;
}

