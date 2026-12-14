import type { SeoFacts, SeoToolRegistryState } from "@triboon/shared";
import type { AppDeps } from "../context";
import { fetchAhrefsDomainRatings } from "../integrations/ahrefs-dr-client";
import { fetchOpsBulk } from "../integrations/open-page-score-client";
import { readSecret, readSetting } from "../routes/settings";
import { logSeoToolRun } from "./tool-runs";
import { registryUsesCustomTools, shouldRunAhrefsDr } from "./gates";
import { isToolEnabled } from "@triboon/shared";

export async function shouldRunOpsBulk(deps: AppDeps, registry: SeoToolRegistryState, phase5?: boolean): Promise<boolean> {
  if (registryUsesCustomTools(registry)) return isToolEnabled(registry, "openpagescore");
  if (phase5) return true;
  return (await readSetting(deps.db, "seo.openPageScoreEnabled")) === true;
}

function normDomain(d: string) {
  return d.toLowerCase().replace(/^www\./, "");
}

export async function enrichSeoFactsOffpageBatch(
  deps: AppDeps,
  domains: string[],
  apply: (domain: string, patch: Partial<SeoFacts>) => void,
  registry: SeoToolRegistryState,
  signal?: AbortSignal,
  opts: { phase5?: boolean; skipOps?: boolean } = {},
): Promise<void> {
  const keys = [...new Set(domains.map((d) => normDomain(d)).filter(Boolean))];
  if (!keys.length) return;

  if (shouldRunAhrefsDr(registry)) {
    const apiKey = await readSecret(deps, "seo.ahrefsApiKey");
    if (apiKey) {
      const t0 = Date.now();
      const r = await fetchAhrefsDomainRatings(apiKey, keys, registry.ahrefsDrVersion, signal);
      await logSeoToolRun(deps, {
        toolId: "ahrefs_dr",
        status: r.ok ? "ok" : "error",
        message: r.ok ? `DR برای ${keys.length} دامنه` : r.reason,
        durationMs: Date.now() - t0,
        httpStatus: r.ok ? 200 : r.httpStatus,
        errorCode: r.ok ? null : "ahrefs_dr",
      });
      if (r.ok) {
        for (const d of keys) {
          const dr = r.ratings.get(d);
          if (dr != null) apply(d, { ahrefsDr: dr });
        }
      }
    }
  }

  if (!opts.skipOps && await shouldRunOpsBulk(deps, registry, opts.phase5)) {
    const t0 = Date.now();
    const bulk = await fetchOpsBulk(keys);
    const ok = bulk.ok === true;
    await logSeoToolRun(deps, {
      toolId: "openpagescore",
      status: ok ? "ok" : "error",
      message: ok ? `OPS bulk ${keys.length} دامنه` : bulk.reason ?? "bulk ناموفق",
      durationMs: Date.now() - t0,
      httpStatus: ok ? 200 : "status" in bulk ? bulk.status : null,
      errorCode: ok ? null : "ops_bulk",
    });
    if (ok && bulk.ok) {
      for (const row of bulk.data.results) {
        const d = normDomain(row.domain ?? row.query);
        if (row.status === "ok" && typeof row.openpage_score === "number") {
          apply(d, { opsProfileScore: row.openpage_score });
        }
      }
    }
  }

}