import { and, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { discoveryJobs } from "../db/schema";
import type { DiscoveryJob } from "../discovery/queue";
import { loadNeed, type NeedContext } from "./need";

type Checkpoint = { needSnapshot?: NeedContext };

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