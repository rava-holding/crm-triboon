import { sql } from "drizzle-orm";
import type { AppDeps } from "../../context";
import type { Db } from "../../db/client";
import { assertSectionRunFence, type SectionRunRow } from "./section-lease";

export type ProviderCallPrepareResult =
  | { ok: true; idempotencyKey: string }
  | { ok: false; reason: "fence_lost" | "blocked" };

/** قبل از HTTP خارجی: fence معتبر + درج ردیف تماس (بدون dispatch تا تراکنش کامل) */
export async function prepareProviderCall(
  deps: AppDeps,
  run: SectionRunRow,
  worker: string,
  meta: { callIndex: number; idempotencyKey: string; reservedUsd: number; provider?: string; model?: string },
): Promise<ProviderCallPrepareResult> {
  const fenced = await assertSectionRunFence(deps.db, run.id, worker, run.fenceToken);
  if (!fenced) return { ok: false, reason: "fence_lost" };

  const blocked = await deps.db.execute<{ blocked: boolean }>(sql`
    select exists (
      select 1 from enrichment_provider_calls c
      where c.section_run_id = ${run.id}
        and c.dispatch_state = 'dispatched'
        and c.terminal_state is null
    ) as blocked
  `);
  if (blocked[0]?.blocked) return { ok: false, reason: "blocked" };

  const priorFailed = await deps.db.execute<{ ok: boolean }>(sql`
    select exists (
      select 1 from enrichment_provider_calls c
      where c.section_run_id = ${run.id}
        and c.call_index < ${meta.callIndex}
        and c.terminal_state not in ('succeeded', 'failed_before_dispatch')
    ) as ok
  `);
  if (priorFailed[0]?.ok) return { ok: false, reason: "blocked" };

  await deps.db.execute(sql`
    insert into enrichment_provider_calls (
      section_run_id, candidate_id, section, call_index, idempotency_key, reserved_usd, provider, model, dispatch_state
    ) values (
      ${run.id}, ${run.candidateId}, ${run.section}, ${meta.callIndex}, ${meta.idempotencyKey},
      ${String(meta.reservedUsd)}, ${meta.provider ?? null}, ${meta.model ?? null}, 'reserved'
    )
    on conflict (idempotency_key) do nothing
  `);

  return { ok: true, idempotencyKey: meta.idempotencyKey };
}

export async function markProviderCallDispatched(db: Db, idempotencyKey: string): Promise<boolean> {
  const rows = await db.execute<{ id: number }>(sql`
    update enrichment_provider_calls
    set dispatch_state = 'dispatched', dispatched_at = now()
    where idempotency_key = ${idempotencyKey}
      and dispatch_state = 'reserved'
    returning id
  `);
  return rows.length > 0;
}

export async function markProviderCallUncertain(db: Db, idempotencyKey: string): Promise<void> {
  await db.execute(sql`
    update enrichment_provider_calls
    set terminal_state = 'uncertain'
    where idempotency_key = ${idempotencyKey}
      and terminal_state is null
  `);
}