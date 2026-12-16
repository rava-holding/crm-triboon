import type { SeoFacts, SeoToolRegistryState } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";
import { registryUsesCustomTools } from "./gates";
import { isToolEnabled } from "@triboon/shared";
import type { AuthorityBatchMetrics } from "./offpage-authority-batch";
import { enrichDomainsThroughOrchestrator } from "./offpage-orchestrator";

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

  return enrichDomainsThroughOrchestrator(deps, keys, (d, facts) => apply(d, facts), registry, signal, opts);
}