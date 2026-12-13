import type { CriterionKind } from "./scoring";
import {
  classifyCriterionEvidence,
  type CriterionEvidenceRow,
} from "./evidence-state";
import type { BreakdownItem, CandidateFacts, ScoringConfig } from "./scoring";
import { NEED_FIT_CRITERION_KINDS } from "./evidence-state";

export const DISCOVERY_LIVE_SCORING_GROUPS = [
  {
    id: "product_fit",
    label: "تطابق محصول",
    kinds: ["product_match", "keyword", "ai"] as const satisfies readonly CriterionKind[],
  },
  {
    id: "evidence_trust",
    label: "اعتبار شواهد کشف",
    kinds: ["multi_source", "source_rank", "source_trust"] as const satisfies readonly CriterionKind[],
  },
  {
    id: "need_context",
    label: "تناسب شرایط نیاز",
    kinds: ["city", "site_signal"] as const satisfies readonly CriterionKind[],
  },
  {
    id: "contact_ready",
    label: "دسترسی تماس",
    kinds: ["contact_ready"] as const satisfies readonly CriterionKind[],
  },
  {
    id: "cooperation_history",
    label: "سوابق همکاری",
    kinds: ["answer_rate", "cooperation", "deal_history", "recency", "partner", "crm_history"] as const satisfies readonly CriterionKind[],
  },
] as const;

export type DiscoveryLiveGroupId = (typeof DISCOVERY_LIVE_SCORING_GROUPS)[number]["id"];

export type DiscoveryLiveGroupScales = Record<DiscoveryLiveGroupId, number>;

export const DEFAULT_DISCOVERY_LIVE_GROUP_SCALES: DiscoveryLiveGroupScales = {
  product_fit: 100,
  evidence_trust: 100,
  need_context: 100,
  contact_ready: 100,
  cooperation_history: 100,
};

const KIND_TO_GROUP = new Map<CriterionKind, DiscoveryLiveGroupId>();
for (const g of DISCOVERY_LIVE_SCORING_GROUPS) {
  for (const k of g.kinds) KIND_TO_GROUP.set(k, g.id);
}

const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** همان منطق موتور V3 — فقط روی ردیف‌های معتبر */
export function rawFromCriterionRows(rows: CriterionEvidenceRow[]): number | null {
  const measured = rows.filter((r) => r.countsTowardValidCoverage && r.value != null);
  if (!measured.length) return null;
  const wSum = measured.reduce((s, r) => s + r.weight, 0);
  if (wSum <= 0) return null;
  const raw = measured.reduce((s, r) => s + r.weight * (r.value ?? 0), 0) / wSum;
  return clamp100(raw * 100);
}

function scaleForGroup(scales: DiscoveryLiveGroupScales, group: DiscoveryLiveGroupId | undefined): number {
  if (!group) return 1;
  const v = scales[group] ?? 100;
  if (!Number.isFinite(v) || v <= 0) return 0;
  return v / 100;
}

/** ردیف‌های need-fit با وزن‌های گروهی اسلایدر — بدون API */
export function buildLiveNeedFitRows(
  cfg: ScoringConfig,
  facts: CandidateFacts,
  scales: DiscoveryLiveGroupScales,
  baseline?: DiscoveryLiveGroupScales,
): CriterionEvidenceRow[] {
  const base = baseline ?? DEFAULT_DISCOVERY_LIVE_GROUP_SCALES;
  return cfg.criteria
    .filter((c) => c.enabled && c.mode === "bonus" && NEED_FIT_CRITERION_KINDS.has(c.kind))
  .map((c) => {
      const row = classifyCriterionEvidence(c, facts);
      const gid = KIND_TO_GROUP.get(c.kind);
      const mult =
        gid && (DISCOVERY_LIVE_SCORING_GROUPS.find((g) => g.id === gid)?.kinds as readonly string[]).includes(c.kind)
          ? scaleForGroup(scales, gid) / Math.max(scaleForGroup(base, gid), 1e-6)
          : 1;
      const weight = row.weight * mult;
      if (!(weight > 0)) return { ...row, weight: 0, countsTowardValidCoverage: false, countsTowardHistoricalCoverage: false };
      return { ...row, weight };
    })
    .filter((r) => r.weight > 0);
}

