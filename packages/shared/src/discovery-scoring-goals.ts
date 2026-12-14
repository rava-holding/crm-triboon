import type { BreakdownItem, CriterionKind, ScoringConfig, ScoringOverrides } from "./scoring";
import {
  DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
  type SeoDiscoveryScoreWeights,
} from "./seo-discovery-score-config";
import type { SeoDiscoveryScores } from "./seo-discovery-scores";
import { compareDiscoveryBySalesOpportunity, type DiscoverySortablePhase2 } from "./seo-discovery-scores";
import type { DiscoverySortable } from "./discovery-display";

export const DISCOVERY_GOAL_IDS = [
  "balanced",
  "best_supplier",
  "sales_opportunity",
  "cooperation_history",
  "custom",
] as const;
export type DiscoveryGoalId = (typeof DISCOVERY_GOAL_IDS)[number];

export const DISCOVERY_RANK_BY = ["need_match", "sales_opportunity", "balanced"] as const;
export type DiscoveryRankBy = (typeof DISCOVERY_RANK_BY)[number];

export interface DiscoveryRunMeta {
  goal?: DiscoveryGoalId;
  goalLabel?: string;
  rankBy?: DiscoveryRankBy;
  seoDiscoveryWeights?: SeoDiscoveryScoreWeights;
  /** کلیدهای فاز ۲: internal، technical، external، google، needFit، commercial، … */
  disableSeoDiscovery?: string[];
  scoringEngineVersion?: "v3" | "legacy";
  scoringV3?: import("./scoring-engine-v3-config").ScoringV3RunSnapshot;
  /** سریع / استاندارد / حرفه‌ای — فقط snapshot همین اجرا */
  analysisMode?: import("./discovery-analysis-mode").DiscoveryAnalysisMode;
  /** تصمیم نهایی سقف‌ها هنگام شروع کشف */
  analysisExecution?: import("./discovery-analysis-mode").DiscoveryAnalysisExecution;
  /** snapshot مرکز ابزار سئو هنگام شروع کشف */
  seoToolRegistry?: import("./seo-tool-registry").SeoToolRegistryState;
}

export const DISCOVERY_GOAL_HINTS: Record<DiscoveryGoalId, string> = {
  balanced: "تطابق نیاز و فرصت فروش با وزن‌های متعادل؛ همان رفتار آشنای پیش‌فرض.",
  best_supplier: "سابقهٔ تماس، توافق و تطابق محصول مهم‌تر از سیگنال سئو.",
  sales_opportunity: "اولویت تحلیل تکمیلی و امتیاز فروش؛ بدون افزایش سقف هزینه.",
  cooperation_history: "تأمین‌کنندگانی که قبلاً پاسخگو و همکار بوده‌اند.",
  custom: "وزن‌ها را خودتان تنظیم کرده‌اید؛ فقط برای همین اجرای کشف اعمال می‌شود.",
};

export const DISCOVERY_GOAL_LABELS: Record<DiscoveryGoalId, string> = {
  balanced: "کشف متعادل",
  best_supplier: "پیدا کردن بهترین تأمین‌کننده",
  sales_opportunity: "شناسایی بهترین فرصت فروش خدمات تریبون",
  cooperation_history: "اولویت مشتریان دارای سابقه همکاری",
  custom: "تنظیم کاملاً سفارشی",
};

export const DISCOVERY_RANK_LABELS: Record<DiscoveryRankBy, string> = {
  need_match: "تطابق نیاز",
  sales_opportunity: "فرصت فروش",
  balanced: "ترکیب متعادل تطابق و فرصت فروش",
};

type GoalPreset = {
  rankBy: DiscoveryRankBy;
  seoWeights: SeoDiscoveryScoreWeights;
  weightByKind: Partial<Record<CriterionKind, number>>;
  disableKinds?: CriterionKind[];
};

const GOAL_PRESETS: Record<Exclude<DiscoveryGoalId, "custom">, GoalPreset> = {
  balanced: {
    rankBy: "balanced",
    seoWeights: DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
    weightByKind: {},
  },
  best_supplier: {
    rankBy: "need_match",
    seoWeights: DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
    weightByKind: {
      product_match: 50,
      ai: 35,
      answer_rate: 32,
      deal_history: 28,
      cooperation: 22,
      multi_source: 12,
      source_rank: 14,
      seo_activity: 8,
      crm_history: 12,
    },
  },
  sales_opportunity: {
    rankBy: "sales_opportunity",
    seoWeights: {
      seoHealth: { internal: 0.2, technical: 0.2, external: 0.35, google: 0.25 },
      salesOpportunity: { needFit: 0.15, commercial: 0.28, tribuneServiceGap: 0.42, purchaseContext: 0.15 },
    },
    weightByKind: {
      product_match: 22,
      ai: 18,
      seo_activity: 28,
      answer_rate: 8,
      deal_history: 6,
      cooperation: 6,
      source_rank: 10,
    },
  },
  cooperation_history: {
    rankBy: "need_match",
    seoWeights: DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
    weightByKind: {
      answer_rate: 45,
      deal_history: 42,
      cooperation: 28,
      product_match: 22,
      crm_history: 30,
      recency: 12,
      contact_ready: 14,
      seo_activity: 5,
      ai: 15,
    },
  },
};

