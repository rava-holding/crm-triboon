import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";
import type { DiscoveryAnalysisExecution } from "@triboon/shared";

/** Master Plan v3.2 — موتور تطبیقی سریع؛ خاموش با `DISCOVERY_PIPELINE_V2=0` */
export async function isDiscoveryPipelineV2(deps: AppDeps): Promise<boolean> {
  const env = process.env.DISCOVERY_PIPELINE_V2;
  if (env === "0" || env === "false") return false;
  if (env === "1" || env === "true") return true;
  try {
    return (await readSetting(deps.db, "discovery.pipelineV2")) === true;
  } catch {
    return false;
  }
}

/** سقف استخر تحلیل متناسب با سهمیه؛ بدون کف ثابت ۱۰ برای درخواست‌های کوچک. */
export function preScoreCapV2(maxResults: number): number {
  const hard = maxResults > 30 ? 60 : 40;
  const scaled = Math.ceil(maxResults * 1.65);
  return Math.min(hard, Math.max(maxResults, scaled));
}

export function effectivePreScoreCapV2(
  maxResults: number,
  gap: number,
  freshPool: number,
  acceptanceRate: number | null,
): number {
  const hard = preScoreCapV2(maxResults);
  if (freshPool <= 0) return 0;
  if (gap <= 0) return Math.min(hard, freshPool, maxResults);
  const rate = acceptanceRate != null && acceptanceRate > 0.05 ? acceptanceRate : 0.28;
  const needed = Math.ceil(gap / rate) + Math.min(6, gap);
  const floor = Math.min(maxResults, hard);
  return Math.min(hard, freshPool, Math.max(needed, floor));
}

/** تخمین دامنهٔ تازهٔ گوگل کافی است؛ AI Search برای تکمیل سهمیه لازم نیست. */
export function shouldSkipAiSearchForQuota(opts: {
  saveTarget: number;
  googleTaskOk: boolean;
  googleUniqueDomains: number;
}): boolean {
  if (opts.saveTarget <= 0 || !opts.googleTaskOk) return false;
  const need = Math.ceil(opts.saveTarget * 1.35);
  return opts.googleUniqueDomains >= need;
}

/** سقف زمان کل امتیازدهی هوشمند (چند batch پشت‌سرهم). */
export function discoveryScoreWallMs(maxResults: number): number {
  return Math.min(90_000, Math.max(24_000, maxResults * 7_000));
}

/** تا فعال‌سازی مسیر پولی امن، شاخه‌های پولی سئو (گوگل، برند، Off-page تطبیقی) بسته می‌مانند. OPS و لینک شکسته رایگان‌اند. */
export function analysisExecutionClampPaidSeo(exec: DiscoveryAnalysisExecution | undefined): DiscoveryAnalysisExecution | undefined {
  if (!exec) return exec;
  if (exec.mode !== "professional") return exec;
  return {
    ...exec,
    googleKeywordMax: 0,
    brandMentionCheck: false,
    offpagePhase5: false,
    offpageInitialQueries: 0,
    offpageAdaptiveExtra: 0,
  };
}

export function siteFetchEnabled(
  pipelineV2: boolean,
  exec: DiscoveryAnalysisExecution | undefined,
  needsSiteText: boolean,
): boolean {
  if (!needsSiteText) return false;
  if (!pipelineV2) return true;
  return !!exec?.fetchSites;
}