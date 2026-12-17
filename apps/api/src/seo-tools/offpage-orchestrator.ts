import {
  deriveOffpageScanStatusFromProviders,
  offpageCoverageIsMateriallyIncomplete,
  mergeOffpageProviderRuns,
  offpageAuthorityProvidersNeedingRetry,
  scoreExternalCompositeFromSeoFacts,
  stampOffpageAnalysisMeta,
  type OffpageProviderId,
  type OffpageProviderRuns,
  type SeoFacts,
  type SeoToolRegistryState,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { runAuthorityProvidersBatch, type AuthorityBatchMetrics, type DomainAuthorityPatch } from "./offpage-authority-batch";
import { shouldRunOpsBulk } from "./offpage-enrich";
import { analyzeStoredOffpage, checkSeoActivity, type SeoActivityMeta, type SeoCheck } from "../scoring/seo";

export type OffpageAnalysisMode = "full" | "stored_evidence" | "authority_retry" | "authority_only";

export type RunCandidateOffpageOpts = {
  domain: string;
  name: string;
  existing?: SeoFacts | null;
  registry: SeoToolRegistryState;
  signal?: AbortSignal;
  jobId?: number;
  requestId?: number;
  mode: OffpageAnalysisMode;
  phase5?: boolean;
  deep?: boolean;
  refresh?: boolean;
  deferAuthorityBatch?: boolean;
  purpose?: SeoActivityMeta["purpose"];
  reviewKey?: string;
};

export type OffpageOrchestratorResult = {
  facts: SeoFacts;
  check?: SeoCheck;
  metrics?: AuthorityBatchMetrics;
};

function normDomain(d: string) {
  return d.toLowerCase().replace(/^www\./, "");
}

export function rescoreOffpageFacts(base: SeoFacts, providerPatch?: OffpageProviderRuns): SeoFacts {
  const mergedProviders = mergeOffpageProviderRuns(
    base.offpageProviders as OffpageProviderRuns | undefined,
    providerPatch,
  );
  const composite = scoreExternalCompositeFromSeoFacts({ ...base, offpageProviders: mergedProviders });
  return stampOffpageAnalysisMeta({ ...base, offpageCompositeScore: composite }, mergedProviders);
}

export async function runAuthorityOrchestrator(
  deps: AppDeps,
  domains: string[],
  registry: SeoToolRegistryState,
  signal: undefined | AbortSignal,
  opts: {
    phase5?: boolean;
    jobId?: number | null;
    skipOps?: boolean;
    onlyProviders?: OffpageProviderId[];
    preserveByDomain?: Map<string, OffpageProviderRuns>;
  } = {},
): Promise<{ byDomain: Map<string, DomainAuthorityPatch>; metrics: AuthorityBatchMetrics }> {
  return runAuthorityProvidersBatch(deps, domains, registry, signal, {
    phase5: opts.phase5,
    jobId: opts.jobId,
    skipOps: opts.skipOps,
    onlyProviders: opts.onlyProviders,
    preserveByDomain: opts.preserveByDomain,
  });
}

export function mergeAuthorityIntoFacts(existing: SeoFacts, auth: DomainAuthorityPatch): SeoFacts {
  const mergedProviders = mergeOffpageProviderRuns(
    existing.offpageProviders as OffpageProviderRuns | undefined,
    auth.providers,
  );
  return rescoreOffpageFacts(
    {
      ...existing,
      ...auth.patch,
      opr: auth.patch.opr ?? existing.opr ?? null,
      ahrefsDr: auth.patch.ahrefsDr ?? existing.ahrefsDr ?? null,
      opsProfileScore: auth.patch.opsProfileScore ?? existing.opsProfileScore ?? null,
    },
    mergedProviders,
  );
}

/** تحلیل یکپارچه off-page برای enrichment / دستی / retry — مسیر واحد. */
export async function runCandidateOffpageAnalysis(
  deps: AppDeps,
  opts: RunCandidateOffpageOpts,
): Promise<OffpageOrchestratorResult> {
  const domain = normDomain(opts.domain);
  if (opts.mode === "full") {
    const check = await checkSeoActivity(deps, domain, opts.name, opts.signal, opts.phase5 ?? true, {
      jobId: opts.jobId,
      requestId: opts.requestId,
      registry: opts.registry,
      purpose: opts.purpose,
      deep: opts.deep,
      refresh: opts.refresh,
      reviewKey: opts.reviewKey,
      deferAuthorityBatch: opts.deferAuthorityBatch,
    });
    if (check.status === "ok" && check.facts) {
      return { facts: check.facts, check };
    }
    throw new Error(check.reason ?? "تحلیل off-page ناموفق بود");
  }

  if (opts.mode === "stored_evidence") {
    const facts = await analyzeStoredOffpage(deps, domain, opts.existing, opts.registry, opts.signal, opts.jobId);
    return { facts };
  }

  const existing = opts.existing ?? {};
  const retryIds = offpageAuthorityProvidersNeedingRetry(existing.offpageProviders as OffpageProviderRuns | undefined);
  if (opts.mode === "authority_retry" && !retryIds.length) {
    return { facts: rescoreOffpageFacts(existing) };
  }
  const onlyProviders = opts.mode === "authority_only"
    ? undefined
    : (retryIds.length ? retryIds : undefined);
  const preserve = new Map<string, OffpageProviderRuns>();
  preserve.set(domain, (existing.offpageProviders ?? {}) as OffpageProviderRuns);
  const { byDomain, metrics } = await runAuthorityOrchestrator(deps, [domain], opts.registry, opts.signal, {
    phase5: opts.phase5 ?? true,
    jobId: opts.jobId,
    onlyProviders,
    preserveByDomain: preserve,
  });
  const auth = byDomain.get(domain) ?? { patch: {}, providers: {} };
  const facts = mergeAuthorityIntoFacts(existing, auth);
  return { facts, metrics };
}

export async function enrichDomainsThroughOrchestrator(
  deps: AppDeps,
  domains: string[],
  apply: (domain: string, facts: SeoFacts) => void,
  registry: SeoToolRegistryState,
  signal?: AbortSignal,
  opts: { phase5?: boolean; skipOps?: boolean; jobId?: number | null } = {},
): Promise<{ metrics: AuthorityBatchMetrics }> {
  const keys = [...new Set(domains.map(normDomain).filter(Boolean))];
  const wantOps = await shouldRunOpsBulk(deps, registry, opts.phase5);
  const { byDomain, metrics } = await runAuthorityOrchestrator(deps, keys, registry, signal, {
    ...opts,
    skipOps: opts.skipOps ?? !wantOps,
  });
  for (const d of keys) {
    const row = byDomain.get(d);
    if (!row) continue;
    const facts = rescoreOffpageFacts({ offpageProviders: row.providers } as SeoFacts, row.providers);
    apply(d, { ...row.patch, ...facts });
  }
  return { metrics };
}

export function scanStatusAfterOffpageMerge(
  facts: SeoFacts,
  previousScan?: SeoFacts["scan"],
): SeoFacts["scan"] | undefined {
  const derived = deriveOffpageScanStatusFromProviders(
    facts.offpageProviders as OffpageProviderRuns | undefined,
    offpageCoverageIsMateriallyIncomplete(facts.coverage),
  );
  if (!derived || !previousScan) return previousScan;
  return { ...previousScan, status: derived, reason: facts.offpageCoverageNote ?? previousScan.reason };
}