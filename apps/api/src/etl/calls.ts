import ExcelJS from "exceljs";
import {
  classifyNote, normalizeDomain, normalizeFa, normalizePhone, squashKey, UNANSWERED,
  type CallOutcome, type PhoneChannel,
} from "@triboon/shared";
import { cellText } from "./cell";
import { canonicalProduct, categoryOf, type CategoryName } from "./products";

/* ---------- خواندن شیت «Call Logs» ---------- */
export interface RawCallRow {
  row: number; // شمارهٔ ردیف در اکسل
  beneficiary: string | null;
  at: Date | null;
  owner: string | null;
  site: string | null;
  product: string | null;
  contact: string | null;
  phone: unknown;
  note: string | null;
}


export async function readCallLogs(path: string): Promise<RawCallRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const ws = wb.getWorksheet("Call Logs");
  if (!ws) throw new Error("شیت «Call Logs» در فایل پیدا نشد");
  const out: RawCallRow[] = [];
  ws.eachRow((r, rowNumber) => {
    if (rowNumber === 1) return;
    const at = r.getCell(2).value;
    out.push({
      row: rowNumber,
      beneficiary: cellText(r.getCell(1).value),
      at: at instanceof Date ? at : null,
      owner: cellText(r.getCell(4).value),
      site: cellText(r.getCell(5).value),
      product: cellText(r.getCell(6).value),
      contact: cellText(r.getCell(7).value),
      phone: r.getCell(8).value,
      note: cellText(r.getCell(9).value),
    });
  });
  return out;
}

/* ---------- ذی‌نفع = سازمان + هدف ---------- */
export type Purpose = "internal_need" | "revenue" | "personal" | "unknown";
export const BENEFICIARIES: Record<string, { org: string; purpose: Purpose }> = {
  "سایر نیازهای ایماژ": { org: "imaj", purpose: "internal_need" },
  "تهاتر شخصی": { org: "kousha", purpose: "personal" },
  "آویشه": { org: "avisheh", purpose: "internal_need" },
  "تریبون": { org: "triboon", purpose: "internal_need" },
  "کسب درآمد برای ایماژ": { org: "imaj", purpose: "revenue" },
};

export type Stage = "new" | "queued" | "contacted" | "negotiating" | "draft" | "won" | "lost";

/* ---------- برنامهٔ import (خالص، بدون DB) ---------- */
export interface PlannedCall {
  row: number;
  at: Date | null;
  owner: string | null;
  outcome: CallOutcome;
  note: string | null;
  contactKey: string | null;
}
export interface PlannedContact { key: string; name: string | null; phone: string | null; phoneRaw: string | null; channel: PhoneChannel }
export interface PlannedSupplier {
  key: string; // دامنه یا nameKey
  name: string;
  domain: string | null;
  nameKey: string;
  products: Set<string>;
  contacts: Map<string, PlannedContact>;
}
export interface PlannedLead {
  requestKey: string;
  supplierKey: string;
  calls: PlannedCall[];
  stage: Stage;
  loseReason: string | null;
  loseNote: string | null;
  nextFollowUpAt: Date | null;
}
export interface PlannedRequest {
  key: string;
  org: string | null;
  purpose: Purpose;
  product: string;
  category: CategoryName;
  firstAt: Date | null;
}
export interface RejectedRow { row: number; reason: "empty" | "no_supplier"; detail?: string }

export interface CallImportPlan {
  suppliers: Map<string, PlannedSupplier>;
  requests: Map<string, PlannedRequest>;
  leads: Map<string, PlannedLead>;
  rejected: RejectedRow[];
  /** نام‌های آزاد محصول که به نام استاندارد نگاشت شدند */
  aliases: Map<string, { alias: string; product: string }>;
  flagged: { dateUnknown: number; noBeneficiary: number; noContact: number; invalidPhone: number; productInferred: number; productUnknown: number };
  rowsImported: number;
  owners: Set<string>;
}

const DAY = 86_400_000;
/** پیگیری بعدی فقط برای تماس‌های اخیر ساخته می‌شود؛ وگرنه صف «امروز» پر از ردیف‌های ماه‌ها قبل می‌شود. */
const FOLLOW_UP_WINDOW_DAYS = 14;
const FOLLOW_UP_AFTER_DAYS = 2;

const LOST_BY_OUTCOME: Partial<Record<CallOutcome, string>> = {
  refused: "عدم تمایل به تهاتر",
  no_need: "نیازی به تبلیغات ندارند",
};

function decideStage(calls: PlannedCall[]): Pick<PlannedLead, "stage" | "loseReason" | "loseNote"> {
  const lastTwo = calls.slice(-2);
  const lostCall = [...lastTwo].reverse().find((c) => LOST_BY_OUTCOME[c.outcome]);
  if (lostCall) return { stage: "lost", loseReason: LOST_BY_OUTCOME[lostCall.outcome]!, loseNote: lostCall.note };
  const answered = calls.filter((c) => !UNANSWERED.includes(c.outcome) && c.outcome !== "unknown");
  if (answered.length === 0) {
    if (calls.length >= 4) return { stage: "lost", loseReason: "عدم پاسخ پس از پیگیری مکرر", loseNote: `${calls.length} تماس بی‌پاسخ` };
    return { stage: "queued", loseReason: null, loseNote: null };
  }
  const last = calls[calls.length - 1].outcome;
  if (last === "interested" || answered.length >= 3) return { stage: "negotiating", loseReason: null, loseNote: null };
  return { stage: "contacted", loseReason: null, loseNote: null };
}

