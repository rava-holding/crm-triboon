import { and, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { discoveryJobs } from "../db/schema";
import type { DiscoveryJob } from "../discovery/queue";
import { loadNeed, type NeedContext } from "./need";

type Checkpoint = { needSnapshot?: NeedContext };

/** اثر انگشت نیاز برای سازگاری تکمیل کسری با snapshot اجرای مرجع. */
export function needDiscoveryFingerprint(need: NeedContext): string {
  return JSON.stringify({
    t: need.title.trim(),
    d: (need.description ?? "").trim(),
    pk: need.purposeKey,
    k: need.kind,
    p: need.products.map((x) => x.id).sort((a, b) => a - b),
    c: need.category?.id ?? null,
    q: [...need.searchQueries].map((s) => s.trim()).filter(Boolean).sort(),
    b: need.brief.map((x) => `${x.question}\u0000${x.answer}`).sort(),
  });
}

export function needChangedSubstantially(stored: NeedContext, live: NeedContext): boolean {
  return needDiscoveryFingerprint(stored) !== needDiscoveryFingerprint(live);
}

/** snapshot ذخیره‌شده در checkpoint (job قدیمی بدون فیلد → null). */
export function readJobNeedSnapshot(job: DiscoveryJob): NeedContext | null {
  const ck = (job.checkpoint ?? {}) as Checkpoint;
  return ck.needSnapshot?.title ? ck.needSnapshot : null;
}

/** امتیازدهی مجدد دستی روی کاندیدهای pending: همیشه نیاز زنده از DB (نه snapshot کشف). */
export async function loadNeedForManualRescore(deps: AppDeps, requestId: number): Promise<NeedContext> {
  return loadNeed(deps.db, requestId);
}

/** نیاز ثابت برای کل یک اجرای کشف؛ پس از اولین بار در checkpoint job ذخیره می‌شود. */
export async function resolveJobNeed(
  deps: AppDeps,
  job: DiscoveryJob,
  requestId: number,
  mine: ReturnType<typeof and>,
): Promise<NeedContext> {
  const ck = (job.checkpoint ?? {}) as Checkpoint;
  if (ck.needSnapshot?.title) return ck.needSnapshot;

  const need = await loadNeed(deps.db, requestId);
  const nextCk = { ...(job.checkpoint ?? {}), needSnapshot: need };
  await deps.db
    .update(discoveryJobs)
    .set({
      checkpoint: sql`jsonb_set(coalesce(${discoveryJobs.checkpoint}, '{}'::jsonb), '{needSnapshot}', ${JSON.stringify(need)}::jsonb, true)`,
    })
    .where(mine);
  job.checkpoint = nextCk;
  return need;
}