/** گروه‌بندی معیارهای پروفایل در UI سفارشی‌سازی */
export const PROFILE_CRITERION_UI_GROUPS: { id: string; label: string; kinds: CriterionKind[] }[] = [
  { id: "need_fit", label: "تطابق با نیاز", kinds: ["product_match", "ai", "keyword"] },
  { id: "google_perf", label: "عملکرد در گوگل", kinds: ["source_rank", "multi_source", "source_trust"] },
  {
    id: "cooperation_history",
    label: "سوابق تماس، همکاری و خرید",
    kinds: ["answer_rate", "cooperation", "deal_history", "recency", "contact_ready", "crm_history", "partner"],
  },
  {
    id: "commercial",
    label: "ظرفیت تجاری و فرصت فروش (موتور پروفایل)",
    kinds: ["seo_activity", "site_signal", "city"],
  },
];

export function parseDiscoveryRunMeta(raw: unknown): DiscoveryRunMeta | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const goal = DISCOVERY_GOAL_IDS.includes(o.goal as DiscoveryGoalId) ? (o.goal as DiscoveryGoalId) : undefined;
  const rankBy = DISCOVERY_RANK_BY.includes(o.rankBy as DiscoveryRankBy) ? (o.rankBy as DiscoveryRankBy) : undefined;
  const disableSeoDiscovery = Array.isArray(o.disableSeoDiscovery)
    ? o.disableSeoDiscovery.filter((x): x is string => typeof x === "string").slice(0, 20)
    : undefined;
  let seoDiscoveryWeights: SeoDiscoveryScoreWeights | undefined;
  if (o.seoDiscoveryWeights && typeof o.seoDiscoveryWeights === "object") {
    seoDiscoveryWeights = (o.seoDiscoveryWeights as SeoDiscoveryScoreWeights);
  }
  const goalLabel = typeof o.goalLabel === "string" ? o.goalLabel.slice(0, 80) : undefined;
  const scoringEngineVersion = o.scoringEngineVersion === "v3" || o.scoringEngineVersion === "legacy" ? o.scoringEngineVersion : undefined;
  const scoringV3 = o.scoringV3 && typeof o.scoringV3 === "object" ? (o.scoringV3 as import("./scoring-engine-v3-config").ScoringV3RunSnapshot) : undefined;
  const analysisMode =
    o.analysisMode === "fast" || o.analysisMode === "standard" || o.analysisMode === "professional" || o.analysisMode === "smart"
      ? o.analysisMode
      : undefined;
  const analysisExecution = o.analysisExecution && typeof o.analysisExecution === "object"
    ? (o.analysisExecution as import("./discovery-analysis-mode").DiscoveryAnalysisExecution)
    : undefined;
  if (!goal && !rankBy && !seoDiscoveryWeights && !disableSeoDiscovery?.length && !scoringEngineVersion && !scoringV3 && !analysisMode && !analysisExecution) return undefined;
  return { goal, rankBy, seoDiscoveryWeights, disableSeoDiscovery, goalLabel, scoringEngineVersion, scoringV3, analysisMode, analysisExecution };
}

export function effectiveSeoDiscoveryWeights(
  run: DiscoveryRunMeta | undefined,
  fallback: SeoDiscoveryScoreWeights,
): { weights: SeoDiscoveryScoreWeights; disabled: Set<string> } {
  const base = run?.seoDiscoveryWeights ?? fallback;
  const disabled = new Set(run?.disableSeoDiscovery ?? []);
  const zero = (key: string, v: number) => (disabled.has(key) ? 0 : v);
  return {
    disabled,
    weights: {
      seoHealth: {
        internal: zero("internal", base.seoHealth.internal),
        technical: zero("technical", base.seoHealth.technical),
        external: zero("external", base.seoHealth.external),
        google: zero("google", base.seoHealth.google),
      },
      salesOpportunity: {
        advertising: zero("advertising", base.salesOpportunity.advertising ?? 0.25),
        needFit: zero("needFit", base.salesOpportunity.needFit),
        commercial: zero("commercial", base.salesOpportunity.commercial),
        tribuneServiceGap: zero("tribuneServiceGap", base.salesOpportunity.tribuneServiceGap),
        purchaseContext: zero("purchaseContext", base.salesOpportunity.purchaseContext),
      },
    },
  };
}

