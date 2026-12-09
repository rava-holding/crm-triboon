import { eq, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { fail } from "../context";
import { audit } from "../lib/audit";
import { budgetReservations } from "../db/schema";
import { finalizeBudgetReservation, releaseBudgetReservation } from "./paid-budget-hub";

export type BudgetSettleAction = "release_undispatched" | "settle_known_cost";

export async function applyBudgetReservationSettle(
  deps: AppDeps,
  actorId: string,
  idempotencyKey: string,
  action: BudgetSettleAction,
): Promise<{ ok: true; status: string }> {
  const [row] = await deps.db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, idempotencyKey));
  if (!row) fail(404, "رزرو بودجه یافت نشد");
  if (row.status !== "in_progress") fail(409, "فقط رزرو in_progress قابل تعیین تکلیف است");

  const before = {
    status: row.status,
    providerDispatchedAt: row.providerDispatchedAt,
    spentUsd: row.spentUsd,
    resultJson: row.resultJson,
  };

  if (action === "release_undispatched") {
    if (row.providerDispatchedAt != null) fail(409, "رزرو ارسال‌شده با release_undispatched آزاد نمی‌شود");
    const ok = await releaseBudgetReservation(deps, idempotencyKey, row.leaseToken);
    if (!ok) fail(409, "آزادسازی رزرو انجام نشد");
    await audit(deps.db, {
      actorId,
      action: "budget_settle_release_undispatched",
      entity: "budget_reservation",
      entityId: idempotencyKey,
      before,
      after: { status: "released" },
    });
    return { ok: true, status: "released" };
  }

  if (action === "settle_known_cost") {
    if (row.providerDispatchedAt == null) fail(409, "تسویه هزینه فقط پس از dispatch مجاز است");
    const stored = row.resultJson as { spentUsd?: number; chargeProof?: string } | null;
    const spent = stored?.spentUsd;
    if (spent == null || typeof spent !== "number" || !Number.isFinite(spent)) {
      fail(409, "result_json هزینهٔ قطعی ندارد؛ تسویه خودکار ممکن نیست");
    }
    const ok = await finalizeBudgetReservation(deps, idempotencyKey, spent, row.leaseToken, stored);
    if (!ok) fail(409, "تسویه رزرو انجام نشد");
    await audit(deps.db, {
      actorId,
      action: "budget_settle_known_cost",
      entity: "budget_reservation",
      entityId: idempotencyKey,
      before,
      after: { status: "completed", spentUsd: spent },
    });
    return { ok: true, status: "completed" };
  }

  fail(400, "عمل تعیین تکلیف نامعتبر است");
}

export async function sumInProgressReservationUsd(deps: AppDeps, scopePrefix: string): Promise<number> {
  const rows = await deps.db.execute<{ sum: string }>(sql`
    select coalesce(sum(reserved_usd::numeric), 0)::text as sum
    from budget_reservations
    where status = 'in_progress'
      and scope like ${scopePrefix + "%"}
  `);
  return Number(rows[0]?.sum ?? 0);
}