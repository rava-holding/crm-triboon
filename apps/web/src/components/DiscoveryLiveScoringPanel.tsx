import { useEffect, useMemo, useState } from "react";
import { RotateCcw, SlidersHorizontal, X } from "lucide-react";
import {
  DEFAULT_DISCOVERY_LIVE_GROUP_SCALES,
  DISCOVERY_LIVE_SCORING_GROUPS,
  compareDiscoveryLiveCandidates,
  discoveryCandidateFactsForPreview,
  discoveryLiveScoreReason,
  type DiscoveryLiveGroupId,
  type DiscoveryLiveGroupScales,
  type DiscoveryPreviewCandidateInput,
  type ScoringConfig,
} from "@triboon/shared";
import { RangeField } from "./controls";

export type LiveScoringCandidate = DiscoveryPreviewCandidateInput & { id: number };

export function DiscoveryLiveScoringPanel({
  open,
  onOpenChange,
  cfg,
  candidates,
  onLiveViewChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cfg: ScoringConfig | null;
  candidates: LiveScoringCandidate[];
  onLiveViewChange: (view: { scores: Map<number, number | null>; reasons: Map<number, string>; order: number[] }) => void;
}) {
  const [scales, setScales] = useState<DiscoveryLiveGroupScales>({ ...DEFAULT_DISCOVERY_LIVE_GROUP_SCALES });
  const baseline = DEFAULT_DISCOVERY_LIVE_GROUP_SCALES;

  const view = useMemo(() => {
    if (!cfg) return { scores: new Map<number, number | null>(), reasons: new Map<number, string>(), order: [] as number[] };
    const scored = candidates
      .map((c) => {
        const built = discoveryCandidateFactsForPreview(c);
        if (!built) return { id: c.id, domain: c.domain, score: c.breakdown?.length ? null : null, reason: "شواهد کافی برای تنظیم زنده نیست" };
        const { score, reason } = discoveryLiveScoreReason(cfg, built.facts, scales, baseline);
        return { id: c.id, domain: c.domain, score, reason };
      })
      .filter((x) => x.score != null || x.reason);
    const order = [...scored].sort((a, b) => compareDiscoveryLiveCandidates(a, b)).map((x) => x.id);
    const scores = new Map(scored.map((x) => [x.id, x.score]));
    const reasons = new Map(scored.map((x) => [x.id, x.reason]));
    return { scores, reasons, order };
  }, [cfg, candidates, scales, baseline]);

  useEffect(() => {
    onLiveViewChange(view);
  }, [view, onLiveViewChange]);

  const setGroup = (id: DiscoveryLiveGroupId, v: number) => {
    setScales((s) => ({ ...s, [id]: v }));
  };

  if (!open) return null;

  return (
    <aside
      dir="rtl"
      className="glass sticky top-20 flex h-[min(70vh,36rem)] w-full shrink-0 flex-col rounded-2xl border border-navy/10 bg-panel/80 p-3 sm:w-80 lg:w-[22rem]"
      aria-label="معیارهای امتیازدهی زنده"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px] font-black text-navy-deep">
          <SlidersHorizontal size={15} aria-hidden />
          معیارهای امتیاز
        </div>
        <button type="button" onClick={() => onOpenChange(false)} className="grid size-8 place-items-center rounded-full text-mist hover:bg-surface" aria-label="بستن پنل">
          <X size={16} />
        </button>
      </div>
      <p className="mb-3 text-[10px] font-bold leading-5 text-mist">وزن گروه‌ها فقط روی نمایش همین صفحه است؛ snapshot کشف دست نمی‌خورد.</p>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto scroll-thin pe-0.5">
        {DISCOVERY_LIVE_SCORING_GROUPS.map((g) => (
          <div key={g.id}>
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-black text-navy-deep">{g.label}</span>
              <span className="text-[10px] font-bold text-mist">{g.kinds.join(" · ")}</span>
            </div>
            <RangeField min={0} max={200} step={5} value={scales[g.id]} onChange={(v) => setGroup(g.id, v)} label={g.label} />
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 border-t border-navy/8 pt-3">
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-full bg-surface px-3 py-1.5 text-[10.5px] font-black text-navy-deep hover:bg-navy/8"
          onClick={() => setScales({ ...DEFAULT_DISCOVERY_LIVE_GROUP_SCALES })}
        >
          <RotateCcw size={12} aria-hidden />
          بازگشت به امتیاز کشف
        </button>
      </div>
    </aside>
  );
}