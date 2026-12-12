import type { NeedContext } from "./need";
import type { RawCandidate } from "./rank";
import { aiConfig, chatJsonDetailed, queryModelOverride } from "../ai/llm";
import type { AppDeps } from "../context";
import type { SeoPanelAiReview } from "@triboon/shared";

const SYSTEM = `You review an Iranian supplier website for a specific procurement need. Input is structured evidence only (parsed HTML metrics, backlink search, AI need-fit scores) — NOT live web browse.
Write concise Persian for sales users.
Rules:
- Never claim facts not present in JSON.
- Distinguish "measured in our crawl" vs "not checked" vs "AI need-fit inference".
- Backlinks/reportage counts are from limited search, not the whole web.
JSON only:
{"summary":"2-3 sentences","onPage":"bullets as one paragraph","offPage":"...","needFitNote":"...","cautions":["..."]}`;

type AiReviewBody = {
  summary?: string;
  onPage?: string;
  offPage?: string;
  needFitNote?: string;
  cautions?: string[];
};

function evidencePack(need: NeedContext, raw: RawCandidate) {
  const rep = raw.seoAnalysis;
  const ds = raw.discoveryScores;
  const aiNotes: { criterion: string; value: number; note?: string }[] = [];
  if (raw.external) {
    for (const [k, v] of Object.entries(raw.external)) {
      if (v && typeof v.value === "number") aiNotes.push({ criterion: k, value: v.value, note: v.note });
    }
  }
  return {
    need: { title: need.title, description: need.description, brief: need.brief?.slice(0, 6), products: need.products?.slice(0, 8) },
    supplier: { name: raw.name, domain: raw.domain },
    siteTextChars: raw.siteText?.length ?? 0,
    seoAnalysis: rep
      ? {
          status: rep.status,
          internalTitle: rep.internal.title,
          technical: rep.technical.httpStatus,
          google: rep.google.keywords?.slice(0, 5),
          external: rep.external.referringHosts,
        }
      : null,
    backlinkSearch: raw.seo
      ? { referringHosts: raw.seo.referringHosts, reportageHosts: raw.seo.reportageHosts, samples: raw.seo.samples?.slice(0, 4) }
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
  opts?: { requestId?: number; jobId?: number; model?: string; signal?: AbortSignal },
): Promise<void> {
  if (!(await aiConfig(deps))) return;
  if (opts?.signal?.aborted) return;
  if (!raw.seoAnalysis && !raw.seo && !raw.discoveryScores && !raw.siteText) return;
  try {
    const model = opts?.model ?? (await queryModelOverride(deps));
    const { reply } = await chatJsonDetailed(deps, "seo_insights", SYSTEM, JSON.stringify(evidencePack(need, raw)), {
      requestId: opts?.requestId,
      jobId: opts?.jobId,
      model,
      signal: opts?.signal,
      timeoutMs: 50_000,
      maxCompletionTokens: 700,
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
  opts?: { requestId?: number; jobId?: number; model?: string; signal?: AbortSignal; log?: (m: string) => void },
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