export const UNKNOWN_PRODUCT = "نامشخص";

/** برای ردیف‌های بدون محصول: پرتکرارترین محصول همان سایت در ردیف‌های دیگر. */
function usualProductBySite(rows: RawCallRow[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const site = normalizeDomain(r.site) ?? (r.site ? `name:${squashKey(r.site)}` : null);
    const prod = r.product ? canonicalProduct(r.product) : null;
    if (!site || !prod) continue;
    const m = counts.get(site) ?? new Map<string, number>();
    m.set(prod.name, (m.get(prod.name) ?? 0) + 1);
    counts.set(site, m);
  }
  return new Map([...counts].map(([site, m]) => [site, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
}

export function planCallImport(rows: RawCallRow[]): CallImportPlan {
  const usualProduct = usualProductBySite(rows);
  const plan: CallImportPlan = {
    suppliers: new Map(), requests: new Map(), leads: new Map(), rejected: [], aliases: new Map(),
    flagged: { dateUnknown: 0, noBeneficiary: 0, noContact: 0, invalidPhone: 0, productInferred: 0, productUnknown: 0 }, rowsImported: 0, owners: new Set(),
  };

  for (const r of rows) {
    if (!r.beneficiary && !r.at && !r.owner && !r.site && !r.product && !r.contact && !r.note && (r.phone === null || r.phone === undefined)) {
      plan.rejected.push({ row: r.row, reason: "empty" });
      continue;
    }
    const domain = normalizeDomain(r.site);
    const siteName = r.site && r.site !== "-" ? r.site : null;
    if (!domain && !siteName) {
      plan.rejected.push({ row: r.row, reason: "no_supplier", detail: [r.contact, r.product, r.note?.slice(0, 40)].filter(Boolean).join(" · ") });
      continue;
    }
    // تأمین‌کننده
    const nameKey = squashKey(domain ?? siteName!);
    const supKey = domain ?? `name:${nameKey}`;

    let prod = r.product ? canonicalProduct(r.product) : null;
    if (prod && r.product && normalizeFa(r.product) !== prod.name) {
      plan.aliases.set(squashKey(r.product), { alias: normalizeFa(r.product), product: prod.name });
    }
    if (!prod) {
      const guess = usualProduct.get(supKey);
      if (guess) plan.flagged.productInferred++;
      else plan.flagged.productUnknown++;
      const name = guess ?? UNKNOWN_PRODUCT;
      prod = { name, key: squashKey(name) };
    }
    let sup = plan.suppliers.get(supKey);
    if (!sup) {
      sup = { key: supKey, name: domain ?? siteName!, domain, nameKey, products: new Set(), contacts: new Map() };
      plan.suppliers.set(supKey, sup);
    }
    sup.products.add(prod.name);

    // مخاطب
    const contactName = r.contact && r.contact !== "-" ? r.contact : null;
    const ph = normalizePhone(r.phone);
    if (r.phone !== null && r.phone !== undefined && !ph.phone && ph.raw && ph.channel === "tel") plan.flagged.invalidPhone++;
    let contactKey: string | null = null;
    if (contactName || ph.phone || ph.raw) {
      contactKey = `${squashKey(contactName ?? "")}|${ph.phone ?? squashKey(ph.raw ?? "")}`;
      if (!sup.contacts.has(contactKey)) {
        sup.contacts.set(contactKey, { key: contactKey, name: contactName, phone: ph.phone, phoneRaw: ph.raw, channel: ph.channel });
      }
    } else plan.flagged.noContact++;

    // نیاز (ذی‌نفع × محصول)
    const ben = r.beneficiary ? BENEFICIARIES[r.beneficiary] : undefined;
    if (!ben) plan.flagged.noBeneficiary++;
    const reqKey = `${ben?.org ?? "-"}|${ben?.purpose ?? "unknown"}|${prod.key}`;
    let req = plan.requests.get(reqKey);
    if (!req) {
      req = { key: reqKey, org: ben?.org ?? null, purpose: ben?.purpose ?? "unknown", product: prod.name, category: categoryOf(prod.name), firstAt: r.at };
      plan.requests.set(reqKey, req);
    } else if (r.at && (!req.firstAt || r.at < req.firstAt)) req.firstAt = r.at;

    // سرنخ و تماس
    const leadKey = `${reqKey}#${supKey}`;
    let lead = plan.leads.get(leadKey);
    if (!lead) {
      lead = { requestKey: reqKey, supplierKey: supKey, calls: [], stage: "queued", loseReason: null, loseNote: null, nextFollowUpAt: null };
      plan.leads.set(leadKey, lead);
    }
    if (!r.at) plan.flagged.dateUnknown++;
    if (r.owner) plan.owners.add(r.owner);
    lead.calls.push({ row: r.row, at: r.at, owner: r.owner, outcome: classifyNote(r.note), note: r.note, contactKey });
    plan.rowsImported++;
  }

  const dataEnd = Math.max(0, ...rows.map((r) => r.at?.getTime() ?? 0));
  for (const lead of plan.leads.values()) {
    lead.calls.sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0) || a.row - b.row);
    Object.assign(lead, decideStage(lead.calls));
    const lastAt = lead.calls[lead.calls.length - 1].at?.getTime();
    if (lead.stage !== "lost" && lastAt && dataEnd - lastAt <= FOLLOW_UP_WINDOW_DAYS * DAY) {
      lead.nextFollowUpAt = new Date(lastAt + FOLLOW_UP_AFTER_DAYS * DAY);
    }
  }
  return plan;
}
