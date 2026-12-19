import { editorialHost, normalizeDomain } from "@triboon/shared";
import type { AppDeps } from "../context";

// Return search queries only. Graph edges never become verified evidence.
export async function publisherLeads(deps: AppDeps, domain: string, signal?: AbortSignal): Promise<string[]> {
  const { loadOpenPageScoreFields } = await import("./seo-open-page-score-service");
  const fields = await loadOpenPageScoreFields(deps, [domain]);
  const stored = fields.values().next().value?.value;
  let rows: unknown[] = stored?.referringDomains.samples ?? [];
  if (!rows.length) {
    const { fetchOpsLinks } = await import("../integrations/open-page-score-client");
    const rate = await import("../integrations/open-page-score-rate-limit");
    if (signal?.aborted || !rate.openPageScoreRateLimitCheck().allowed) return [];
    rate.recordOpenPageScoreRequest();
    const res = await fetchOpsLinks(domain, (url, init) => fetch(url, {
      ...init, signal: signal && init?.signal ? AbortSignal.any([signal, init.signal]) : signal ?? init?.signal,
    }));
    if (!res.ok) {
      if (res.status === 429) rate.recordOpenPageScore429(res.retryAfterSec);
      return [];
    }
    if (Array.isArray(res.data.domains)) rows = res.data.domains;
  }
  const queries = new Set<string>();
  for (const row of rows) {
    const raw = (row as { domain?: unknown } | null)?.domain;
    const host = typeof raw === "string" ? normalizeDomain(raw) : null;
    if (!host || host.length + domain.length > 170 || !editorialHost("https://" + host + "/", domain)) continue;
    queries.add("site:" + host + " " + domain);
    if (queries.size === 2) break;
  }
  return [...queries];
}
