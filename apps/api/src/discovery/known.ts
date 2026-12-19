import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { discoveryCandidates, discoveryResultHides } from "../db/schema";

/** تعداد کاندیداهای فعال در صف کشف همین نیاز (فقط برای آمار؛ سقف هر اجرا جداگانه است). */
export async function countQuotaDiscoveryCandidates(db: AppDeps["db"], requestId: number, fromJobId?: number): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(discoveryCandidates)
    .where(and(
      eq(discoveryCandidates.requestId, requestId),
      fromJobId == null ? undefined : gte(discoveryCandidates.jobId, fromJobId),
      inArray(discoveryCandidates.status, ["pending", "approved", "saved"]),
      sql`${discoveryCandidates.source} !~ '(^|[+])(history|internal)([+]|$)'`,
    ));
  return row?.n ?? 0;
}

/** همهٔ دامنه‌های قبلاً کشف‌شده برای همین نیاز (هر وضعیت تأیید + حذف‌شده از نمایش). */
export async function loadKnownDomainsForRequest(db: AppDeps["db"], requestId: number): Promise<string[]> {
  const cand = await db.select({ d: discoveryCandidates.domain }).from(discoveryCandidates).where(eq(discoveryCandidates.requestId, requestId));
  const hidden = await db.select({ d: discoveryResultHides.domain }).from(discoveryResultHides).where(eq(discoveryResultHides.requestId, requestId));
  const leadDom = await db.execute<{ d: string }>(sql`
    select distinct s.domain d from leads l join suppliers s on s.id = l.supplier_id
    where l.request_id = ${requestId} and s.domain is not null`);
  return [...new Set([...cand.map((r) => r.d), ...hidden.map((r) => r.d), ...leadDom.map((r) => r.d)].filter(Boolean))];
}

/** عبارت جست‌وجو با حذف سایت‌های شناخته‌شده (حداکثر ۱۲ تا برای طول معقول). */
export function withSearchExcludes(query: string, domains: string[], max = 12): string {
  const slice = domains.filter(Boolean).slice(0, max);
  if (!slice.length) return query;
  return `${query} ${slice.map((d) => `-site:${d}`).join(" ")}`.trim();
}