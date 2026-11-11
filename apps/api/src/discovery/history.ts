import { sql } from "drizzle-orm";
import { faNum, type ScoringConfig } from "@triboon/shared";
import type { AppDeps } from "../context";
import { discoveryCandidates } from "../db/schema";
import { attachAiAnswers, buildFacts, rankAll, type RawCandidate } from "../scoring/rank";
import { loadNeed } from "../scoring/need";

/** سقف تأمین‌کننده‌هایی که پرسش هوشمند (هزینه‌دار) برایشان اجرا می‌شود؛ بقیه فقط با داده‌های داخلی امتیاز می‌گیرند. */
const AI_TOP = 15;

/**
 * مرحلهٔ اول کشف: تأمین‌کننده‌هایی که قبلاً با ما یا یکتانت تهاتر کرده‌اند (توافق ثبت‌شده، فایل پارتنر، گزارش یکتانت)
 * با نیاز سنجیده می‌شوند، پیش از هر جست‌وجوی بیرونی. امتیاز همان مدل امتیازدهی است (تطابق محصول، سابقهٔ توافق، متن پروفایل…).
 * کاندیدها با `source = "history"` و `existingSupplierId` ذخیره می‌شوند و بعداً در ادغام تکراری نمی‌شوند.
 */
export async function runHistoryStage(deps: AppDeps, opts: {
  jobId: number; requestId: number; cfg: ScoringConfig; model?: string; signal?: AbortSignal;
  log: (m: string) => void; onProgress?: (done: number, total: number) => void; skipAi?: boolean;
}): Promise<{ considered: number; saved: number }> {
  const { db } = deps;
  const { jobId, requestId, cfg, log } = opts;
  const rows = await db.execute<{ id: string; name: string; domain: string; city: string | null }>(sql`
    select s.id, s.name, s.domain, s.city from suppliers s
    where s.domain is not null and not s.do_not_contact
      and (s.partner_info is not null or s.yektanet_advertiser_id is not null or s.yektanet_barter
           or exists (select 1 from deals d where d.supplier_id = s.id))
      and not exists (select 1 from leads l where l.supplier_id = s.id and l.request_id = ${requestId})
      and not exists (select 1 from discovery_candidates dc where dc.request_id = ${requestId} and dc.domain = s.domain)`);
  if (!rows.length) return { considered: 0, saved: 0 };
  const raws: RawCandidate[] = rows.map((r) => ({ name: r.name, domain: r.domain, city: r.city, sources: ["history"], rank: null, evidence: [], existingSupplierId: r.id }));
  let facts = await buildFacts(deps, requestId, raws);
  // پیش‌رتبه‌بندی با داده‌های داخلی؛ فقط بهترین‌ها پرسش هوشمند می‌گیرند
  const pre = rankAll(cfg, raws, facts, { keepExcluded: true });
  const order = new Map(pre.map((t, i) => [t.raw, t.excluded ? i + 1e6 : i]));
  raws.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
  if (!opts.skipAi) await attachAiAnswers(deps, cfg, await loadNeed(db, requestId), raws.slice(0, AI_TOP), log, requestId, { jobId, signal: opts.signal, model: opts.model, onProgress: opts.onProgress });
  facts = await buildFacts(deps, requestId, raws);
  const ranked = rankAll(cfg, raws, facts);
  if (ranked.length) {
    await db.insert(discoveryCandidates).values(ranked.map(({ raw, score, reason, breakdown, facts: f }) => ({
      jobId, requestId, name: raw.name.slice(0, 200), domain: raw.domain, city: raw.city ?? null, source: "history", evidence: null,
      score, aiReason: reason, breakdown, facts: { ...f, siteText: null } as unknown as Record<string, unknown>, existingSupplierId: raw.existingSupplierId ?? null,
    }))).onConflictDoNothing();
  }
  log(`تأمین‌کننده‌های قبلی: ${faNum(rows.length)} مورد بررسی شد، ${faNum(ranked.length)} مورد به نیاز می‌خورد`);
  return { considered: rows.length, saved: ranked.length };
}
