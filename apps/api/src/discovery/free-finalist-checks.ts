import type { DiscoveryAnalysisExecution, SeoInsightTrackId, SeoInsightTrackProgress } from "@triboon/shared";
import type { AppDeps } from "../context";
import { refreshBrokenLinkCheckForDomain } from "../scoring/seo-broken-links-service";
import { refreshOpenPageScoreForDomain } from "../scoring/seo-open-page-score-service";
import type { Ranked } from "../scoring/rank";

const DEADLINE_MS = 45_000;
const CONCURRENCY = 2;

export type FreeCheckPatch = {
  openPageScoreSummary?: { status: string | null; score: number | null; referringDomains: number | null; note: string | null };
  brokenLinkSummary?: { checked: number; confirmedBroken: number; temporary: number; healthy: number; note: string | null };
};

/**
 * OPS و لینک شکسته فقط برای فینالیست‌های ذخیره‌شده.
 * مهلت کوتاه است تا یک دامنه یا سقف نرخ، ذخیرهٔ نتایج را نگه ندارد.
 * دامنه‌هایی که در مهلت جا نشدند در پس‌زمینه با همان محدودیت نرخ ادامه می‌یابند و دوباره اعزام نمی‌شوند.
 */
export async function runFreeFinalistChecks(
  deps: AppDeps,
  finals: Ranked[],
  exec: DiscoveryAnalysisExecution | undefined,
  signal: AbortSignal | undefined,
  onTrack?: (id: SeoInsightTrackId, patch: Partial<SeoInsightTrackProgress>) => void,
): Promise<Map<string, FreeCheckPatch>> {
  const out = new Map<string, FreeCheckPatch>();
  const wantOps = exec?.openPageScore === true;
  const wantBroken = exec?.brokenLinks === true;
  if ((!wantOps && !wantBroken) || !finals.length) return out;
  const domains = finals.map((t) => t.raw.domain).filter(Boolean);
  const deadline = Date.now() + DEADLINE_MS;

  const one = async (domain: string) => {
    const patch: FreeCheckPatch = {};
    if (wantOps) {
      try {
        const field = await refreshOpenPageScoreForDomain(deps, domain);
        const latest = field.value?.latest;
        patch.openPageScoreSummary = {
          status: field.value?.status ?? null,
          score: latest?.openpageScore ?? field.value?.aggregated.openpageScore ?? null,
          referringDomains: latest?.domainsIn ?? null,
          note: field.note ?? null,
        };
      } catch (e) {
        patch.openPageScoreSummary = { status: null, score: null, referringDomains: null, note: e instanceof Error ? e.message : "خطا" };
      }
    }
    if (wantBroken) {
      try {
        const field = await refreshBrokenLinkCheckForDomain(deps, domain);
        const probes = field.value?.probes ?? [];
        patch.brokenLinkSummary = {
          checked: field.value?.checkedCount ?? probes.length,
          confirmedBroken: field.value?.confirmedBrokenCount ?? probes.filter((p) => p.outcome === "broken").length,
          temporary: probes.filter((p) => p.outcome === "temporary_failure").length,
          healthy: probes.filter((p) => p.outcome === "healthy").length,
          note: field.note ?? null,
        };
      } catch (e) {
        patch.brokenLinkSummary = { checked: 0, confirmedBroken: 0, temporary: 0, healthy: 0, note: e instanceof Error ? e.message : "خطا" };
      }
    }
    out.set(domain, patch);
  };

  if (wantOps) onTrack?.("openPageScore", { state: "active", total: domains.length, done: 0 });
  if (wantBroken) onTrack?.("brokenLinks", { state: "active", total: domains.length, done: 0 });

  const runSlice = async (list: string[], respectDeadline: boolean) => {
    let i = 0;
    const workers = Math.min(CONCURRENCY, list.length);
    await Promise.all(Array.from({ length: workers }, async () => {
      while (i < list.length) {
        if (signal?.aborted) return;
        if (respectDeadline && Date.now() > deadline) return;
        const domain = list[i++];
        if (!domain) return;
        await one(domain);
      }
    }));
    return i;
  };

  const claimed = await runSlice(domains, true);
  const rest = domains.slice(claimed);
  if (rest.length && !signal?.aborted) {
    void runSlice(rest, false).catch(() => undefined);
  }
  const done = out.size;
  if (wantOps) onTrack?.("openPageScore", { state: done ? "done" : "skipped", done, total: domains.length, detail: rest.length ? `${rest.length} دامنه بعد از مهلت در پس‌زمینه` : undefined });
  if (wantBroken) onTrack?.("brokenLinks", { state: done ? "done" : "skipped", done, total: domains.length, detail: rest.length ? `${rest.length} دامنه بعد از مهلت در پس‌زمینه` : undefined });
  return out;
}
