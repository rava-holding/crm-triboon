import {
  buildOpsPayloadFromBulkRow,
  type OffpageProviderId,
  type OffpageProviderRun,
  type OffpageProviderRuns,
  type SeoFacts,
  type SeoToolRegistryState,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { openPageRankGated } from "../discovery/open-pagerank-gated";
import { fetchAhrefsDomainRatings } from "../integrations/ahrefs-dr-client";
import { fetchOpsBulk, type OpsFetchLike } from "../integrations/open-page-score-client";
import { readSecret } from "../routes/settings";
import { shouldRunAhrefsDr, shouldRunOpenPageRank } from "./gates";
import { shouldRunOpsBulk } from "./offpage-enrich";
import { logSeoToolRun } from "./tool-runs";
import { persistOpsPayload } from "../scoring/seo-open-page-score-service";

const OPR_BATCH = 100;
const OPS_BATCH = 200;

export type AuthorityBatchMetrics = {
  wallMs: number;
  oprHttpRequests: number;
  ahrefsHttpRequests: number;
  opsHttpRequests: number;
};

function normDomain(d: string) {
  return d.toLowerCase().replace(/^www\./, "");
}

function stampRun(
  state: OffpageProviderRun["state"],
  t0: number,
  extra: Partial<OffpageProviderRun> = {},
): OffpageProviderRun {
  return {
    state,
    at: new Date().toISOString(),
    durationMs: Date.now() - t0,
    ...extra,
  };
}

function skippedRun(reason: string): OffpageProviderRun {
  return { state: "skipped", at: new Date().toISOString(), message: reason };
}

export type DomainAuthorityPatch = {
  patch: Partial<SeoFacts>;
  providers: OffpageProviderRuns;
};

/**
 * OPR، Ahrefs و OPS را برای یک یا چند دامنه **موازی** می‌گیرد.
 * شکست یک سرویس بقیه را متوقف نمی‌کند.
 */
export async function runAuthorityProvidersBatch(
  deps: AppDeps,
  rawDomains: string[],
  registry: SeoToolRegistryState,
  signal?: AbortSignal,
  opts: {
    jobId?: number | null;
    phase5?: boolean;
    skipOps?: boolean;
    extraOprDomains?: string[];
    fetchImpl?: OpsFetchLike;
  } = {},
): Promise<{ byDomain: Map<string, DomainAuthorityPatch>; metrics: AuthorityBatchMetrics }> {
  const keys = [...new Set(rawDomains.map((d) => normDomain(d)).filter(Boolean))];
  const byDomain = new Map<string, DomainAuthorityPatch>();
  for (const d of keys) {
    byDomain.set(d, { patch: {}, providers: {} });
  }
  const metrics: AuthorityBatchMetrics = {
    wallMs: 0,
    oprHttpRequests: 0,
    ahrefsHttpRequests: 0,
    opsHttpRequests: 0,
  };
  if (!keys.length) return { byDomain, metrics };

  const batchT0 = Date.now();
  const runOpr = shouldRunOpenPageRank(registry) && !!(await readSecret(deps, "seo.openPageRankKey"));
  const runAhrefs = shouldRunAhrefsDr(registry) && !!(await readSecret(deps, "seo.ahrefsApiKey"));
  const runOps = !opts.skipOps && (await shouldRunOpsBulk(deps, registry, opts.phase5));

  const oprDomains = [...new Set([...keys, ...(opts.extraOprDomains ?? []).map(normDomain).filter(Boolean)])];

  const oprTask = async (): Promise<void> => {
    if (!runOpr) {
      for (const d of keys) byDomain.get(d)!.providers.open_pagerank = skippedRun("در رجیستری یا بدون کلید");
      return;
    }
    const t0 = Date.now();
    let httpRequests = 0;
    const scores = new Map<string, number>();
    try {
      for (let i = 0; i < oprDomains.length; i += OPR_BATCH) {
        const chunk = oprDomains.slice(i, i + OPR_BATCH);
        httpRequests++;
        const chunkScores = await openPageRankGated(deps, chunk, signal, opts.jobId);
        for (const [dom, score] of chunkScores) scores.set(dom, score);
      }
      metrics.oprHttpRequests += httpRequests;
      for (const d of keys) {
        const patch = byDomain.get(d)!;
        const v = scores.get(d);
        if (v != null) patch.patch.opr = v;
        patch.providers.open_pagerank = stampRun("completed", t0, {
          httpRequests,
          message: v != null ? `OPR ${v}` : "بدون نمره در پاسخ",
        });
      }
      await logSeoToolRun(deps, {
        toolId: "open_pagerank",
        status: "ok",
        message: `OPR batch ${keys.length} دامنه`,
        durationMs: Date.now() - t0,
        httpStatus: 200,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      metrics.oprHttpRequests += httpRequests || 1;
      for (const d of keys) {
        byDomain.get(d)!.providers.open_pagerank = stampRun("failed", t0, { httpRequests, message: msg });
      }
      await logSeoToolRun(deps, {
        toolId: "open_pagerank",
        status: "error",
        message: msg,
        durationMs: Date.now() - t0,
        errorCode: "open_pagerank",
      });
    }
  };

  const ahrefsTask = async (): Promise<void> => {
    if (!runAhrefs) {
      for (const d of keys) byDomain.get(d)!.providers.ahrefs_dr = skippedRun("در رجیستری یا بدون کلید");
      return;
    }
    const apiKey = (await readSecret(deps, "seo.ahrefsApiKey"))!;
    const t0 = Date.now();
    try {
      metrics.ahrefsHttpRequests = 1;
      const r = await fetchAhrefsDomainRatings(apiKey, keys, registry.ahrefsDrVersion, signal);
      await logSeoToolRun(deps, {
        toolId: "ahrefs_dr",
        status: r.ok ? "ok" : "error",
        message: r.ok ? `DR برای ${keys.length} دامنه` : r.reason,
        durationMs: Date.now() - t0,
        httpStatus: r.ok ? 200 : r.httpStatus,
        errorCode: r.ok ? null : "ahrefs_dr",
      });
      for (const d of keys) {
        const patch = byDomain.get(d)!;
        if (r.ok) {
          const dr = r.ratings.get(d);
          if (dr != null) patch.patch.ahrefsDr = dr;
          patch.providers.ahrefs_dr = stampRun("completed", t0, {
            httpRequests: 1,
            message: dr != null ? `DR ${dr}` : "بدون DR در پاسخ",
          });
        } else {
          patch.providers.ahrefs_dr = stampRun(r.transient ? "partial" : "failed", t0, {
            httpRequests: 1,
            message: r.reason,
          });
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      metrics.ahrefsHttpRequests = 1;
      for (const d of keys) {
        byDomain.get(d)!.providers.ahrefs_dr = stampRun("failed", t0, { httpRequests: 1, message: msg });
      }
    }
  };

  const opsTask = async (): Promise<void> => {
    if (!runOps) {
      for (const d of keys) byDomain.get(d)!.providers.openpagescore = skippedRun("در رجیستری خاموش");
      return;
    }
    const t0 = Date.now();
    let httpRequests = 0;
    try {
      const fetchedAt = new Date().toISOString();
      for (let i = 0; i < keys.length; i += OPS_BATCH) {
        const chunk = keys.slice(i, i + OPS_BATCH);
        httpRequests++;
        const bulk = await fetchOpsBulk(chunk, opts.fetchImpl);
        if (!bulk.ok) {
          for (const d of chunk) {
            byDomain.get(d)!.providers.openpagescore = stampRun(
              bulk.transient ? "partial" : "failed",
              t0,
              { httpRequests, message: "reason" in bulk ? bulk.reason : "bulk ناموفق" },
            );
          }
          continue;
        }
        for (const row of bulk.data.results) {
          const d = normDomain(row.domain ?? row.query);
          const patch = byDomain.get(d);
          if (!patch) continue;
          if (row.status === "ok" && typeof row.openpage_score === "number") {
            patch.patch.opsProfileScore = row.openpage_score;
            const payload = buildOpsPayloadFromBulkRow(d, fetchedAt, row, bulk.data.release ?? null);
            await persistOpsPayload(deps, d, payload).catch(() => undefined);
          }
          patch.providers.openpagescore = stampRun(
            row.status === "ok" ? "completed" : "partial",
            t0,
            { httpRequests, message: row.status === "ok" ? `OPS ${row.openpage_score ?? "—"}` : row.status },
          );
        }
        for (const d of chunk) {
          if (!byDomain.get(d)!.providers.openpagescore) {
            byDomain.get(d)!.providers.openpagescore = stampRun("partial", t0, {
              httpRequests,
              message: "بدون ردیف در پاسخ bulk",
            });
          }
        }
      }
      metrics.opsHttpRequests += httpRequests;
      await logSeoToolRun(deps, {
        toolId: "openpagescore",
        status: "ok",
        message: `OPS bulk ${keys.length} دامنه`,
        durationMs: Date.now() - t0,
        httpStatus: 200,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      metrics.opsHttpRequests += httpRequests || 1;
      for (const d of keys) {
        if (!byDomain.get(d)!.providers.openpagescore) {
          byDomain.get(d)!.providers.openpagescore = stampRun("failed", t0, { httpRequests, message: msg });
        }
      }
    }
  };

  await Promise.all([oprTask(), ahrefsTask(), opsTask()]);
  metrics.wallMs = Date.now() - batchT0;
  return { byDomain, metrics };
}

export function applyAuthorityPatchesToFacts(
  facts: SeoFacts,
  auth: DomainAuthorityPatch,
  _followedHosts: string[],
  linkingOpr?: number | null,
): SeoFacts {
  return {
    ...facts,
    ...auth.patch,
    ...(linkingOpr != null ? { linkingOpr } : {}),
    offpageProviders: {
      ...(facts.offpageProviders ?? {}),
      ...auth.providers,
    },
  };
}

export function providerIdsCompleted(runs: OffpageProviderRuns): OffpageProviderId[] {
  return (["serper_search", "open_pagerank", "ahrefs_dr", "openpagescore"] as const).filter(
    (id) => runs[id]?.state === "completed",
  );
}