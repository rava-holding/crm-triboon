import { faNum } from "@triboon/shared";
import { ScoreRing } from "../ui";

export function SupplierMetricRing({
  score,
  fallbackLabel,
  size = 44,
  stroke = 4,
  caption,
}: {
  score: number | null;
  fallbackLabel: string;
  size?: number;
  stroke?: number;
  caption: string;
}) {
  return (
    <div className="flex shrink-0 flex-col items-center gap-0.5">
      {score != null ? (
        <ScoreRing score={score} size={size} stroke={stroke} />
      ) : (
        <div
          className="grid place-items-center rounded-full border-2 border-dashed border-navy/15 bg-surface/80 px-1.5 text-center text-[10px] font-extrabold leading-3.5 text-mist"
          style={{ width: size, height: size }}
          aria-label={`${caption}: ${fallbackLabel}`}
        >
          <span>{fallbackLabel === "تحلیل نشده" || fallbackLabel.length <= 8 ? fallbackLabel : fallbackLabel.slice(0, 7) + "…"}</span>
        </div>
      )}
      <span className="max-w-[5rem] text-center text-[9.5px] font-bold leading-3.5 text-mist">{caption}</span>
    </div>
  );
}

export function SupplierMetricInline({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 text-center">
      <div className="text-[9px] font-bold text-mist">{label}</div>
      <div className="truncate text-[11px] font-black tabular-nums text-navy-deep">{value}</div>
    </div>
  );
}

export function formatMetricValue(score: number | null, label: string): string {
  return score != null ? faNum(score) : label;
}