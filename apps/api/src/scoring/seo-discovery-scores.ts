import {
  applyV3ToDiscoveryScores,
  buildSmartSalesRecommendation,
  professionalSalesBriefAllowed,
  computeScoreFamiliesV3,
  computeSeoDiscoveryScores,
  defaultV3RunSnapshot,
  effectiveSeoDiscoveryWeights,
  parseBarterEligibilityRules,
  parseSeoDiscoveryScoreWeights,
  SEO_DISCOVERY_WEIGHT_SETTING_KEY,
  sanitizeConfig,
  type CandidateFacts,
  type ScoringConfig,
  type SeoDiscoveryScores,
  type SmartSalesRecommendation,
  type TribunePurchaseSnapshot,
} from "@triboon/shared";
import { eq, inArray } from "drizzle-orm";
import type { AppDeps } from "../context";
import { suppliers } from "../db/schema";
import { getCrmAdapter } from "../integrations/crm";
import { readSetting } from "../routes/settings";
import { loadNeed, type NeedContext } from "./need";
import { withTextMatch } from "./facts";
import type { RawCandidate } from "./rank";
import { buildProfessionalSalesBriefWithAi } from "./professional-sales-brief-ai";

const emptyPurchases = (): TribunePurchaseSnapshot => ({
  status: "unknown",
  purchaseCount: null,
  totalAmountRials: null,
  lastPurchaseAt: null,
  serviceTypes: [],
  purchaseContinuity: null,
  customerStatus: null,
  cooperationHistory: null,
});

export async function loadTribunePurchases(
  deps: AppDeps,
  domain: string,
  name: string,
  supplierExternalId?: string | null,
): Promise<TribunePurchaseSnapshot> {
  const crm = await getCrmAdapter(deps);
  if (!crm.getTribunePurchases) return emptyPurchases();
  try {
    return await crm.getTribunePurchases({ domain, businessName: name, supplierExternalId });
  } catch {
    return emptyPurchases();
  }
}

export async function attachSeoDiscoveryScores(
  deps: AppDeps,
  requestId: number,
  raws: RawCandidate[],
  opts?: {
    scoringConfig?: ScoringConfig;
    /** snapshot همان اجرای کشف؛ بدون آن از DB زنده */
    need?: NeedContext;
    /** facts هم‌تراز با raws (مثلاً از ranked پس از امتیازدهی) */
    facts?: CandidateFacts[];
    /** پس از insights برای به‌روزرسانی SEO/Sales v3 */
    refreshV3?: boolean;
    jobId?: number;
    signal?: AbortSignal;
    scoringModel?: string;
  },
): Promise<void> {
  if (!raws.length) return;
  const v3On = (await readSetting(deps.db, "discovery.scoringEngineV3")) === true
    || opts?.scoringConfig?.discoveryRun?.scoringEngineVersion === "v3";
  const rulesRaw = await readSetting(deps.db, "discovery.barterEligibilityRules");
  const barterRules = parseBarterEligibilityRules(rulesRaw);
  const weightsRaw = await readSetting(deps.db, SEO_DISCOVERY_WEIGHT_SETTING_KEY);
  const globalWeights = parseSeoDiscoveryScoreWeights(weightsRaw);
  const cfg = opts?.scoringConfig ? sanitizeConfig(opts.scoringConfig) : undefined;
  const { weights: scoreWeights, disabled } = effectiveSeoDiscoveryWeights(cfg?.discoveryRun, globalWeights);
  const phase3 = (await readSetting(deps.db, "discovery.seoInsightsPhase3")) === true;
  const phase2 = (await readSetting(deps.db, "discovery.seoInsightsPhase2")) === true;
  const execBrief = opts?.scoringConfig?.discoveryRun?.analysisExecution?.professionalSalesBrief === true;
  const phase3Sales = phase3 || execBrief || (v3On && phase2);
  const need = opts?.need ?? await loadNeed(deps.db, requestId);
  const domains = [...new Set(raws.map((r) => r.domain).filter(Boolean))];
  const dncByDomain = new Map<string, boolean>();
  if (domains.length) {
    const rows = await deps.db.select({ domain: suppliers.domain, dnc: suppliers.doNotContact }).from(suppliers).where(inArray(suppliers.domain, domains));
    for (const r of rows) if (r.domain) dncByDomain.set(r.domain, r.dnc);
  }
  for (let i = 0; i < raws.length; i++) {
    const raw = raws[i]!;
    const matched = opts?.facts?.[i]
      ?? withTextMatch(
        { name: raw.name, domain: raw.domain, siteText: raw.siteText ?? null, contextText: raw.profileText ?? null, sources: raw.sources, rank: raw.rank, evidence: raw.evidence, external: raw.external },
        need,
        false,
      );
    const purchases = await loadTribunePurchases(deps, raw.domain, raw.name);
    let scores: SeoDiscoveryScores = computeSeoDiscoveryScores({
      report: raw.seoAnalysis,
      seoFacts: raw.seo,
      textMatch: matched.textMatch ?? null,
      purchases,
      barterRules,
      doNotContact: dncByDomain.get(raw.domain),
      weights: scoreWeights,
      disabledSeoDiscovery: [...disabled],
    });
    if (v3On && cfg && (opts?.refreshV3 || !raw.discoveryScores?.scoreFamilies)) {
      const snapshot = cfg.discoveryRun?.scoringV3 ?? defaultV3RunSnapshot(scoreWeights, [...disabled]);
      const families = computeScoreFamiliesV3({
        cfg,
        facts: matched,
        report: raw.seoAnalysis,
        seoFacts: raw.seo,
        purchases,
        deals: matched.deals ?? null,
        partner: matched.partner ?? null,
        weights: scoreWeights,
        disabledSeoDiscovery: [...disabled],
        snapshot,
      });
      scores = applyV3ToDiscoveryScores(scores, families);
    }
    raw.discoveryScores = scores;
    if (phase3Sales) {
      const rec: SmartSalesRecommendation = buildSmartSalesRecommendation({
        supplierName: raw.name,
        domain: raw.domain,
        report: raw.seoAnalysis,
        seoFacts: raw.seo,
        discoveryScores: scores,
        barterEligibility: scores.barterEligibility,
        purchases,
      });
      raw.smartSalesRecommendation = rec;
      const briefInput = {
        supplierName: raw.name,
        domain: raw.domain,
        report: raw.seoAnalysis,
        seoFacts: raw.seo,
        discoveryScores: scores,
        multiPage: raw.seoAnalysis?.multiPage?.value ?? null,
      };
      if (professionalSalesBriefAllowed(briefInput)) {
        const brief = await buildProfessionalSalesBriefWithAi(deps, briefInput, {
          requestId,
          jobId: opts?.jobId,
          signal: opts?.signal,
          model: opts?.scoringModel,
        });
        raw.professionalSalesBrief = brief;
        raw.professionalSalesBriefSource = brief.aiMock.used ? "discovery_ai" : "discovery";
      }
    }
  }
}

/** فقط DNC از دیتابیس برای یک دامنه */
export async function supplierDoNotContact(deps: AppDeps, domain: string): Promise<boolean> {
  const [row] = await deps.db.select({ dnc: suppliers.doNotContact }).from(suppliers).where(eq(suppliers.domain, domain)).limit(1);
  return !!row?.dnc;
}