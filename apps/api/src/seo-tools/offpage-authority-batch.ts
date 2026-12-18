import { slowOffpage } from "../discovery/offpage-capacity";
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
const MAX_TRANSIENT_RETRIES = 2;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function isTransientMessage(msg: string): boolean {
  return /429|timeout|fetch failed|503|502|500|network|موقتاً|rate/i.test(msg);
}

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
    onlyProviders?: OffpageProviderId[];
    preserveByDomain?: Map<string, OffpageProviderRuns>;
  } = {},
): Promise<{ byDomain: Map<string, DomainAuthorityPatch>; metrics: AuthorityBatchMetrics }> {
  const keys = [...new Set(rawDomains.map((d) => normDomain(d)).filter(Boolean))];
  const byDomain = new Map<string, DomainAuthorityPatch>();
  for (const d of keys) {
    const preserved = opts.preserveByDomain?.get(d);
    byDomain.set(d, { patch: {}, providers: preserved ? { ...preserved } : {} });
  }
  const wantProvider = (id: OffpageProviderId) => !opts.onlyProviders?.length || opts.onlyProviders.includes(id);
  const preservedCompleted = (d: string, id: OffpageProviderId) =>
    opts.preserveByDomain?.get(d)?.[id]?.state === "completed";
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
    if (!wantProvider("open_pagerank")) return;
    for (const d of keys) {
      if (preservedCompleted(d, "open_pagerank")) continue;
    }
    if (!runOpr) {
      for (const d of keys) {
        if (preservedCompleted(d, "open_pagerank")) continue;
        byDomain.get(d)!.providers.open_pagerank = skippedRun("در رجیستری یا بدون کلید");
      }
      return;
    }
    const t0 = Date.now();
    let httpRequests = 0;
    const scores = new Map<string, number>();
    try {
      for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
        try {
          for (let i = 0; i < oprDomains.length; i += OPR_BATCH) {
            const chunk = oprDomains.slice(i, i + OPR_BATCH);
            httpRequests++;
            const chunkScores = await openPageRankGated(deps, chunk, signal, opts.jobId);
            for (const [dom, score] of chunkScores) scores.set(dom, score);
          }
          break;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (signal?.aborted || /429|rate limit/i.test(msg) || attempt >= MAX_TRANSIENT_RETRIES || !isTransientMessage(msg)) throw e;
          await sleep(400 * (attempt + 1));
        }
      }
      metrics.oprHttpRequests += httpRequests;
      for (const d of keys) {
        if (preservedCompleted(d, "open_pagerank")) continue;
        const patch = byDomain.get(d)!;
        const v = scores.get(d);
        if (v != null) patch.patch.opr = v;
        patch.providers.open_pagerank = stampRun(v != null ? "completed" : "partial", t0, {
          httpRequests,
          errorCode: v == null ? "no_data" : undefined,
          message: v != null ? `OPR ${v}` : "بدون نمره در پاسخ",
          lastSuccessAt: v != null ? new Date().toISOString() : undefined,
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
        if (preservedCompleted(d, "open_pagerank")) continue;
        const prev = byDomain.get(d)!.providers.open_pagerank;
        byDomain.get(d)!.providers.open_pagerank = stampRun(isTransientMessage(msg) ? "retry_pending" : "failed", t0, {
          httpRequests,
          message: msg,
          retryCount: (prev?.retryCount ?? 0) + 1,
          errorCode: "open_pagerank",
        });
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
    if (!wantProvider("ahrefs_dr")) return;
    if (!runAhrefs) {
      for (const d of keys) {
        if (preservedCompleted(d, "ahrefs_dr")) continue;
        byDomain.get(d)!.providers.ahrefs_dr = skippedRun("در رجیستری یا بدون کلید");
      }
      return;
    }
    const apiKey = (await readSecret(deps, "seo.ahrefsApiKey"))!;
    const t0 = Date.now();
    try {
      metrics.ahrefsHttpRequests = 1;
      const fetchRatings = () => fetchAhrefsDomainRatings(apiKey, keys, registry.ahrefsDrVersion, signal);
      let r = await fetchRatings();
      if (!r.ok && r.transient && r.httpStatus !== 429 && !signal?.aborted) {
        await sleep(600);
        if (!signal?.aborted) {
          metrics.ahrefsHttpRequests++;
          r = await fetchRatings();
        }
      }
      if (!r.ok && r.httpStatus === 429) slowOffpage(deps);
      await logSeoToolRun(deps, {
        toolId: "ahrefs_dr",
        status: r.ok ? "ok" : "error",
        message: r.ok ? `DR برای ${keys.length} دامنه` : r.reason,
        durationMs: Date.now() - t0,
        httpStatus: r.ok ? 200 : r.httpStatus,
        errorCode: r.ok ? null : "ahrefs_dr",
      });
      for (const d of keys) {
        if (preservedCompleted(d, "ahrefs_dr")) continue;
        const patch = byDomain.get(d)!;
        if (r.ok) {
          const dr = r.ratings.get(d);
          if (dr != null) patch.patch.ahrefsDr = dr;
          patch.providers.ahrefs_dr = stampRun(dr != null ? "completed" : "partial", t0, {
            httpRequests: metrics.ahrefsHttpRequests,
            errorCode: dr == null ? "no_data" : undefined,
            message: dr != null ? `DR ${dr}` : "بدون DR در پاسخ",
            lastSuccessAt: dr != null ? new Date().toISOString() : undefined,
          });
        } else {
          patch.providers.ahrefs_dr = stampRun(r.transient ? "retry_pending" : "failed", t0, {
            httpRequests: metrics.ahrefsHttpRequests,
            message: r.reason,
            retryCount: (patch.providers.ahrefs_dr?.retryCount ?? 0) + 1,
            errorCode: "ahrefs_dr",
          });
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      metrics.ahrefsHttpRequests = 1;
      for (const d of keys) {
        if (preservedCompleted(d, "ahrefs_dr")) continue;
        byDomain.get(d)!.providers.ahrefs_dr = stampRun(isTransientMessage(msg) ? "retry_pending" : "failed", t0, {
          httpRequests: metrics.ahrefsHttpRequests,
          message: msg,
          errorCode: "ahrefs_dr",
        });
      }
    }
  };

  const opsTask = async (): Promise<void> => {
    if (!wantProvider("openpagescore")) return;
    if (!runOps) {
      for (const d of keys) {
        if (preservedCompleted(d, "openpagescore")) continue;
        byDomain.get(d)!.providers.openpagescore = skippedRun("در رجیستری خاموش");
      }
      return;
    }
    const t0 = Date.now();
    let httpRequests = 0;
    try {
      const fetchedAt = new Date().toISOString();
      for (let i = 0; i < keys.length; i += OPS_BATCH) {
        const chunk = keys.slice(i, i + OPS_BATCH);
        httpRequests++;
        let bulk = await fetchOpsBulk(chunk, opts.fetchImpl);
        if (!bulk.ok && bulk.transient && bulk.status !== 429 && !signal?.aborted) {
          await sleep(600);
          if (!signal?.aborted) {
            httpRequests++;
            bulk = await fetchOpsBulk(chunk, opts.fetchImpl);
          }
        }
        if (!bulk.ok) {
          if (bulk.status === 429) slowOffpage(deps);
          for (const d of chunk) {
            byDomain.get(d)!.providers.openpagescore = stampRun(
              bulk.transient ? "retry_pending" : "failed",
              t0,
              { httpRequests, message: "reason" in bulk ? bulk.reason : "bulk ناموفق" },
            );
          }
          continue;
        }
        for (const row of bulk.data.results) {
          const d = normDomain(row.query || row.domain || "");
          const patch = byDomain.get(d);
          if (!patch) continue;
          if (row.status === "ok" && typeof row.openpage_score === "number" && row.openpage_score >= 0 && row.openpage_score <= 100) {
            patch.patch.opsProfileScore = row.openpage_score;
            const payload = buildOpsPayloadFromBulkRow(d, fetchedAt, row, bulk.data.release ?? null);
            await persistOpsPayload(deps, d, payload).catch(() => undefined);
          }
          patch.providers.openpagescore = stampRun(
            patch.patch.opsProfileScore != null ? "completed" : "partial",
            t0,
            { httpRequests, errorCode: row.status === "not_found" ? "no_data" : undefined, message: row.status === "ok" ? `OPS ${row.openpage_score ?? "—"}` : row.status },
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
      const errors = keys.filter(d => {
        const run = byDomain.get(d)?.providers.openpagescore;
        return run?.state !== "completed" && run?.errorCode !== "no_data";
      }).length;
      await logSeoToolRun(deps, {
        toolId: "openpagescore",
        status: errors ? "error" : "ok",
        message: `OPS bulk ${keys.length} دامنه · ${errors} خطا`,
        durationMs: Date.now() - t0,
        httpStatus: errors ? null : 200,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      metrics.opsHttpRequests += httpRequests || 1;
      for (const d of keys) {
        if (!byDomain.get(d)!.providers.openpagescore) {
          byDomain.get(d)!.providers.openpagescore = stampRun(isTransientMessage(msg) ? "retry_pending" : "failed", t0, { httpRequests, message: msg });
        }
      }
    }
  };

  await Promise.allSettled([oprTask(), ahrefsTask(), opsTask()]);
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