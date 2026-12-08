import type { PaidBudgetPolicy } from "./paid-budget-policy";
import { estimateSearchUsd, searchTariffReady } from "./paid-budget-policy";

/** اعتبار معادل یک جست‌وجوی Reach/Exa برای سقف روزانه */
export const REACH_SEARCH_CREDIT_EQUIVALENT = 1;

/** برآورد محافظه‌کارانه Open PageRank (یک batch) وقتی تعرفهٔ جدا نداریم */
export const OPEN_PAGE_RANK_USD_FLOOR = 0.0001;

/** هر نتیجهٔ web plugin در OpenRouter — سقف محافظه‌کارانه قبل از تماس */
export const OPENROUTER_WEB_PLUGIN_USD_FLOOR = 0.002;

export type BudgetReservationScope = "daily_search" | "job_search" | "job_ai" | "open_pagerank" | "reach_search";

export interface BudgetReservationInput {
  idempotencyKey: string;
  scope: BudgetReservationScope;
  reservedUsd: number;
  credits?: number;
}

export interface BudgetReservationRow {
  idempotencyKey: string;
  scope: BudgetReservationScope;
  reservedUsd: number;
  spentUsd: number;
  status: "in_progress" | "completed" | "released";
}

/** تعرفه نامشخص = مجاز به فرض رایگان نیست */
export function conservativeSearchReserveUsd(credits: number, policy: PaidBudgetPolicy): number | null {
  const usd = estimateSearchUsd(credits, policy);
  if (usd != null) return usd;
  if (credits <= 0) return 0;
  if (!searchTariffReady(policy)) return null;
  return null;
}

export function mustReserveBeforePaidSearch(credits: number): boolean {
  return credits > 0;
}

/** وضعیت ledger برای آزمایش — بدون DB */
export class InMemoryBudgetLedger {
  private rows = new Map<string, BudgetReservationRow>();

  get(key: string): BudgetReservationRow | undefined {
    return this.rows.get(key);
  }

  reserve(input: BudgetReservationInput): "created" | "replay" {
    const existing = this.rows.get(input.idempotencyKey);
    if (existing && existing.status !== "released") return "replay";
    this.rows.set(input.idempotencyKey, {
      idempotencyKey: input.idempotencyKey,
      scope: input.scope,
      reservedUsd: input.reservedUsd,
      spentUsd: 0,
      status: "in_progress",
    });
    return "created";
  }

  finalize(idempotencyKey: string, actualUsd: number): void {
    const row = this.rows.get(idempotencyKey);
    if (!row || row.status === "released") return;
    row.spentUsd = actualUsd;
    row.status = "completed";
    row.reservedUsd = Math.max(row.reservedUsd, actualUsd);
  }

  release(idempotencyKey: string): void {
    const row = this.rows.get(idempotencyKey);
    if (!row) return;
    row.status = "released";
  }

  sumReservedUsd(scope: BudgetReservationScope, sinceMs = 0): number {
    let n = 0;
    for (const r of this.rows.values()) {
      if (r.scope !== scope || r.status === "released") continue;
      if (sinceMs > 0) continue;
      n += r.reservedUsd;
    }
    return n;
  }
}