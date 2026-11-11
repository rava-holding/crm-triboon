import { faNum, type BreakdownItem } from "@triboon/shared";
import { confidenceFrom, type Bar } from "../lib/scoring";

/** «چرا این امتیاز؟»: هر معیار با نوار، امتیاز از سهمش و توضیح کوتاه. معیارهای ردشده کم‌رنگ و جریمه‌ها قرمزند. */
export function ScoreBreakdown({ bars, compact }: { bars: Bar[]; compact?: boolean }) {
  const gap = compact ? "space-y-1.5" : "space-y-2.5";
  const active = bars.filter((b) => !b.skipped);
  const skipped = bars.filter((b) => b.skipped);
  return (
    <div className={gap}>
      <ul className={gap}>{active.map((b, i) => <BarRow key={`${b.label}-${i}`} b={b} />)}</ul>
      {skipped.length > 0 && (
        <details className="group rounded-xl bg-surface/40 px-3 py-2">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[10.5px] font-extrabold text-mist">
            <span>{faNum(skipped.length)} معیار بدون داده (در محاسبه نیامد)</span>
            <span aria-hidden className="transition group-open:rotate-180">▾</span>
          </summary>
          <ul className={`mt-2 ${gap}`}>{skipped.map((b, i) => <BarRow key={`${b.label}-${i}`} b={b} />)}</ul>
        </details>
      )}
    </div>
  );
}

function BarRow({ b }: { b: Bar }) {
  return (
    <li className={b.skipped ? "opacity-60" : ""}>
      <div className="flex items-baseline justify-between gap-2 text-[10.5px] font-extrabold text-navy">
        <span className="min-w-0 truncate">{b.mode === "required" ? "🔒 " : ""}{b.label}</span>
        {b.skipped ? <span className="shrink-0 text-mist">در محاسبه نیامد</span>
          : b.mode === "required" ? <span className="shrink-0 text-mist">شرط الزامی</span>
          : b.pct != null ? <span className="shrink-0 tabular-nums"><b className="text-[11.5px] font-black text-navy-deep">{faNum(b.pct)}</b><span className="text-mist"> از ۱۰۰</span></span>
          : <span className={`shrink-0 tabular-nums ${b.negative ? "text-rose-soft" : ""}`}>{b.negative ? "−" : ""}{faNum(b.value)}{b.mode === "bonus" ? ` از ${faNum(b.max)}` : ""}</span>}
      </div>
      {!b.skipped && b.mode !== "required" && (
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface">
          <div className={`h-full rounded-full ${b.negative ? "bg-rose-soft" : "bg-mint"}`} style={{ width: `${b.pct != null ? Math.max(0, Math.min(100, b.pct)) : b.max ? Math.min(100, (b.value / b.max) * 100) : 0}%` }} />
        </div>
      )}
      {(b.note || (b.share != null && !b.skipped)) && (
        <p className="mt-0.5 flex items-baseline justify-between gap-2 text-[10px] font-bold text-mist">
          <span className="min-w-0">{b.note}</span>
          {b.share != null && !b.skipped && <span className="shrink-0">وزن {faNum(b.share)}٪</span>}
        </p>
      )}
    </li>
  );
}

/** جمع‌بندی زیر ریز امتیاز: امتیاز نهایی میانگین وزنیِ نمرهٔ معیارهاست؛ اگر داده کم بود ضریب اعتماد هم گفته می‌شود. */
export function ScoreSummary({ items, score }: { items: BreakdownItem[]; score: number }) {
  const { confidence, coverage } = confidenceFrom(items);
  return (
    <div className="mt-3 rounded-xl bg-surface/60 px-3 py-2 text-[10.5px] font-bold leading-5 text-mist">
      <div className="flex items-center justify-between text-navy">
        <span className="font-extrabold">امتیاز نهایی (میانگین وزنی معیارها)</span>
        <span className="tabular-nums"><b className="text-[12px] font-black text-navy-deep">{faNum(score)}</b> از ۱۰۰</span>
      </div>
      {confidence < 1 && <p className="mt-1">داده فقط برای {faNum(Math.round(coverage * 100))}٪ وزن معیارها بود، پس امتیاز در ضریب {faNum(confidence)} ضرب شد تا یک معیارِ تنها نتواند ۱۰۰ بدهد.</p>}
    </div>
  );
}
