import { RotateCcw, SlidersHorizontal, X } from "lucide-react";
import {
  DEFAULT_DISCOVERY_LIVE_GROUP_SCALES,
  DISCOVERY_LIVE_SCORING_GROUPS,
  compareDiscoveryLiveCandidates,
  discoveryCandidateFactsForPreview,
  discoveryLiveScoreReason,
  faNum,
  type DiscoveryLiveGroupId,
  type DiscoveryLiveGroupScales,
  type DiscoveryPreviewCandidateInput,
  type ScoringConfig,
} from "@triboon/shared";
import { RangeField } from "./controls";

export type LiveScoringCandidate = DiscoveryPreviewCandidateInput & { id: number };

export type DiscoveryLiveView = {
  scores: Map<number, number | null>;
  reasons: Map<number, string>;
  order: number[];
};

/** امتیاز و ترتیب زنده از breakdown ذخیره‌شده — همان render والد را به‌روز می‌کند */
export function computeDiscoveryLiveView(
  cfg: ScoringConfig | null,
  candidates: LiveScoringCandidate[],
  scales: DiscoveryLiveGroupScales,
): DiscoveryLiveView {
  if (!cfg) return { scores: new Map(), reasons: new Map(), order: [] };
  const baseline = DEFAULT_DISCOVERY_LIVE_GROUP_SCALES;
  const scored = candidates.map((c) => {
    const built = discoveryCandidateFactsForPreview(c);
    if (!built) {
      return { id: c.id, domain: c.domain, score: null as number | null, reason: "شواهد کافی برای تنظیم زنده نیست" };
    }
    const { score, reason } = discoveryLiveScoreReason(cfg, built.facts, scales, baseline);
    return { id: c.id, domain: c.domain, score, reason };
  });
  const order = [...scored].sort((a, b) => compareDiscoveryLiveCandidates(a, b)).map((x) => x.id);
  return {
    scores: new Map(scored.map((x) => [x.id, x.score])),
    reasons: new Map(scored.map((x) => [x.id, x.reason])),
    order,
  };
}

export function DiscoveryLiveScoringPanel({
  open,
  onOpenChange,
  scales,
  onScalesChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  scales: DiscoveryLiveGroupScales;
  onScalesChange: (scales: DiscoveryLiveGroupScales) => void;
}) {
  const setGroup = (id: DiscoveryLiveGroupId, v: number) => {
    onScalesChange({ ...scales, [id]: v });
  };
  const tweaked = DISCOVERY_LIVE_SCORING_GROUPS.some((g) => scales[g.id] !== DEFAULT_DISCOVERY_LIVE_GROUP_SCALES[g.id]);

  if (!open) return null;

  return (
    <aside
      dir="rtl"
      className="glass sticky top-20 flex h-[min(70vh,34rem)] w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-vio/15 bg-linear-to-b from-panel/95 to-panel/75 shadow-[0_12px_40px_-16px_rgba(0,0,0,0.45)] sm:w-80 lg:w-[21rem]"
      aria-label="معیارهای امتیازدهی زنده"
    >
      <div className="flex items-start justify-between gap-2 border-b border-navy/6 bg-surface/30 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11.5px] font-black text-navy-deep">
            <span className="grid size-7 place-items-center rounded-lg bg-vio/12 text-vio">
              <SlidersHorizontal size={13} aria-hidden />
            </span>
            معیارهای امتیاز
          </div>
          <p className="mt-1 text-[9px] font-bold leading-snug text-mist/90">
            فقط نمایش همین صفحه · کارت‌ها و رتبه‌بندی همان لحظه عوض می‌شوند
          </p>
        </div>
        <button type="button" onClick={() => onOpenChange(false)} className="grid size-7 shrink-0 place-items-center rounded-full text-mist hover:bg-surface" aria-label="بستن پنل">
          <X size={15} />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto scroll-thin p-2.5">
        {DISCOVERY_LIVE_SCORING_GROUPS.map((g) => {
          const v = scales[g.id];
          const active = v !== 100;
          return (
            <div
              key={g.id}
              className={`rounded-xl border px-2.5 py-2 transition-colors ${active ? "border-vio/25 bg-vio/6" : "border-navy/6 bg-surface/25"}`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-black text-navy-deep">{g.label}</span>
                <span className={`text-[10px] font-black tabular-nums ${active ? "text-vio" : "text-mist"}`}>{faNum(v)}٪</span>
              </div>
              <RangeField min={0} max={200} step={5} value={v} onChange={(n) => setGroup(g.id, n)} label={g.label} />
              <p className="mt-1 truncate text-[8px] font-bold text-mist/70" title={g.kinds.join(", ")}>
                {g.kinds.join(" · ")}
              </p>
            </div>
          );
        })}
      </div>
      <div className="border-t border-navy/6 bg-surface/20 px-2.5 py-2">
        <button
          type="button"
          disabled={!tweaked}
          className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-navy/8 bg-panel/80 px-2 py-1.5 text-[10px] font-black text-navy-deep transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => onScalesChange({ ...DEFAULT_DISCOVERY_LIVE_GROUP_SCALES })}
        >
          <RotateCcw size={11} aria-hidden />
          بازگشت به امتیاز کشف
        </button>
      </div>
    </aside>
  );
}