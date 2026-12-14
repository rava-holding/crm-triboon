import {
  ENRICHMENT_DISCOVERY_ALIGNED_BILLING,
  ENRICHMENT_PAID_EXECUTION_ENABLED,
  buildEnrichmentCompletionPlan,
  type EnrichmentSectionId,
  type EnrichmentContextInput,
} from "@triboon/shared";
import type { SeoAnalysisReport, SeoFacts } from "@triboon/shared";
import type { AppDeps } from "../../context";
import { enrichDomain } from "../enrich";
import { analyzeSeoInsights } from "../../scoring/seo-insights";
import { analyzeStoredOffpage, attachSeoFacts } from "../../scoring/seo";
import { refreshOpenPageScoreForDomain } from "../../scoring/seo-open-page-score-service";
import { refreshBrokenLinkCheckForDomain } from "../../scoring/seo-broken-links-service";
import type { PaidApprovalResolved } from "./paid-approval";
import type { SectionRunRow } from "./section-lease";
import { chargePaidBudget } from "./paid-budget";
import { ensureDiscoverySnapshot, patchSectionState, writeEnrichmentState } from "./state";
import { mergeSeoAnalysisForSections } from "./facts-merge";
import type { CandidateRow } from "./access";
import { loadSeoToolRegistry } from "../../seo-tools/load-registry";
import { registryAllowsEnrichmentSection } from "@triboon/shared";

export interface EnrichmentRunOptions {
  sections: EnrichmentSectionId[];
  force?: boolean;
  paidApproval?: PaidApprovalResolved | null;
  paidToken?: string | null;
  signal?: AbortSignal;
  jobId?: number;
  requestId: number;
  sectionLeases?: Map<string, SectionRunRow>;
  persistFacts?: (patch: Record<string, unknown>) => Promise<void>;
}

export interface EnrichmentRunResult {
  facts: Record<string, unknown>;
  sections: Record<string, { status: string; error?: string | null; fromCache?: boolean }>;
  partialSuccess: boolean;
}

const SEO_INSIGHTS_SECTIONS: EnrichmentSectionId[] = ["on_page_seo", "technical_seo", "google_visibility"];

