import {
  buildProfessionalSalesBrief,
  buildSmartSalesRecommendation,
  type ProfessionalSalesBrief,
  type ProfessionalSalesBriefInput,
} from "@triboon/shared";
import { aiConfig, chatJsonDetailed, queryModelOverride } from "../ai/llm";
import type { AppDeps } from "../context";

const SYSTEM = `You prepare a structured Persian sales/SEO intelligence brief for Triboon's barter sales team.
Rules:
- Use ONLY facts in the JSON "evidence" object. Never invent rankings, backlinks, prices, budgets, or cooperation history.
- If a field is missing, add a short note under needsConfirmation — do not guess.
- Notes must cite which evidence block they came from (on-page HTML parse, backlink search, AI need-fit scores, CRM).
- Do not promise purchase intent or fake urgency.
Reply JSON only:
{"businessSummary":"...","seoStrengths":["..."],"topIssues":[{"issue":"...","evidence":"...","url":null}],"opportunities":["..."],"tribuneServices":[{"service":"...","rationale":"...","evidence":"...","priority":"high"|"medium"|"low"}],"needsConfirmation":["..."],"limitations":["..."]}`;

type AiBriefBody = {
  businessSummary?: string;
  seoStrengths?: string[];
  topIssues?: { issue: string; evidence: string; url?: string | null }[];
  opportunities?: string[];
  tribuneServices?: { service: string; rationale: string; evidence: string; priority: "high" | "medium" | "low" }[];
  needsConfirmation?: string[];
  limitations?: string[];
};

function packEvidence(input: ProfessionalSalesBriefInput) {
  const rep = input.report;
  const scores = input.discoveryScores;
  return {
    supplier: { name: input.supplierName, domain: input.domain ?? null },
    scores: scores
      ? {
          seoHealth: scores.seoHealthScore,
          salesOpportunity: scores.salesOpportunityScore,
          coverage: scores.analysisCoverage,
          families: scores.scoreFamilies,
        }
      : null,
    seoAnalysis: rep
      ? {
          status: rep.status,
          analyzedAt: rep.analyzedAt,
          internal: {
            title: rep.internal.title,
            meta: rep.internal.metaDescription,
            headings: rep.internal.headings,
          },
          technical: rep.technical,
          google: rep.google.keywords?.slice(0, 6),
          external: rep.external,
          multiPage: rep.multiPage?.value ? { pages: rep.multiPage.value.pages?.length, duplicateTitles: rep.multiPage.value.duplicateTitles } : null,
        }
      : null,
    backlinkSearch: input.seoFacts
      ? {
          referringHosts: input.seoFacts.referringHosts,
          reportageHosts: input.seoFacts.reportageHosts,
          samples: input.seoFacts.samples?.slice(0, 5),
        }
      : null,
    smartSalesRules: buildSmartSalesRecommendation({
      supplierName: input.supplierName,
      domain: input.domain,
      report: input.report,
      seoFacts: input.seoFacts,
      discoveryScores: input.discoveryScores,
    }),
  };
}

function mergeAiIntoBrief(base: ProfessionalSalesBrief, ai: AiBriefBody): ProfessionalSalesBrief {
  const smart = base.smartSales;
  return {
    ruleVersion: 1,
    businessSummary: (ai.businessSummary?.trim() || base.businessSummary).slice(0, 1200),
    seoStrengths: ai.seoStrengths?.length ? ai.seoStrengths.slice(0, 8) : base.seoStrengths,
    topIssues: ai.topIssues?.length
      ? ai.topIssues.slice(0, 10).map((r) => ({
          issue: r.issue?.slice(0, 200) ?? "",
          evidence: r.evidence?.slice(0, 400) ?? "",
          url: r.url ?? undefined,
        }))
      : base.topIssues,
    opportunities: ai.opportunities?.length ? ai.opportunities.slice(0, 8) : base.opportunities,
    tribuneServices: ai.tribuneServices?.length
      ? ai.tribuneServices.slice(0, 6).map((r) => ({
          service: r.service,
          rationale: r.rationale,
          evidence: r.evidence,
          priority: r.priority === "high" || r.priority === "low" ? r.priority : "medium",
        }))
      : base.tribuneServices,
    needsConfirmation: ai.needsConfirmation?.length ? ai.needsConfirmation.slice(0, 8) : base.needsConfirmation,
    limitations: [...new Set([...(ai.limitations ?? []), ...base.limitations])].slice(0, 10),
    smartSales: smart,
    aiMock: { used: true, note: "خلاصه و پیشنهاد خدمت با مدل پنل از شواهد ساختاریافته (بدون ساخت دادهٔ جدید)" },
  };
}

export async function buildProfessionalSalesBriefWithAi(
  deps: AppDeps,
  input: ProfessionalSalesBriefInput,
  opts?: { requestId?: number; jobId?: number; model?: string; signal?: AbortSignal },
): Promise<ProfessionalSalesBrief> {
  const base = buildProfessionalSalesBrief(input);
  if (!(await aiConfig(deps))) {
    return {
      ...base,
      aiMock: { used: false, note: "مدل پنل تنظیم نشده — خلاصهٔ قاعده‌محور از همان شواهد ساختاریافته" },
    };
  }
  if (opts?.signal?.aborted) return base;
  try {
    const model = opts?.model ?? (await queryModelOverride(deps));
    const { reply } = await chatJsonDetailed(deps, "sales_brief", SYSTEM, JSON.stringify({ evidence: packEvidence(input) }), {
      requestId: opts?.requestId,
      jobId: opts?.jobId,
      model,
      signal: opts?.signal,
      timeoutMs: 55_000,
      maxCompletionTokens: 900,
      budgetIdempotencyKey: opts?.jobId != null ? `ai|sales_brief|j${opts.jobId}|${input.domain ?? input.supplierName}`.slice(0, 80) : undefined,
    });
    const ai = reply as AiBriefBody;
    if (!ai || typeof ai !== "object") return base;
    return mergeAiIntoBrief(base, ai);
  } catch {
    return {
      ...base,
      aiMock: { used: false, note: "مدل پنل پاسخ نداد — خلاصهٔ قاعده‌محور از شواهد موجود (بدون دادهٔ ساختگی)" },
    };
  }
}