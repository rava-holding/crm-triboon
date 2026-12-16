import type { SeoFacts, SeoToolRegistryState } from "@triboon/shared";
import { stampOffpageAnalysisMeta } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";
import { registryUsesCustomTools } from "./gates";
import { isToolEnabled } from "@triboon/shared";
import { runAuthorityProvidersBatch, type AuthorityBatchMetrics } from "./offpage-authority-batch";
import { scoreExternalCompositeFromSeoFacts } from "@triboon/shared";

export async function shouldRunOpsBulk(deps: AppDeps, registry: SeoToolRegistryState, phase5?: boolean): Promise<boolean> {
  if (registryUsesCustomTools(registry)) return isToolEnabled(registry, "openpagescore");
  if (phase5) return true;
  return (await readSetting(deps.db, "seo.openPageScoreEnabled")) === true;
}

function normDomain(d: string) {
  return d.toLowerCase().replace(/^www\./, "");
}

export type OffpageEnrichBatchResult = { metrics: AuthorityBatchMetrics };

export async function enrichSeoFactsOffpageBatch(
  deps: AppDeps,
  domains: string[],
  apply: (domain: string, patch: Partial<SeoFacts>) => void,
  registry: SeoToolRegistryState,
  signal?: AbortSignal,
  opts: { phase5?: boolean; skipOps?: boolean; jobId?: number | null } = {},
): Promise<OffpageEnrichBatchResult> {
  const keys = [...new Set(domains.map((d) => normDomain(d)).filter(Boolean))];
  if (!keys.length) return { metrics: { wallMs: 0, oprHttpRequests: 0, ahrefsHttpRequests: 0, opsHttpRequests: 0 } };

  const { byDomain, metrics } = await runAuthorityProvidersBatch(deps, keys, registry, signal, {
    phase5: opts.phase5,
    skipOps: opts.skipOps,
    jobId: opts.jobId,
  });

  for (const d of keys) {
    const row = byDomain.get(d);
    if (!row) continue;
    const composite = scoreExternalCompositeFromSeoFacts({
      opr: row.patch.opr ?? null,
      ahrefsDr: row.patch.ahrefsDr ?? null,
      opsProfileScore: row.patch.opsProfileScore ?? null,
    } as SeoFacts);
    const stamped = stampOffpageAnalysisMeta(
      { offpageProviders: row.providers } as SeoFacts,
      row.providers,
      undefined,
    );
    apply(d, {
      ...row.patch,
      offpageProviders: stamped.offpageProviders,
      offpageAnalyzedAt: stamped.offpageAnalyzedAt,
      offpageCompositeScore: composite,
    });
  }

  return { metrics };
}