export async function runCandidateEnrichment(
  deps: AppDeps,
  row: CandidateRow,
  ctx: EnrichmentContextInput,
  opts: EnrichmentRunOptions,
): Promise<EnrichmentRunResult> {
  const seoRegistry = await loadSeoToolRegistry(deps);
  const allowedSections = seoRegistry.customized
    ? opts.sections.filter((s) => registryAllowsEnrichmentSection(seoRegistry, s))
    : opts.sections;
  const plan = buildEnrichmentCompletionPlan(ctx, allowedSections);
  let facts = { ...row.facts };
  const state = ensureDiscoverySnapshot(facts);
  facts = writeEnrichmentState(facts, state);
  state.lastRunId = opts.jobId ?? state.lastRunId;
  const outSections: EnrichmentRunResult["sections"] = {};

  const skipUnlessForced = (id: EnrichmentSectionId) => {
    const a = plan.sections.find((s) => s.id === id);
    if (!a) return true;
    if (opts.force) return false;
    return a.completeness === "complete";
  };

  const chargePaid = async (id: EnrichmentSectionId) => {
    const a = plan.sections.find((s) => s.id === id)!;
    if (!a.requiresPaidApproval || (a.completeness === "complete" && !opts.force)) return;
    if (ENRICHMENT_DISCOVERY_ALIGNED_BILLING && ctx.flags?.discoveryAlignedBilling) return;
    if (!ENRICHMENT_PAID_EXECUTION_ENABLED) throw new Error("عملیات پولی enrichment برای این انتشار غیرفعال است");
    if (a.estimatedUsd == null) throw new Error("هزینهٔ دلاری این بخش قطعی نیست");
    if (!opts.paidApproval || !opts.paidToken) throw new Error(`بخش «${a.label}» نیازمند تأیید عملیات پولی است`);
    await chargePaidBudget(deps, opts.paidToken, { requests: a.estimatedRequests || 1, usd: a.estimatedUsd });
  };

  const finish = (id: EnrichmentSectionId, ok: boolean, error?: string, fromCache?: boolean) => {
    patchSectionState(state, id, {
      status: ok ? "done" : "failed",
      error: error ?? null,
      finishedAt: new Date().toISOString(),
      fromCache: !!fromCache,
    });
    outSections[id] = { status: ok ? "done" : "failed", error: error ?? null, fromCache };
  };

  const skipSection = (id: EnrichmentSectionId, note?: string) => {
    if (state.sections[id]?.status !== "done") patchSectionState(state, id, { status: "skipped", finishedAt: new Date().toISOString(), fromCache: true, error: note ?? null });
    outSections[id] = { status: "skipped", fromCache: true, error: note };
  };

  const needCompany = opts.sections.includes("company_info") && !skipUnlessForced("company_info");
  const needContact = opts.sections.includes("contact_info") && !skipUnlessForced("contact_info");
  if (needCompany || needContact) {
    if (opts.signal?.aborted) {
      if (needCompany) outSections.company_info = { status: "cancelled" };
      if (needContact) outSections.contact_info = { status: "cancelled" };
    } else {
      try {
        if (needCompany) {
          patchSectionState(state, "company_info", { status: "running" });
          await chargePaid("company_info");
        }
        if (needContact) patchSectionState(state, "contact_info", { status: "running" });
        await enrichDomain(deps, row.domain, row.name, opts.requestId, undefined, opts.jobId, {
          skipPaidSources: !ENRICHMENT_PAID_EXECUTION_ENABLED && !(ENRICHMENT_DISCOVERY_ALIGNED_BILLING && ctx.flags?.discoveryAlignedBilling),
        });
        if (needCompany) finish("company_info", true);
        if (needContact) finish("contact_info", true);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (needCompany) finish("company_info", false, msg);
        if (needContact) finish("contact_info", false, msg);
      }
    }
  } else {
    if (opts.sections.includes("company_info")) skipSection("company_info");
    if (opts.sections.includes("contact_info")) skipSection("contact_info");
  }

  const runBacklinkEvidence = allowedSections.includes("backlink_evidence") && !skipUnlessForced("backlink_evidence");
  if (runBacklinkEvidence && !opts.signal?.aborted) {
    patchSectionState(state, "backlink_evidence", { status: "running" });
    try {
      await chargePaid("backlink_evidence");
      let setSeo: SeoFacts | null = null;
      let err: string | undefined;
      const evidence = plan.sections.find((s) => s.id === "backlink_evidence");
      if (ctx.flags?.manualSeo && evidence?.costClass === "free_allowed") {
        setSeo = await analyzeStoredOffpage(deps, row.domain, ctx.seoFacts, seoRegistry, opts.signal, opts.jobId);
      } else await attachSeoFacts(
        deps,
        [{
          domain: row.domain,
          name: row.name,
          set: (s) => { setSeo = s; },
          fail: (r) => { err = r; },
        }],
        opts.signal,
        undefined,
        { requestId: opts.requestId, jobId: opts.jobId, registry: seoRegistry, purpose: "enrichment_offpage" },
      );
      if (setSeo) {
        facts = { ...facts, seo: setSeo };
        finish("backlink_evidence", true);
      } else finish("backlink_evidence", false, err ?? "بررسی بک‌لینک ناموفق بود");
    } catch (e) {
      finish("backlink_evidence", false, e instanceof Error ? e.message : String(e));
    }
  } else if (opts.sections.includes("backlink_evidence")) {
    skipSection("backlink_evidence");
  }

  const seoToRun = allowedSections.filter((s) => SEO_INSIGHTS_SECTIONS.includes(s) && !skipUnlessForced(s));
  for (const sid of allowedSections.filter((s) => SEO_INSIGHTS_SECTIONS.includes(s) && skipUnlessForced(s))) {
    skipSection(sid);
  }
  if (seoToRun.length && !opts.signal?.aborted) {
    const includeGoogle = seoToRun.includes("google_visibility");
    try {
      for (const sid of seoToRun) patchSectionState(state, sid, { status: "running" });
      if (includeGoogle) await chargePaid("google_visibility");
      const seo = (facts.seo as SeoFacts | undefined) ?? undefined;
      const seoNote = typeof facts.seoNote === "string" ? facts.seoNote : null;
      const report = await analyzeSeoInsights(
        deps,
        { domain: row.domain, name: row.name, siteText: ctx.siteText, seo, seoNote },
        opts.signal,
        { requestId: opts.requestId, jobId: opts.jobId },
        {
          includeGoogle,
          manualParts: { onPage: seoToRun.includes("on_page_seo"), technical: seoToRun.includes("technical_seo") },
          includeBrandMention: includeGoogle,
          onPageMaxPages: seoRegistry.customized ? seoRegistry.onPageMaxPages : undefined,
        },
      );
      const prev = facts.seoAnalysis as SeoAnalysisReport | undefined;
      if (report.status === "error") {
        for (const sid of seoToRun) finish(sid, false, report.reason ?? "تحلیل سئو ناموفق بود");
      } else {
        facts = { ...facts, seoAnalysis: mergeSeoAnalysisForSections(prev, report, seoToRun) };
        const partialMsg = report.status === "partial" ? (report.reason ?? "برخی زیربخش‌ها کامل نشد") : undefined;
        for (const sid of seoToRun) {
          if (report.status === "partial" && sid === "google_visibility" && !report.google?.keywords?.length) {
            finish(sid, false, partialMsg ?? "کلمه‌ای در گوگل بررسی نشد");
          } else {
            finish(sid, true, partialMsg);
          }
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      for (const sid of seoToRun) finish(sid, false, msg);
    }
  }

  for (const id of allowedSections) {
    if (SEO_INSIGHTS_SECTIONS.includes(id) || id === "company_info" || id === "contact_info" || id === "backlink_evidence") continue;
    if (opts.signal?.aborted) {
      patchSectionState(state, id, { status: "cancelled", finishedAt: new Date().toISOString() });
      outSections[id] = { status: "cancelled" };
      continue;
    }
    const assess = plan.sections.find((s) => s.id === id);
    if (assess?.completeness === "unavailable") {
      skipSection(id, assess.note);
      continue;
    }
    if (skipUnlessForced(id)) {
      skipSection(id);
      continue;
    }
    patchSectionState(state, id, { status: "running" });

    try {
      if (id === "open_page_score") {
        const field = await refreshOpenPageScoreForDomain(deps, row.domain, { refresh: opts.force === true });
        finish(id, field.kind !== "unavailable", field.note ?? undefined, field.note?.includes("کش") ?? false);
      } else if (id === "broken_links") {
        const field = await refreshBrokenLinkCheckForDomain(deps, row.domain, { refresh: opts.force === true });
        finish(id, field.kind !== "unavailable", field.note ?? undefined, field.note?.includes("کش") ?? false);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      finish(id, false, msg);
    }
  }

  facts = writeEnrichmentState(facts, state);
  const failed = Object.values(outSections).some((s) => s.status === "failed");
  const anyOk = Object.values(outSections).some((s) => s.status === "done");
  return { facts, sections: outSections, partialSuccess: anyOk && failed };
}