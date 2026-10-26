import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  CREDIT_LABELS, daysUntil, summarizeAccount, tehranIsoDate, usedOf,
  type AccountSummaryDto, type CommentDto, type CreditKind, type EntryDto, type FacilityDto,
} from "@triboon/shared";
import type { Db } from "../db/client";
import { accountAttachments, accountComments, accountEntries, accountFacilities, organizations, suppliers, users } from "../db/schema";
import { toIso } from "../lib/time";

export interface AccountView {
  supplier: { id: string; name: string; domain: string | null };
  summary: AccountSummaryDto;
  facilities: FacilityDto[];
  entries: EntryDto[];
  comments: CommentDto[];
}

/** اعتبار خودکار توافق‌ها (credit_ledger) را شبیه یک تعهد اعطایی نشان می‌دهد؛ فقط‌خواندنی است و کمیسیون/توافق‌ها دست نمی‌خورند. */
async function legacyOf(db: Db, supplierIds: string[] | null, today: string) {
  const where = supplierIds ? sql`where l.supplier_id in (${sql.join(supplierIds.map((i) => sql`${i}::uuid`), sql`, `)})` : sql``;
  const groups = await db.execute<{ supplier_id: string; kind: CreditKind; granted: string; consumed: string }>(sql`
    select l.supplier_id, l.kind,
      coalesce(sum(case when l.entry_type = 'grant' or (l.entry_type = 'adjust' and l.increases) then l.amount else 0 end), 0)::text granted,
      coalesce(sum(case when l.entry_type = 'consume' or (l.entry_type = 'adjust' and not l.increases) then l.amount else 0 end), 0)::text consumed
    from credit_ledger l ${where} group by l.supplier_id, l.kind`);
  const rows = await db.execute<{ id: string; supplier_id: string; kind: CreditKind; entry_type: string; amount: string; increases: boolean; occurred_on: string; note: string | null; deal_id: string | null }>(sql`
    select l.id, l.supplier_id, l.kind, l.entry_type, l.amount, l.increases, l.occurred_on::text, l.note, l.deal_id
    from credit_ledger l ${where} order by l.occurred_on desc, l.id desc limit 600`);
  const facilities: FacilityDto[] = groups.map((g) => {
    const amount = Number(g.granted), used = Number(g.consumed);
    return {
      id: `legacy:${g.kind}`, supplierId: g.supplier_id, legacy: true, direction: "given", assetKind: g.kind === "yektanet_panel" ? "panel" : "media",
      title: `${CREDIT_LABELS[g.kind]} (از توافق‌ها)`, amount, basis: "invoice", evidence: "ثبت‌شده خودکار از توافق‌ها", evidenceUrl: null, validFrom: null, validUntil: null,
      status: "active", closedReason: null, orgIds: [], orgNames: [], dealId: null, ownerName: null, internalNote: null, createdAt: null,
      used, remaining: amount - used, overdrawn: used > amount, expired: false, expiresInDays: null, attachments: [],
    };
  });
  const entries: EntryDto[] = rows.map((r) => ({
    id: `legacy:${r.id}`, supplierId: r.supplier_id, facilityId: `legacy:${r.kind}`, facilityTitle: `${CREDIT_LABELS[r.kind]} (از توافق‌ها)`, direction: "given", legacy: true,
    // ردیف‌های قدیمی فقط برای نمایش‌اند؛ جمع‌ها از groups می‌آید. grant (اعطای اعتبار) به‌صورت تعدیل کاهنده نشان داده می‌شود و با description مشخص است
    type: r.entry_type === "consume" ? "usage" : "adjust", amount: Number(r.amount),
    increases: r.entry_type === "consume" ? true : r.entry_type === "grant" ? false : r.increases,
    occurredOn: r.occurred_on, description: r.entry_type === "grant" ? `اعتبار از توافق${r.note ? ` — ${r.note}` : ""}` : r.note, orgIds: [], orgNames: [], dealId: r.deal_id, visible: true,
    voided: false, voidReason: null, ack: "none", ackNote: null, ackAt: null, createdByName: null, createdAt: null,
  }));
  void today;
  return { facilities, entries };
}

