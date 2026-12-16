import type { SeoAnalysisInternal, SeoField } from "./seo-analysis";
import type { SeoMultiPageAudit } from "./seo-multipage-audit";

export const ONPAGE_TOOL_IDS = [
  "safe_fetch",
  "triboon_onpage",
  "cheerio_parse",
  "crawlee_crawl",
  "playwright_render",
] as const;

export type OnPageToolId = (typeof ONPAGE_TOOL_IDS)[number];

export type OnPageToolState =
  | "pending"
  | "running"
  | "completed"
  | "partial"
  | "failed"
  | "skipped"
  | "retry_pending";

export interface OnPageToolRun {
  state: OnPageToolState;
  at?: string;
  durationMs?: number;
  message?: string;
  cached?: boolean;
  retryCount?: number;
  errorCode?: string | null;
  lastSuccessAt?: string;
}

export type OnPageProviderRuns = Partial<Record<OnPageToolId, OnPageToolRun>>;

export function emptyOnPageProviderRuns(): OnPageProviderRuns {
  return {};
}

/** شکست بعد از موفقیت دادهٔ تجمیع‌شده را پاک نمی‌کند */
export function mergeOnPageProviderRuns(
  base: OnPageProviderRuns | undefined,
  patch: OnPageProviderRuns | undefined,
): OnPageProviderRuns {
  if (!base && !patch) return {};
  const out: OnPageProviderRuns = { ...(base ?? {}) };
  for (const id of ONPAGE_TOOL_IDS) {
    const next = patch?.[id];
    if (!next) continue;
    const prev = out[id];
    if (prev?.state === "completed" && (next.state === "failed" || next.state === "partial")) {
      out[id] = {
        ...prev,
        retryCount: Math.max(prev.retryCount ?? 0, next.retryCount ?? 0),
        message: next.message ?? prev.message,
        errorCode: next.errorCode ?? prev.errorCode,
      };
      continue;
    }
    out[id] = {
      ...prev,
      ...next,
      retryCount: next.retryCount ?? prev?.retryCount,
      lastSuccessAt:
        next.lastSuccessAt
        ?? prev?.lastSuccessAt
        ?? (next.state === "completed" ? next.at : prev?.lastSuccessAt),
    };
  }
  return out;
}

export interface OnPageIndexability {
  /** از meta robots / X-Robots-Tag در HTML */
  metaNoindex: boolean | null;
  metaNofollow: boolean | null;
  /** تفسیر کلی برای گزارش */
  likelyIndexable: boolean | null;
  note?: string;
}

export interface OnPageDomSignals {
  elementCount: number | null;
  scriptCount: number | null;
  linkCount: number | null;
  imgCount: number | null;
  hasMainLandmark: boolean | null;
  renderedHtmlUsed: boolean;
  staticHtmlBytes: number;
  analyzedHtmlBytes: number;
}

export interface OnPageLinkSample {
  url: string;
  outcome: "healthy" | "broken" | "temporary" | "skipped";
  httpStatus: number | null;
}

export interface OnPageEnhancePayload {
  observedAt: string;
  indexability: OnPageIndexability;
  dom: OnPageDomSignals;
  /** نمونهٔ سبک لینک داخلی (بدون جایگزینی enrichment لینک شکسته) */
  internalLinkSamples?: OnPageLinkSample[];
}

export interface OnPageScoreDetail {
  score: number | null;
  coverage: number;
  confidence: number;
  note?: string;
}

export interface OnPageOrchestratorSnapshot {
  providers: OnPageProviderRuns;
  enhance?: OnPageEnhancePayload;
  scoreDetail?: OnPageScoreDetail;
  internal: SeoAnalysisInternal;
  multiPage: SeoField<SeoMultiPageAudit | null>;
}