import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { discoveryJobs } from "../db/schema";

/**
 * صف کار کشف روی خود Postgres: کار «در صف» را یک کارگر با `FOR UPDATE SKIP LOCKED` برمی‌دارد،
 * کارگر هر چند ثانیه ضربان (heartbeat) می‌زند و کاری که ضربانش قدیمی شود (سرور افتاد/ری‌استارت شد) دوباره به صف برمی‌گردد.
 * بنابراین کار به حافظهٔ یک فرایند وابسته نیست و چند نمونهٔ سرور هم می‌توانند هم‌زمان کار بردارند.
 */
/** فاصلهٔ ضربان کارگر؛ لغو از نمونهٔ دیگر هم در همین فاصله دیده می‌شود (در تست با DISCOVERY_HEARTBEAT_MS کوتاه می‌شود) */
export const heartbeatMs = () => Number(process.env.DISCOVERY_HEARTBEAT_MS ?? 5_000);
/** کار «در حال اجرا»یی که این‌قدر ضربان نزده، رهاشده حساب می‌شود */
export const STALE_HEARTBEAT_MS = 60_000;
export const MAX_ATTEMPTS = 3;

/** کشف دیگری برای همین نیاز در صف یا در حال اجراست. */
export class JobConflict extends Error { constructor() { super("کشف این نیاز هم‌اکنون در حال اجراست"); } }

export type DiscoveryJob = typeof discoveryJobs.$inferSelect;

const note = (m: string) => sql`${discoveryJobs.log} || ${JSON.stringify([m])}::jsonb`;

/** کار ساخته می‌شود؛ ایندکس یکتای جزئی (`discovery_jobs_active_uq`) جلوی دو کار فعال برای یک نیاز را می‌گیرد. */
export async function enqueueJob(db: Db, values: typeof discoveryJobs.$inferInsert): Promise<number> {
  const [job] = await db.insert(discoveryJobs).values({ ...values, status: "queued" }).onConflictDoNothing().returning({ id: discoveryJobs.id });
  if (!job) throw new JobConflict();
  return job.id;
}

/** قدیمی‌ترین کار خودکارِ در صف را برمی‌دارد و «در حال اجرا» می‌کند؛ null اگر صف خالی است. */
export async function claimNextJob(db: Db): Promise<DiscoveryJob | null> {
  const rows = await db.execute<{ id: number }>(sql`
    update discovery_jobs set status = 'running', heartbeat_at = now(), attempts = attempts + 1
    where id = (select id from discovery_jobs where status = 'queued' and kind = 'builtin'
      and (checkpoint->>'preparing') is distinct from 'true'
      order by id for update skip locked limit 1)
    returning id`);
  if (!rows[0]) return null;
  const [job] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, rows[0].id));
  return job ?? null;
}

/** تکمیل enrichment کاندید — صف پایدار روی discovery_jobs (kind=candidate_enrichment). */
export async function claimNextEnrichmentJob(db: Db): Promise<DiscoveryJob | null> {
  const rows = await db.execute<{ id: number }>(sql`
    update discovery_jobs set status = 'running', heartbeat_at = now(), attempts = attempts + 1
    where id = (select j.id from discovery_jobs j where j.status = 'queued' and j.kind = 'candidate_enrichment'
      and not exists (select 1 from discovery_jobs prev
        where prev.kind = j.kind and prev.checkpoint->>'candidateId' = j.checkpoint->>'candidateId'
          and (prev.status = 'running' or (prev.status = 'queued' and prev.id < j.id)))
      order by j.id for update of j skip locked limit 1)
    returning id`);
  if (!rows[0]) return null;
  const [job] = await db.select().from(discoveryJobs).where(eq(discoveryJobs.id, rows[0].id));
  return job ?? null;
}

/**
 * کارهای رهاشده: لغوشده ← «لغو»؛ تلاش‌های تمام‌شده ← «ناموفق»؛ بقیه دوباره به صف.
 * منبع‌هایی که پیش‌تر تمام شده‌اند در `checkpoint` هستند و دوباره اجرا نمی‌شوند.
 */
export async function reclaimStaleJobs(db: Db): Promise<number> {
  // A crash during preparation must never turn an unconfirmed quote into a runnable job.
  await db.update(discoveryJobs).set({
    status: "failed", finishedAt: new Date(), log: note("آماده‌سازی کشف ناتمام ماند. دوباره شروع کنید."),
  }).where(and(eq(discoveryJobs.status, "queued"), eq(discoveryJobs.kind, "builtin"),
    sql`${discoveryJobs.checkpoint}->>'preparing' = 'true' and ${discoveryJobs.startedAt} < now() - interval '10 minutes'`));
  const stale = sql`${discoveryJobs.status} = 'running' and coalesce(${discoveryJobs.heartbeatAt}, ${discoveryJobs.startedAt}) < now() - make_interval(secs => ${STALE_HEARTBEAT_MS / 1000})`;
  await db.update(discoveryJobs).set({ status: "cancelled", finishedAt: new Date(), log: note("کشف لغو شد") }).where(and(stale, eq(discoveryJobs.cancelRequested, true)));
  await db.update(discoveryJobs).set({ status: "failed", finishedAt: new Date(), log: note("کشف چند بار نیمه‌کاره ماند و متوقف شد؛ دوباره اجرا کنید") }).where(and(stale, sql`${discoveryJobs.attempts} >= ${MAX_ATTEMPTS}`));
  await db.update(discoveryJobs).set({ status: "failed", finishedAt: new Date(), log: note("خطای قطعی ارائه‌دهنده؛ بدون تلاش مجدد خودکار") }).where(and(stale, sql`coalesce(${discoveryJobs.checkpoint}, '{}'::jsonb) @> '{"providerSearchFatal":true}'::jsonb`));
  const back = await db.update(discoveryJobs).set({ status: "queued", log: note("کشف نیمه‌کاره ماند؛ دوباره در صف قرار گرفت") }).where(and(stale, sql`not coalesce(${discoveryJobs.checkpoint}, '{}'::jsonb) @> '{"providerSearchFatal":true}'::jsonb`)).returning({ id: discoveryJobs.id });
  return back.length;
}

/** لغو: کار در صف همان‌جا بسته می‌شود؛ کار در حال اجرا علامت می‌خورد تا کارگرش (هر نمونهٔ سرور) متوقفش کند. */
export async function requestCancel(db: Db, id: number): Promise<"cancelled" | "requested" | null> {
  const [queued] = await db.update(discoveryJobs).set({ status: "cancelled", finishedAt: new Date(), cancelRequested: true, log: note("کشف لغو شد") }).where(and(eq(discoveryJobs.id, id), eq(discoveryJobs.status, "queued"))).returning({ id: discoveryJobs.id });
  if (queued) return "cancelled";
  const [running] = await db.update(discoveryJobs).set({ cancelRequested: true }).where(and(eq(discoveryJobs.id, id), eq(discoveryJobs.status, "running"))).returning({ id: discoveryJobs.id });
  return running ? "requested" : null;
}
