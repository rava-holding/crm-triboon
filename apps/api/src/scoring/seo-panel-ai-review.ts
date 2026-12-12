import type { NeedContext } from "./need";
import type { RawCandidate } from "./rank";
import { aiConfig, chatJsonDetailed, queryModelOverride } from "../ai/llm";
import type { AppDeps } from "../context";
import type { DiscoveryAnalysisExecution, SeoPanelAiReview } from "@triboon/shared";
import { deriveSeoInsightsStatus, seoActivityStatusFromLegacy } from "@triboon/shared";

const SYSTEM = `You write a Persian sales/SEO brief for Iranian B2B users reviewing a supplier website for a procurement need.
Input is JSON: structured crawl metrics, backlink search results, and AI need-fit scores — not live browsing.

Rules:
- Write in clear Persian. Use JSON field checkManifest to see what WAS run vs not run.
- If backlinkSearch.status is completed_no_evidence or referringHosts is 0 after search ran, say explicitly: «جست‌وجوی بک‌لینک/رپورتاژ انجام شد؛ در نتایج این اجرا لینکی ثبت نشد» — never imply we skipped search.
- If insightsStatus is completed_no_evidence, say HTML/on-page analysis ran but documented evidence is thin (title/meta/H1), not «تحلیل نشده».
- For commercial facts (price, inventory, tour dates): only claim them if siteTextExcerpt or seoAnalysis.internal mentions them; otherwise say «در متن خزیده‌شده ذکر نشده» — not «بررسی نشده» when crawl simply had no data.
- openPageScore low means domain authority from Common Crawl is weak — explain briefly in Persian if present.
- Never invent numbers. cautions only for real gaps in evidence, not for optional checks that were off in checkManifest.

JSON only:
{"summary":"2-3 sentences","onPage":"one short paragraph","offPage":"...","needFitNote":"...","cautions":["..."]}`;

type AiReviewBody = {
  summary?: string;
  onPage?: string;
  offPage?: string;
  needFitNote?: string;
  cautions?: string[];
};

function evidencePack(
  need: NeedContext,
  raw: RawCandidate,
  exec?: DiscoveryAnalysisExecution | null,
) {
  const rep = raw.seoAnalysis;
  const ds = raw.discoveryScores;
  const aiNotes: { criterion: string; value: number; note?: string }[] = [];
  if (raw.external) {
    for (const [k, v] of Object.entries(raw.external)) {
      if (v && typeof v.value === "number") aiNotes.push({ criterion: k, value: v.value, note: v.note });
    }
  }
  const backlinkStatus = seoActivityStatusFromLegacy({
    seoActivityStatus: raw.seoActivityStatus,
    seo: raw.seo,
    seoNote: raw.seoNote,
  });
  const insightsStatus = deriveSeoInsightsStatus(raw.seoAnalysis, raw.seoAnalysisNote);
  const excerpt = raw.siteText?.replace(/\s+/g, " ").trim().slice(0, 2_400) ?? "";
  return {
    need: { title: need.title, description: need.description, brief: need.brief?.slice(0, 6), products: need.products?.slice(0, 8) },
    supplier: { name: raw.name, domain: raw.domain },
    checkManifest: {
      analysisMode: exec?.mode ?? null,
      modeLabel: exec?.modeLabel ?? null,
      multiPageOnPage: !!exec?.multiPageOnPage,
      multiPageMax: exec?.multiPageMax ?? 0,
      backlinkSearchRan: backlinkStatus !== "never_queued" && backlinkStatus !== "queued",
      backlinkSearchStatus: backlinkStatus,
      insightsRan: insightsStatus !== "never_queued" && insightsStatus !== "queued",
      insightsStatus,
    },
    siteTextChars: raw.siteText?.length ?? 0,
    siteTextExcerpt: excerpt || null,
    seoAnalysis: rep
      ? {
          status: rep.status,
          internalTitle: rep.internal.title,
          technicalHttpStatus: rep.technical.httpStatus,
          googleKeywords: rep.google.keywords?.slice(0, 5),
          externalReferringHosts: rep.external.referringHosts,
        }
      : null,
    backlinkSearch: raw.seo
      ? {
          referringHosts: raw.seo.referringHosts,
          reportageHosts: raw.seo.reportageHosts,
          samples: raw.seo.samples?.slice(0, 4),
          note: raw.seoNote ?? null,
        }
      : raw.seoNote
        ? { note: raw.seoNote, referringHosts: 0, reportageHosts: 0 }
        : null,
    discoveryScores: ds
      ? { seoHealth: ds.seoHealthScore, salesOpportunity: ds.salesOpportunityScore, families: ds.scoreFamilies }
      : null,
    aiCriterionAnswers: aiNotes.slice(0, 6),
  };
}

function toReview(body: AiReviewBody): SeoPanelAiReview | null {
  if (!body.summary?.trim()) return null;
  return {
    generatedAt: new Date().toISOString(),
    summary: body.summary.trim().slice(0, 800),
    onPage: (body.onPage ?? "").trim().slice(0, 600),
    offPage: (body.offPage ?? "").trim().slice(0, 600),
    needFitNote: (body.needFitNote ?? "").trim().slice(0, 400),
    cautions: (body.cautions ?? []).map((c) => c.trim()).filter(Boolean).slice(0, 6),
    evidenceBound: true,
  };
}

export async function attachSeoPanelAiReviewOne(
  deps: AppDeps,
  need: NeedContext,
  raw: RawCandidate,
  opts?: { requestId?: number; jobId?: number; model?: string; signal?: AbortSignal; analysisExecution?: DiscoveryAnalysisExecution | null },
): Promise<void> {
  if (!(await aiConfig(deps))) return;
  if (opts?.signal?.aborted) return;
  if (!raw.seoAnalysis && !raw.seo && !raw.discoveryScores && !raw.siteText) return;
  try {
    const model = opts?.model ?? (await queryModelOverride(deps));
    const { reply } = await chatJsonDetailed(deps, "seo_insights", SYSTEM, JSON.stringify(evidencePack(need, raw, opts?.analysisExecution)), {
      requestId: opts?.requestId,
      jobId: opts?.jobId,
      model,
      signal: opts?.signal,
      timeoutMs: 55_000,
      maxCompletionTokens: 800,
      budgetIdempotencyKey: opts?.jobId != null ? `ai|seo_panel|j${opts.jobId}|${raw.domain}`.slice(0, 80) : undefined,
    });
    const review = toReview(reply as AiReviewBody);
    if (review) raw.seoPanelAiReview = review;
  } catch {
    /* بدون مرور متنی — شواهد عددی/HTML باقی می‌ماند */
  }
}

export async function attachSeoPanelAiReviews(
  deps: AppDeps,
  raws: RawCandidate[],
  need: NeedContext,
  opts?: {
    requestId?: number;
    jobId?: number;
    model?: string;
    signal?: AbortSignal;
    log?: (m: string) => void;
    analysisExecution?: DiscoveryAnalysisExecution | null;
  },
): Promise<number> {
  if (!raws.length) return 0;
  let ok = 0;
  for (const raw of raws) {
    if (opts?.signal?.aborted) break;
    await attachSeoPanelAiReviewOne(deps, need, raw, opts);
    if (raw.seoPanelAiReview) ok++;
  }
  if (ok && opts?.log) opts.log(`مرور هوشمند پنل برای ${ok} تأمین‌کننده از شواهد ساختاریافته`);
  return ok;
}