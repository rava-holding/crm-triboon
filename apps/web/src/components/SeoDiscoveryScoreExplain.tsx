import { buildSeoDiscoveryScoreExplanation, faNum, resolveNeedFitDisplay, type SeoDiscoveryScores } from "@triboon/shared";
import { HoverTip } from "./ui";

function Row({ label, score, share, contribution, status, note, missing }: {
  label: string; score: number | null; share: number; contribution: number; status: string; note: string; missing?: boolean;
}) {
  const pct = score != null ? score : null;
  const width = pct != null ? Math.max(0, Math.min(100, pct)) : 0;
  return (
    <li className={missing ? "opacity-65" : ""}>
      <div className="flex items-baseline justify-between gap-2 text-[10.5px] font-extrabold text-navy">
        <HoverTip text={note}>
          <span className="cursor-help border-b border-dotted border-mist/50">{label}</span>
        </HoverTip>
        {missing ? <span className="shrink-0 text-mist">{status}</span>
          : pct != null ? <span className="shrink-0 tabular-nums"><b className="text-[11px] font-black text-navy-deep">{faNum(pct)}</b><span className="text-mist"> از ۱۰۰</span></span>
          : <span className="shrink-0 text-mist">{status}</span>}
      </div>
      {!missing && pct != null && (
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface">
          <div className="h-full rounded-full bg-vio/80" style={{ width: `${width}%` }} />
        </div>
      )}
      {!missing && share > 0 && (
        <p className="mt-0.5 text-[10px] font-bold text-mist">
          سهم در میانگین: {faNum(share)}٪ (حدود {faNum(contribution)} نمره)
        </p>
      )}
      {missing && <p className="mt-0.5 text-[10px] font-bold text-mist">{note}</p>}
    </li>
  );
}

function salesSummary(ex: ReturnType<typeof buildSeoDiscoveryScoreExplanation>): string[] {
  const lines: string[] = [];
  const top = [...ex.salesRows].filter((r) => r.inFormula).sort((a, b) => b.contribution - a.contribution).slice(0, 2);
  if (ex.salesScore != null) lines.push(`شاخص فرصت فروش: ${faNum(ex.salesScore)} از ۱۰۰.`);
  for (const r of top) lines.push(`«${r.label}» با نمرهٔ ${faNum(r.criterionScore ?? 0)} بیشترین سهم را دارد.`);
  const miss = ex.salesRows.filter((r) => !r.inFormula);
  if (miss.some((r) => r.key === "purchaseContext")) lines.push("سوابق خرید تریبون نامشخص است؛ در امتیاز اشتباه گرفته نشده.");
  for (const a of ex.adjustments) {
    if (a.note) lines.push(a.note);
  }
  return lines;
}

export function SeoDiscoveryScoreExplain({ scores, compact, legacyScore }: { scores: SeoDiscoveryScores; compact?: boolean; legacyScore?: number }) {
  const ex = buildSeoDiscoveryScoreExplanation(scores);
  const needFit = resolveNeedFitDisplay(scores, legacyScore ?? 0);
  const gap = compact ? "space-y-2" : "space-y-3";
  const sumContrib = (rows: typeof ex.seoHealthRows) =>
    Math.round(rows.filter((r) => r.inFormula).reduce((s, r) => s + r.contribution, 0));

  return (
    <div className={gap}>
      <div className="rounded-xl bg-surface/60 px-3 py-2.5">
        <h5 className="text-[10.5px] font-black text-navy-deep">خلاصه برای کارشناس فروش</h5>
        <ul className="mt-1.5 list-disc space-y-1 ps-4 text-[11px] font-bold leading-5 text-navy/85">
          {salesSummary(ex).map((l) => <li key={l}>{l}</li>)}
          {needFit.showRing && needFit.score != null && (
            <li>تطابق با نیاز: {faNum(needFit.score)} — بر اساس معیارهای ذخیره‌شده در همین کشف.</li>
          )}
          {ex.seoHealthScore != null && (
            <li>شاخص سلامت سئو: {faNum(ex.seoHealthScore)} — کیفیت فنی و محتوای سایت در تحلیل موجود.</li>
          )}
        </ul>
      </div>
      <details className="group rounded-xl border border-navy/10 bg-panel/40 px-3 py-2">
        <summary className="cursor-pointer list-none text-[10.5px] font-black text-vio [&::-webkit-details-marker]:hidden">
          جزئیات فنی محاسبه
          <span className="ms-1 text-mist transition group-open:rotate-180" aria-hidden>▾</span>
        </summary>
        <div className="mt-3 space-y-3 pb-1">
          <section>
            <h6 className="mb-1.5 text-[10.5px] font-black text-navy-deep">
              سلامت سئو {ex.seoHealthScore != null ? `· ${faNum(ex.seoHealthScore)}` : "· نامشخص/موقت"}
            </h6>
            <ul className={gap}>
              {ex.seoHealthRows.map((r) => (
                <Row key={r.key} label={r.label} score={r.criterionScore} share={r.sharePercent} contribution={r.contribution}
                  status={r.statusLabel} note={r.note} missing={!r.inFormula} />
              ))}
            </ul>
            <p className="mt-1 text-[10px] font-bold text-mist">جمع سهم‌های محاسبه‌شده ≈ {faNum(sumContrib(ex.seoHealthRows))}</p>
          </section>
          <section>
            <h6 className="mb-1.5 text-[10.5px] font-black text-navy-deep">
              فرصت فروش {ex.salesScore != null ? `· ${faNum(ex.salesScore)}` : "· نامشخص/موقت"}
            </h6>
            <ul className={gap}>
              {ex.salesRows.map((r) => (
                <Row key={r.key} label={r.label} score={r.criterionScore} share={r.sharePercent} contribution={r.contribution}
                  status={r.statusLabel} note={r.note} missing={!r.inFormula} />
              ))}
            </ul>
            <p className="mt-1 text-[10px] font-bold text-mist">جمع سهم‌های محاسبه‌شده ≈ {faNum(sumContrib(ex.salesRows))}</p>
          </section>
          {ex.adjustments.length > 0 && (
            <section className="rounded-lg bg-gold/8 px-2.5 py-2">
              <h6 className="mb-1 text-[10px] font-black text-gold-deep">تعدیل پوشش</h6>
              <ul className="space-y-1">
                {ex.adjustments.map((a) => (
                  <li key={a.key} className="text-[10px] font-bold text-navy/85">{a.label}: {a.note}</li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-[10px] font-bold leading-5 text-mist">
            بر اساس وزن‌های همان لحظهٔ ذخیرهٔ امتیاز؛ تغییر وزن بدون امتیازدهی دوباره روی نتیجهٔ قدیمی اثر نمی‌گذارد.
          </p>
        </div>
      </details>
    </div>
  );
}