import type { SeoAnalysisReport } from "@triboon/shared";
import { isToolEnabled, type SeoToolRegistryState } from "@triboon/shared";
import type { AppDeps } from "../context";
import { fetchPageSpeedInsights } from "../integrations/google-page-speed-client";
import { fetchCruxRecord } from "../integrations/google-crux-client";
import { readSecret } from "../routes/settings";
import { logSeoToolRun } from "./tool-runs";

export type TechnicalExternalPatch = Partial<Pick<SeoAnalysisReport["technical"], "pageSpeedReady">> & {
  psiPerformance?: number | null;
  psiSeo?: number | null;
  cruxAvailable?: boolean;
};

export async function runRegistryTechnicalExternal(
  deps: AppDeps,
  registry: SeoToolRegistryState,
  pageUrl: string,
  domain: string,
  signal?: AbortSignal,
): Promise<TechnicalExternalPatch> {
  const patch: TechnicalExternalPatch = {};
  const psiOn = isToolEnabled(registry, "google_psi") || isToolEnabled(registry, "google_lighthouse");
  if (psiOn) {
    const key = await readSecret(deps, "seo.pageSpeedApiKey");
    if (key) {
      const t0 = Date.now();
      const r = await fetchPageSpeedInsights(key, pageUrl, signal);
      await logSeoToolRun(deps, {
        toolId: "google_psi",
        domain,
        status: r.ok ? "ok" : "error",
        message: r.ok ? "PSI" : r.reason,
        durationMs: Date.now() - t0,
        httpStatus: r.ok ? 200 : r.httpStatus,
      });
      if (r.ok) {
        patch.pageSpeedReady = { value: true, kind: "documented", note: "از Google PageSpeed Insights" };
        patch.psiPerformance = r.scores.performance;
        patch.psiSeo = r.scores.seo;
      }
    }
  }
  if (isToolEnabled(registry, "google_crux")) {
    const key = await readSecret(deps, "seo.cruxApiKey");
    if (key) {
      const t0 = Date.now();
      const r = await fetchCruxRecord(key, domain, signal);
      await logSeoToolRun(deps, {
        toolId: "google_crux",
        domain,
        status: r.ok ? "ok" : "error",
        message: r.ok ? (r.hasData ? "CrUX" : "بدون دادهٔ میدانی") : r.reason,
        durationMs: Date.now() - t0,
        httpStatus: r.ok ? 200 : r.httpStatus,
      });
      if (r.ok) patch.cruxAvailable = r.hasData;
    }
  }
  return patch;
}