/** تعهدها و ریز حساب یک یا همهٔ طرف‌حساب‌ها؛ `portal` یادداشت داخلی و ردیف‌های نامرئی را حذف می‌کند. */
export async function loadAccounts(db: Db, supplierIds: string[] | null, opts: { portal?: boolean } = {}) {
  const today = tehranIsoDate(new Date());
  const orgMap = new Map((await db.select({ id: organizations.id, name: organizations.name }).from(organizations)).map((o) => [o.id, o.name]));
  const namesOf = (ids: number[]) => ids.map((i) => orgMap.get(i)).filter((x): x is string => !!x);
  const facWhere = supplierIds ? inArray(accountFacilities.supplierId, supplierIds) : undefined;
  const facRows = await db.select({ f: accountFacilities, owner: users.name }).from(accountFacilities)
    .leftJoin(users, eq(users.id, accountFacilities.ownerId))
    .where(facWhere).orderBy(desc(accountFacilities.createdAt));
  const entWhere = supplierIds ? inArray(accountEntries.supplierId, supplierIds) : undefined;
  const entRows = await db.select({ e: accountEntries, by: users.name, ft: accountFacilities.title, fd: accountFacilities.direction }).from(accountEntries)
    .leftJoin(accountFacilities, eq(accountFacilities.id, accountEntries.facilityId)).leftJoin(users, eq(users.id, accountEntries.createdBy))
    .where(entWhere).orderBy(desc(accountEntries.occurredOn), desc(accountEntries.createdAt));
  const facIds = facRows.map((r) => r.f.id);
  const atts = facIds.length ? await db.select({ id: accountAttachments.id, facilityId: accountAttachments.facilityId, filename: accountAttachments.filename, mime: accountAttachments.mime, size: accountAttachments.size })
    .from(accountAttachments).where(inArray(accountAttachments.facilityId, facIds)).orderBy(asc(accountAttachments.id)) : [];

  const entries: EntryDto[] = entRows.map(({ e, by, ft, fd }) => ({
    id: e.id, supplierId: e.supplierId, facilityId: e.facilityId, facilityTitle: ft ?? null, direction: fd ?? null, legacy: false, type: e.type, amount: e.amount, increases: e.increases,
    occurredOn: e.occurredOn, description: e.description, orgIds: e.orgIds, orgNames: namesOf(e.orgIds), dealId: e.dealId, visible: e.visible, voided: !!e.voidedAt, voidReason: e.voidReason,
    ack: e.ack, ackNote: e.ackNote, ackAt: toIso(e.ackAt), createdByName: by ?? null, createdAt: toIso(e.createdAt),
  }));
  const facilities: FacilityDto[] = facRows.map(({ f, owner }) => {
    // پورتال فقط ردیف‌های قابل‌نمایش را می‌شمارد تا جمع‌ها با ردیف‌ها بخواند و رقم مخفی لو نرود
    const used = usedOf(opts.portal ? entries.filter((e) => e.visible) : entries, f.id);
    const left = daysUntil(f.validUntil, today);
    return {
      id: f.id, supplierId: f.supplierId, legacy: false, direction: f.direction, assetKind: f.assetKind, title: f.title, amount: f.amount, basis: f.basis,
      evidence: f.evidence, evidenceUrl: f.evidenceUrl, validFrom: f.validFrom, validUntil: f.validUntil, status: f.status, closedReason: f.closedReason,
      orgIds: f.orgIds, orgNames: namesOf(f.orgIds), dealId: f.dealId, ownerName: owner ?? null, internalNote: opts.portal ? null : f.internalNote, createdAt: toIso(f.createdAt),
      used, remaining: f.amount - used, overdrawn: used > f.amount, expired: left !== null && left < 0, expiresInDays: left,
      attachments: atts.filter((a) => a.facilityId === f.id).map(({ id, filename, mime, size }) => ({ id, filename, mime, size })),
    };
  });
  const legacy = await legacyOf(db, supplierIds, today);
  const allF = [...facilities, ...legacy.facilities];
  const allE = [...entries, ...legacy.entries].filter((e) => !opts.portal || e.visible);
  return { facilities: allF, entries: allE, today };
}

export async function loadComments(db: Db, supplierId: string): Promise<CommentDto[]> {
  const rows = await db.select().from(accountComments).where(eq(accountComments.supplierId, supplierId)).orderBy(desc(accountComments.createdAt));
  return rows.map((c): CommentDto => ({ id: c.id, facilityId: c.facilityId, entryId: c.entryId, author: c.author === "counterparty" ? "counterparty" : "staff", authorName: c.authorName, body: c.body, createdAt: c.createdAt.toISOString(), resolved: !!c.resolvedAt, public: c.isPublic }));
}

/** خلاصهٔ حساب برای یک طرف‌حساب (صفحهٔ جزئیات و پورتال). */
export async function accountView(db: Db, supplierId: string, opts: { portal?: boolean } = {}): Promise<AccountView | null> {
  const [s] = await db.select({ id: suppliers.id, name: suppliers.name, domain: suppliers.domain }).from(suppliers).where(eq(suppliers.id, supplierId));
  if (!s) return null;
  const { facilities, entries } = await loadAccounts(db, [supplierId], opts);
  // در پورتال، تعهد لغوشده نمایش داده می‌شود ولی در جمع‌ها نمی‌آید (summarize آن را کنار می‌گذارد)
  const summary = summarizeAccount(facilities, entries.filter((e) => !e.legacy));
  return { supplier: s, summary, facilities, entries, comments: await loadComments(db, supplierId) };
}

export interface OverviewRow {
  supplier: { id: string; name: string; domain: string | null };
  summary: AccountSummaryDto;
  lastActivity: string | null;
}

/** نمای کلی همهٔ طرف‌حساب‌هایی که تعهد، ریز حساب یا اعتبار قدیمی دارند. */
export async function accountsOverview(db: Db): Promise<{ rows: OverviewRow[]; totals: AccountSummaryDto }> {
  const { facilities, entries } = await loadAccounts(db, null);
  const ids = [...new Set([...facilities.map((f) => f.supplierId), ...entries.map((e) => e.supplierId)])];
  const sup = ids.length ? await db.select({ id: suppliers.id, name: suppliers.name, domain: suppliers.domain }).from(suppliers).where(inArray(suppliers.id, ids)) : [];
  const rows = sup.map((s): OverviewRow => {
    const fs = facilities.filter((f) => f.supplierId === s.id), es = entries.filter((e) => e.supplierId === s.id);
    const last = es.filter((e) => !e.voided).map((e) => e.occurredOn).sort().at(-1) ?? null;
    return { supplier: s, summary: summarizeAccount(fs, es.filter((e) => !e.legacy)), lastActivity: last };
  });
  rows.sort((a, b) => Math.abs(b.summary.net) - Math.abs(a.summary.net));
  const totals = summarizeAccount(facilities, entries.filter((e) => !e.legacy));
  return { rows, totals };
}

