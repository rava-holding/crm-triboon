import { eq } from "drizzle-orm";
import {
  type DiscoveryAnalysisExecution,
  type EnrichmentContextInput,
  type SeoAnalysisReport,
  type SeoFacts,
  sanitizeConfig, ENRICHMENT_SECTION_IDS, isToolEnabled, registryAllowsEnrichmentSection,
} from "@triboon/shared";
import type { AppDeps } from "../../context";
import { discoveryJobs, seoChecks } from "../../db/schema";
import { loadProfiles } from "../enrich";
import { readSecret, readSetting } from "../../routes/settings";
import { loadBrokenLinkCheckFields } from "../../scoring/seo-broken-links-service";
import { loadSeoToolRegistry } from "../../seo-tools/load-registry";
import { opsEnabled, loadOpenPageScoreFields } from "../../scoring/seo-open-page-score-service";
import { peekSeoCache } from "../../scoring/seo";
import { aiConfig } from "../../ai/llm";
import { loadPaidBudgetPolicy } from "../paid-budget-hub";
import type { CandidateRow } from "./access";

export async function loadEnrichmentContext(deps: AppDeps, row: CandidateRow, manualSeo = false): Promise<EnrichmentContextInput> {
  const facts = row.facts ?? {};
  const profiles = await loadProfiles(deps, [row.domain]);
  const profile = profiles.get(row.domain) ?? null;
  const seoFacts = (facts.seo as SeoFacts | undefined) ?? undefined;
  const seoAnalysis = (facts.seoAnalysis as SeoAnalysisReport | undefined) ?? undefined;
  const seoAnalysisNote = typeof facts.seoAnalysisNote === "string" ? facts.seoAnalysisNote : null;
  const seoNote = typeof facts.seoNote === "string" ? facts.seoNote : null;
  const seoActivityStatus = typeof facts.seoActivityStatus === "string" ? facts.seoActivityStatus : null;
  const siteText = typeof facts.siteText === "string" ? facts.siteText : null;

  const registry = await loadSeoToolRegistry(deps);
  const openPageScoreEnabled = await opsEnabled(deps);
  const domainMetrics = manualSeo && (
    ((!registry.customized || isToolEnabled(registry, "open_pagerank")) && !!(await readSecret(deps, "seo.openPageRankKey")))
    || (registry.customized && isToolEnabled(registry, "ahrefs_dr") && !!(await readSecret(deps, "seo.ahrefsApiKey")))
  );
  const brokenLinkCheckEnabled = (await readSetting(deps.db, "seo.brokenLinkCheck")) === true;
  const reachEnabled = (await readSetting(deps.db, "reach.enabled")) === true;
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  const webSearchConfigured = provider !== "none" && !!(await readSecret(deps, "discovery.webSearchKey"));
  const aiProfileEnabled = !!(await aiConfig(deps));
  const budgetPolicy = await loadPaidBudgetPolicy(deps);

  const ops = openPageScoreEnabled ? await loadOpenPageScoreFields(deps, [row.domain]) : new Map();
  const broken = brokenLinkCheckEnabled ? await loadBrokenLinkCheckFields(deps, [row.domain]) : new Map();

  const peek = await peekSeoCache(deps, row.domain);
  const [checkRow] = await deps.db.select({ checkedAt: seoChecks.checkedAt }).from(seoChecks).where(eq(seoChecks.domain, row.domain)).limit(1);

  let discoveryExecution: DiscoveryAnalysisExecution | null = null;
  if (!manualSeo && row.jobId > 0) {
    const [jobRow] = await deps.db
      .select({ profileSnapshot: discoveryJobs.profileSnapshot })
      .from(discoveryJobs)
      .where(eq(discoveryJobs.id, row.jobId))
      .limit(1);
    const cfg = jobRow?.profileSnapshot ? sanitizeConfig(jobRow.profileSnapshot) : null;
    discoveryExecution = cfg?.discoveryRun?.analysisExecution ?? null;
  }

  return {
    domain: row.domain,
    facts,
    profile,
    seoFacts: seoFacts ?? (manualSeo ? peek?.facts : null),
    seoAnalysis,
    seoAnalysisNote,
    seoNote,
    seoActivityStatus,
    siteText,
    openPageScore: ops.values().next().value ?? null,
    brokenLinkCheck: broken.values().next().value ?? null,
    seoCheckCachedAt: checkRow?.checkedAt?.toISOString() ?? (peek ? new Date().toISOString() : null),
    flags: {
      manualSeo, domainMetrics,
      disabledSections: registry.customized ? ENRICHMENT_SECTION_IDS.filter((id) =>
        !registryAllowsEnrichmentSection(registry, id) || (id === "broken_links" && !registry.categories.technical)) : [],
      crmUnavailable: true,
      openPageScoreEnabled,
      brokenLinkCheckEnabled,
      reachEnabled,
      webSearchConfigured,
      aiProfileEnabled,
      usdPerSearchCredit: budgetPolicy.usdPerSearchCredit,
      discoveryExecution,
      discoveryAlignedBilling: false,
    },
  };
}