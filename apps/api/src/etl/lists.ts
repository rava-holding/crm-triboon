import ExcelJS from "exceljs";
import { and, eq, sql } from "drizzle-orm";
import { normalizeDomain } from "@triboon/shared";
import type { Db } from "../db/client";
import { barterListItems, barterLists } from "../db/schema";
import { cellText } from "./cell";

export type ListKind = "reportage" | "backlink";

/** ستون اول شیت اول: هر ردیف یک سایت ناشر (ردیف عنوان مثل «Publisher Website» نادیده گرفته می‌شود). */
export async function parseListWorkbook(input: string | Buffer): Promise<{ domains: string[]; skipped: number }> {
  const wb = new ExcelJS.Workbook();
  if (typeof input === "string") await wb.xlsx.readFile(input);
  else await wb.xlsx.load(input as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("فایل شیت ندارد");
  const seen = new Set<string>();
  let skipped = 0;
  let first = true;
  ws.eachRow((r) => {
    const raw = cellText(r.getCell(1).value);
    if (!raw) return;
    const domain = normalizeDomain(raw);
    // اولین سلولِ غیر دامنه، ردیف عنوان است و جزو «ردشده» نیست
    if (domain) seen.add(domain);
    else if (!first) skipped++;
    first = false;
  });
  return { domains: [...seen], skipped };
}

export interface ListDiff { previousId: number | null; previousCount: number; added: string[]; removed: string[] }

/** لیست تازه را اضافه و نسخهٔ فعال قبلیِ همان نوع را بایگانی می‌کند؛ هیچ نسخه‌ای حذف نمی‌شود. */
export async function activateList(
  db: Db,
  input: { kind: ListKind; title: string; effectiveFrom: string; sourceFile?: string | null; domains: string[]; createdBy?: string | null },
) {
  return db.transaction(async (tx) => {
    const [prev] = await tx.select().from(barterLists).where(and(eq(barterLists.kind, input.kind), eq(barterLists.isActive, true)));
    const prevItems = prev ? (await tx.select({ d: barterListItems.domain }).from(barterListItems).where(eq(barterListItems.listId, prev.id))).map((r) => r.d) : [];
    const next = new Set(input.domains);
    const diff: ListDiff = {
      previousId: prev?.id ?? null, previousCount: prevItems.length,
      added: input.domains.filter((d) => !prevItems.includes(d)), removed: prevItems.filter((d) => !next.has(d)),
    };
    if (prev) await tx.update(barterLists).set({ isActive: false }).where(eq(barterLists.id, prev.id));
    const [list] = await tx.insert(barterLists).values({
      kind: input.kind, title: input.title, effectiveFrom: input.effectiveFrom, sourceFile: input.sourceFile ?? null,
      isActive: true, createdBy: input.createdBy ?? null,
    }).returning();
    for (let i = 0; i < input.domains.length; i += 1000) {
      await tx.insert(barterListItems).values(input.domains.slice(i, i + 1000).map((domain) => ({ listId: list.id, domain })));
    }
    return { list, count: input.domains.length, diff };
  });
}

export async function listCounts(db: Db) {
  return db.execute<{ id: number; kind: string; title: string; effective_from: string; is_active: boolean; items: number }>(sql`
    select l.id, l.kind, l.title, l.effective_from::text, l.is_active,
           (select count(*)::int from barter_list_items i where i.list_id = l.id) items
    from barter_lists l order by l.effective_from desc, l.id desc`);
}
