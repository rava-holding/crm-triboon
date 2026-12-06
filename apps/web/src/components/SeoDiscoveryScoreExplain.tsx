import { buildSeoDiscoveryScoreExplanation, faNum, type SeoDiscoveryScores } from "@triboon/shared";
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
        <p className="mt-0.5 flex justify-between gap-2 text-[10px] font-bold text-mist">
          <span className="min-w-0 truncate">{note}</span>
          <span className="shrink-0 tabular-nums">سهم {faNum(share)}٪ · ~{faNum(contribution)} در میانگین</span>
        </p>
      )}
      {missing && <p className="mt-0.5 text-[10px] font-bold text-mist">{note}</p>}
    </li>
  );
}

export function SeoDiscoveryScoreExplain({ scores, compact }: { scores: SeoDiscoveryScores; compact?: boolean }) {
  const ex = buildSeoDiscoveryScoreExplanation(scores);
  const gap = compact ? "space-y-2" : "space-y-3";
  const sumContrib = (rows: typeof ex.seoHealthRows) =>
    Math.round(rows.filter((r) => r.inFormula).reduce((s, r) => s + r.contribution, 0));

  return (
    <div className={gap}>
      <section>
        <h5 className="mb-1.5 text-[11px] font-black text-navy-deep">
          سلامت سئو {ex.seoHealthScore != null ? `· ${faNum(ex.seoHealthScore)}` : "· نامشخص/موقت"}
        </h5>
        <ul className={gap}>
          {ex.seoHealthRows.map((r) => (
            <Row key={r.key} label={r.label} score={r.criterionScore} share={r.sharePercent} contribution={r.contribution}
              status={r.statusLabel} note={r.note} missing={!r.inFormula} />
          ))}
        </ul>
        <p className="mt-1 text-[10px] font-bold text-mist">جمع سهم‌های محاسبه‌شده ≈ {faNum(sumContrib(ex.seoHealthRows))} (قبل از گرد و آستانهٔ پوشش)</p>
      </section>
      <section>
        <h5 className="mb-1.5 text-[11px] font-black text-navy-deep">
          فرصت فروش {ex.salesScore != null ? `· ${faNum(ex.salesScore)}` : "· نامشخص/موقت"}
        </h5>
        <ul className={gap}>
          {ex.salesRows.map((r) => (
            <Row key={r.key} label={r.label} score={r.criterionScore} share={r.sharePercent} contribution={r.contribution}
              status={r.statusLabel} note={r.note} missing={!r.inFormula} />
          ))}
        </ul>
        <p className="mt-1 text-[10px] font-bold text-mist">جمع سهم‌های محاسبه‌شده ≈ {faNum(sumContrib(ex.salesRows))}</p>
      </section>
      {ex.adjustments.length > 0 && (
        <section className="rounded-xl bg-gold/8 px-3 py-2">
          <h5 className="mb-1.5 text-[10.5px] font-black text-gold-deep">تعدیل پوشش و جریمه‌ها</h5>
          <ul className="space-y-1.5">
            {ex.adjustments.map((a) => (
              <li key={a.key} className="text-[10px] font-bold leading-5 text-navy/85"><span className="font-extrabold text-navy">{a.label}: </span>{a.note}</li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-[10px] font-bold leading-5 text-mist">
        توضیح بر اساس همان وزن‌ها و داده‌های لحظهٔ ذخیرهٔ امتیاز است؛ تغییر وزن در تنظیمات بدون «امتیازدهی دوباره» روی نتیجهٔ قدیمی اثر نمی‌گذارد.
      </p>
    </div>
  );
}