/** گروه همکاری: اگر هیچ measured معتبر نبود از مخرج حذف می‌شود (نه صفر). */
export function buildLiveCooperationRows(
  cfg: ScoringConfig,
  facts: CandidateFacts,
  scales: DiscoveryLiveGroupScales,
  baseline?: DiscoveryLiveGroupScales,
): CriterionEvidenceRow[] {
  const base = baseline ?? DEFAULT_DISCOVERY_LIVE_GROUP_SCALES;
  const coopKinds = new Set<CriterionKind>(DISCOVERY_LIVE_SCORING_GROUPS.find((g) => g.id === "cooperation_history")!.kinds);
  return cfg.criteria
    .filter((c) => c.enabled && c.mode === "bonus" && coopKinds.has(c.kind))
    .map((c) => {
      const row = classifyCriterionEvidence(c, facts);
      const mult = scaleForGroup(scales, "cooperation_history") / Math.max(scaleForGroup(base, "cooperation_history"), 1e-6);
      const weight = row.weight * mult;
      if (!(weight > 0)) return { ...row, weight: 0, countsTowardValidCoverage: false, countsTowardHistoricalCoverage: false };
      return { ...row, weight };
    })
    .filter((r) => r.weight > 0);
}

export function computeDiscoveryLiveNeedFitScore(
  cfg: ScoringConfig,
  facts: CandidateFacts,
  scales: DiscoveryLiveGroupScales = DEFAULT_DISCOVERY_LIVE_GROUP_SCALES,
  baseline?: DiscoveryLiveGroupScales,
): number | null {
  const needRows = buildLiveNeedFitRows(cfg, facts, scales, baseline).filter((r) => {
    const gid = KIND_TO_GROUP.get(r.kind);
    return gid !== "cooperation_history";
  });
  const coopRows = buildLiveCooperationRows(cfg, facts, scales, baseline);
  const hasCoopMeasured = coopRows.some((r) => r.countsTowardValidCoverage && r.value != null);
  const rows = hasCoopMeasured ? [...needRows, ...coopRows] : needRows;
  return rawFromCriterionRows(rows);
}

export function discoveryLiveScoreReason(
  cfg: ScoringConfig,
  facts: CandidateFacts,
  scales: DiscoveryLiveGroupScales = DEFAULT_DISCOVERY_LIVE_GROUP_SCALES,
  baseline?: DiscoveryLiveGroupScales,
): { score: number | null; reason: string; cooperationEmpty: boolean } {
  const needRows = buildLiveNeedFitRows(cfg, facts, scales, baseline).filter((r) => KIND_TO_GROUP.get(r.kind) !== "cooperation_history");
  const coopRows = buildLiveCooperationRows(cfg, facts, scales, baseline);
  const hasCoopMeasured = coopRows.some((r) => r.countsTowardValidCoverage && r.value != null);
  const rows = hasCoopMeasured ? [...needRows, ...coopRows] : needRows;
  const score = rawFromCriterionRows(rows);
  if (score == null) {
    return { score: null, reason: "شواهد کافی برای امتیاز نیست", cooperationEmpty: !hasCoopMeasured && coopRows.length > 0 };
  }
  const measured = rows.filter((r) => r.countsTowardValidCoverage && r.value != null && r.weight > 0);
  let top = measured[0];
  let topShare = 0;
  const wSum = measured.reduce((s, r) => s + r.weight, 0);
  for (const r of measured) {
    const share = wSum > 0 ? (r.weight * (r.value ?? 0)) / wSum : 0;
    if (share > topShare) {
      topShare = share;
      top = r;
    }
  }
  const reason = top?.note?.trim() || top?.label || "امتیاز از شواهد کشف";
  const cov = measured.reduce((s, r) => s + r.weight, 0) / Math.max(1, rows.reduce((s, r) => s + r.weight, 0));
  const coverageNote = cov < 0.45 ? " · پوشش معیارها ناکافی است" : "";
  return {
    score,
    reason: `${reason}${coverageNote}`,
    cooperationEmpty: !hasCoopMeasured && coopRows.length > 0,
  };
}

/** مرتب‌سازی کارت‌ها بر اساس امتیاز زنده و دامنه */
export function compareDiscoveryLiveCandidates(
  a: { domain: string; score: number | null },
  b: { domain: string; score: number | null },
): number {
  const sa = a.score ?? -1;
  const sb = b.score ?? -1;
  if (sb !== sa) return sb - sa;
  return a.domain.localeCompare(b.domain, "fa");
}

/** اسلایدر روی breakdown ذخیره‌شده (وقتی facts کامل نیست) */
export function breakdownSupportsLiveScoring(breakdown: BreakdownItem[] | null | undefined): boolean {
  return !!breakdown?.some((b) => b.mode === "bonus" && !b.skipped && b.value != null);
}