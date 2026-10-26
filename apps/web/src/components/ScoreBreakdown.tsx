import { faNum } from "@triboon/shared";
import type { Bar } from "../lib/scoring";

/** «چرا این امتیاز؟»: هر معیار با نوار، امتیاز از سهمش و توضیح کوتاه. معیارهای ردشده کم‌رنگ و جریمه‌ها قرمزند. */
export function ScoreBreakdown({ bars, compact }: { bars: Bar[]; compact?: boolean }) {
  return (
    <ul className={compact ? "space-y-1.5" : "space-y-2.5"}>
      {bars.map((b, i) => (
        <li key={`${b.label}-${i}`} className={b.skipped ? "opacity-50" : ""}>
          <div className="flex items-baseline justify-between gap-2 text-[10.5px] font-extrabold text-navy">
            <span className="min-w-0 truncate">{b.mode === "required" ? "🔒 " : ""}{b.label}</span>
            {b.skipped ? <span className="shrink-0 text-mist">در محاسبه نیامد</span>
              : b.mode === "required" ? <span className="shrink-0 text-mist">شرط الزامی</span>
              : <span className={`shrink-0 tabular-nums ${b.negative ? "text-rose-soft" : ""}`}>{b.negative ? "−" : ""}{faNum(b.value)}{b.mode === "bonus" ? ` از ${faNum(b.max)}` : ""}</span>}
          </div>
          {!b.skipped && b.mode !== "required" && (
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface">
              <div className={`h-full rounded-full ${b.negative ? "bg-rose-soft" : "bg-mint"}`} style={{ width: `${b.max ? Math.min(100, (b.value / b.max) * 100) : 0}%` }} />
            </div>
          )}
          {b.note && <p className="mt-0.5 text-[10px] font-bold text-mist">{b.note}</p>}
        </li>
      ))}
    </ul>
  );
}