/** پیش‌فرض هدف برای همین اجرا؛ روی پروفایل پایه اعمال می‌شود و در snapshot ذخیره می‌گردد. */
export function discoveryGoalOverrides(goal: DiscoveryGoalId, base: ScoringConfig): ScoringOverrides {
  if (goal === "custom") return { discoveryRun: { goal: "custom", goalLabel: DISCOVERY_GOAL_LABELS.custom } };
  const preset = GOAL_PRESETS[goal];
  const weights: Record<string, number> = {};
  const disable: string[] = [];
  for (const c of base.criteria) {
    const w = preset.weightByKind[c.kind];
    if (w != null && w !== c.weight) weights[c.id] = w;
    if (preset.disableKinds?.includes(c.kind) && c.enabled) disable.push(c.id);
  }
  return {
    ...(Object.keys(weights).length ? { weights } : {}),
    ...(disable.length ? { disable } : {}),
    discoveryRun: {
      goal,
      goalLabel: DISCOVERY_GOAL_LABELS[goal],
      rankBy: preset.rankBy,
      seoDiscoveryWeights: preset.seoWeights,
    },
  };
}

export function mergeDiscoveryRunIntoOverrides(
  prev: ScoringOverrides,
  patch: Partial<DiscoveryRunMeta> & { goal?: DiscoveryGoalId },
): ScoringOverrides {
  return {
    ...prev,
    discoveryRun: {
      ...prev.discoveryRun,
      ...patch,
      goalLabel: patch.goal ? DISCOVERY_GOAL_LABELS[patch.goal] : patch.goalLabel ?? prev.discoveryRun?.goalLabel,
    },
  };
}

const composite = (need: number, sales: number | null) => (sales == null ? need : need * 0.5 + sales * 0.5);

function needFitSortValue(row: DiscoverySortablePhase2): number | null {
  const fam = row.discoveryScores?.scoreFamilies?.needFit;
  if (!fam) return row.score;
  if (fam.status === "insufficient_evidence" || fam.displayScore == null) return null;
  return fam.displayScore;
}

/** مرتب‌سازی قطعی بر اساس اولویت انتخاب‌شده در snapshot همان اجرا. */
export function compareDiscoveryByRunRank(
  a: DiscoverySortablePhase2,
  b: DiscoverySortablePhase2,
  rankBy: DiscoveryRankBy,
): number {
  if (rankBy === "sales_opportunity") return compareDiscoveryBySalesOpportunity(a, b);
  const needA = needFitSortValue(a);
  const needB = needFitSortValue(b);
  if (needA == null && needB == null) return 0;
  if (needA == null) return 1;
  if (needB == null) return -1;
  const salesA = a.discoveryScores?.salesOpportunityScore ?? null;
  const salesB = b.discoveryScores?.salesOpportunityScore ?? null;
  if (rankBy === "balanced") {
    const ca = composite(needA, salesA);
    const cb = composite(needB, salesB);
    if (cb !== ca) return cb > ca ? 1 : -1;
    return needB - needA;
  }
  if (needB !== needA) return needB - needA;
  if (salesB != null && salesA != null && salesB !== salesA) return salesB - salesA;
  return 0;
}

export type DiscoveryRunSortable = DiscoverySortable & {
  discoveryScores?: SeoDiscoveryScores | null;
};

export function rankByFromMeta(meta: DiscoveryRunMeta | undefined): DiscoveryRankBy {
  return meta?.rankBy ?? "need_match";
}

/** همان تعداد کاندید برای تحلیل تکمیلی؛ فقط ترتیب برای هدف فرصت فروش (پروکسی breakdown، بدون سقف جدید). */
export function prioritizeForSupplementalAnalysis<T extends { score: number; breakdown: BreakdownItem[] }>(
  cfg: ScoringConfig,
  ranked: T[],
): T[] {
  const goal = cfg.discoveryRun?.goal;
  const rankBy = cfg.discoveryRun?.rankBy ?? "need_match";
  if (goal !== "sales_opportunity" && rankBy !== "sales_opportunity") return ranked;
  const COMMERCIAL_KINDS: CriterionKind[] = ["answer_rate", "cooperation", "deal_history", "contact_ready", "crm_history", "partner", "recency"];
  const proxy = (t: T) => {
    let needFit = 0;
    let commercial = 0;
    let seoOnly = 0;
    for (const b of t.breakdown) {
      if (b.skipped) continue;
      if (b.kind === "product_match" || b.kind === "ai" || b.kind === "keyword") needFit += b.points;
      else if (COMMERCIAL_KINDS.includes(b.kind) || b.kind === "site_signal") commercial += b.points;
      else if (b.kind === "seo_activity") seoOnly += b.points;
      else if (b.kind === "multi_source") commercial += b.points * 0.5;
    }
    // تطابق و شواهد تجاری محورند؛ بک‌لینک/رپورتاژ فقط مکمل و سقف‌دار (نه معیار تنها).
    const core = t.score * 0.3 + needFit * 1.15 + commercial * 0.85;
    const cappedSeo = Math.min(seoOnly * 0.55, Math.max(12, core * 0.28));
    return core + cappedSeo;
  };
  return [...ranked].sort((a, b) => proxy(b) - proxy(a));
}

export function shouldPrioritizeSalesSupplemental(cfg: ScoringConfig): boolean {
  return cfg.discoveryRun?.goal === "sales_opportunity" || cfg.discoveryRun?.rankBy === "sales_opportunity";
}