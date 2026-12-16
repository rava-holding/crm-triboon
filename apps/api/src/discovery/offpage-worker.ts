import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { SeoFacts } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";
import { attachSeoFacts } from "../scoring/seo";

type Task = {
  candidate_id: number; domain: string; name: string; request_id: number; job_id: number;
  deep: boolean; refresh: boolean; attempts: number; lease: string;
};

export async function scheduleReview(deps: AppDeps, id: number, deep: boolean) {
  const created = await deps.db.transaction(async tx => {
    const tasks = await tx.execute(sql`insert into offpage_tasks(candidate_id, deep, refresh)
      values (${id},${deep},true) on conflict do nothing returning candidate_id`);
    if (!tasks.length) return false;
    const queued = JSON.stringify({ status: "queued", deep });
    await tx.execute(sql`update discovery_candidates set facts = coalesce(facts,'{}') ||
      jsonb_build_object('seo', coalesce(nullif(facts->'seo','null'::jsonb),'{}') || jsonb_build_object('scan',${queued}::jsonb))
      where id=${id}`);
    return true;
  });
  kickOffpage(deps);
  return created;
}

// Serialize only admission, never network I/O. A crashed worker's lease expires;
// stale completions cannot overwrite a result from a newer lease.
async function claim(deps: AppDeps, capacity: number) {
  return deps.db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(725301)`);
    const [task] = await tx.execute<Task>(sql`
      with pick as (
        select candidate_id from offpage_tasks t
        join discovery_candidates c on c.id=t.candidate_id
        where t.ready_at <= now() and
          (select count(*) from offpage_tasks where lease is not null and ready_at > now()) < ${capacity}
          and not exists (select 1 from offpage_tasks x join discovery_candidates d on d.id=x.candidate_id
            where d.domain=c.domain and x.lease is not null and x.ready_at>now())
        order by ready_at,candidate_id limit 1 for update of t skip locked
      )
      update offpage_tasks t set lease=${randomUUID()}::uuid, ready_at=now()+interval '5 minutes', attempts=t.attempts+1
      from discovery_candidates c, pick where t.candidate_id=pick.candidate_id and c.id=t.candidate_id
      returning t.*, c.domain,c.name,c.request_id,c.job_id`);
    if (task) await tx.execute(sql`update discovery_candidates set facts=jsonb_set(facts,'{seo,scan,status}','"running"')
      where id=${task.candidate_id} and facts#>>'{seo,scan,status}'='queued'`);
    return task;
  });
}

export function mergeReport(old: SeoFacts, report: SeoFacts | undefined, scan: SeoFacts["scan"]): SeoFacts {
  if (!report) return { ...old, scan };
  const seen = new Set(report.samples?.map(s => s.url));
  const history = [...(old.samples ?? []), ...(old.previousSamples ?? [])]
    .filter(s => !seen.has(s.url) && seen.add(s.url)).slice(0, 100);
  return { ...old, ...report, opr: report.opr ?? old.opr, previousSamples: history, scan };
}

async function processTask(deps: AppDeps, task: Task) {
  let report: SeoFacts | undefined;
  let error = "";
  let retryable = true;
  const cancel = new AbortController();
  const checkCancelled = async () => {
    const [job] = await deps.db.execute(sql`select id from discovery_jobs where id=${task.job_id}
      and not cancel_requested and status <> 'cancelled'`);
    if (!job) cancel.abort();
  };
  const timer = task.refresh ? undefined : setInterval(() => {
    void checkCancelled().catch(() => cancel.abort());
  }, 3000);
  timer?.unref();
  try {
    if (!task.refresh) await checkCancelled();
    cancel.signal.throwIfAborted();
    const result = await attachSeoFacts(deps, [{
      domain: task.domain, name: task.name, set: s => { report = s; }, fail: reason => { error = reason; },
    }], AbortSignal.any([cancel.signal, AbortSignal.timeout(240_000)]), undefined, {
      purpose: "discovery_backlink", phase5: true, requestId: task.request_id,
      reviewKey: task.lease, jobId: task.refresh ? undefined : task.job_id, deep: task.deep, refresh: task.refresh,
    });
    retryable = !result.noSearch && !/اعتبار|بودجه|تعرفه|سقف/.test(error);
  } catch { error = "ارتباط با منبع بررسی قطع شد."; }
  finally { clearInterval(timer); }
  if (cancel.signal.aborted) {
    retryable = false;
    error = "بررسی متوقف شد. وضعیت کشف را بررسی کنید.";
  }
  const partial = report?.coverage?.partial;
  const retry = retryable && !task.refresh && !report && task.attempts < 3;
  const status = retry ? "queued" : !report ? "failed" : partial ? "partial" : "done";
  const reason = partial ? "برخی جست‌وجوها یا صفحات رسانه پاسخ ندادند." : error || undefined;
  await deps.db.transaction(async tx => {
    const [locked] = await tx.execute(sql`select candidate_id from offpage_tasks
      where candidate_id=${task.candidate_id} and lease=${task.lease}::uuid for update`);
    if (!locked) return;
    const [row] = await tx.execute<{seo: SeoFacts | null}>(sql`select facts->'seo' as seo from discovery_candidates
      where id=${task.candidate_id} for update`);
    const seo = mergeReport(row.seo ?? {}, report, { status, deep: task.deep, reason });
    const patch = JSON.stringify({ seo, seoNote: reason ?? null, seoActivityStatus: retry ? "queued" :
      !report || partial ? "failed" : seo.referringHosts ? "completed_with_evidence" : "completed_no_evidence" });
    await tx.execute(sql`update discovery_candidates set facts=coalesce(facts,'{}') || ${patch}::jsonb where id=${task.candidate_id}`);
    if (retry) await tx.execute(sql`update offpage_tasks set lease=null, ready_at=now()+${5 * task.attempts} * interval '1 second'
      where candidate_id=${task.candidate_id}`);
    else await tx.execute(sql`delete from offpage_tasks where candidate_id=${task.candidate_id}`);
  });
}

const pumps = new WeakSet<AppDeps>();
export function kickOffpage(deps: AppDeps) {
  if (pumps.has(deps)) return;
  pumps.add(deps);
  void (async () => {
    const capacity = Number(await readSetting(deps.db, "discovery.offpageWorkers"));
    for (let i = 0; i < capacity; i++) {
      const task = await claim(deps, capacity);
      if (!task) return;
      void processTask(deps, task).catch(e => console.error("offpage task", e))
        .finally(() => setTimeout(() => kickOffpage(deps), 50).unref());
    }
  })().catch(e => console.error("offpage admission", e)).finally(() => pumps.delete(deps));
}
