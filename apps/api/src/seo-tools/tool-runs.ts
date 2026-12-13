import { desc, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { seoToolRuns } from "../db/schema";

export async function logSeoToolRun(
  deps: AppDeps,
  row: {
    toolId: string;
    domain?: string | null;
    status: "ok" | "error" | "skipped";
    httpStatus?: number | null;
    errorCode?: string | null;
    message?: string | null;
    durationMs?: number | null;
  },
) {
  try {
    await deps.db.insert(seoToolRuns).values({
      toolId: row.toolId,
      domain: row.domain ?? null,
      status: row.status,
      httpStatus: row.httpStatus ?? null,
      errorCode: row.errorCode ?? null,
      message: row.message?.slice(0, 500) ?? null,
      durationMs: row.durationMs ?? null,
    });
  } catch {
    /* optional telemetry */
  }
}

export async function lastSeoToolRunsByTool(deps: AppDeps, toolIds: string[]) {
  const out = new Map<string, { okAt: string | null; errAt: string | null; errMessage: string | null }>();
  try {
    for (const id of toolIds) {
      const [okRow] = await deps.db
        .select({ at: seoToolRuns.at, message: seoToolRuns.message })
        .from(seoToolRuns)
        .where(sql`${seoToolRuns.toolId} = ${id} AND ${seoToolRuns.status} = 'ok'`)
        .orderBy(desc(seoToolRuns.at))
        .limit(1);
      const [errRow] = await deps.db
        .select({ at: seoToolRuns.at, message: seoToolRuns.message })
        .from(seoToolRuns)
        .where(sql`${seoToolRuns.toolId} = ${id} AND ${seoToolRuns.status} = 'error'`)
        .orderBy(desc(seoToolRuns.at))
        .limit(1);
      out.set(id, {
        okAt: okRow?.at?.toISOString() ?? null,
        errAt: errRow?.at?.toISOString() ?? null,
        errMessage: errRow?.message ?? null,
      });
    }
  } catch {
    for (const id of toolIds) {
      out.set(id, { okAt: null, errAt: null, errMessage: null });
    }
  }
  return out;
}