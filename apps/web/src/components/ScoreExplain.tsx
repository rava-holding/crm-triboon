import {
  classifyCriterionOutcome,
  criterionDataSourceText,
  criterionDefinition,
  criterionScorePercent,
  CRITERION_KIND_LABELS,
  effectiveWeightSharePercent,
  faNum,
  OUTCOME_CATEGORY_LABELS,
  profileWeightSharePercent,
  relatedDataSourceIds,
  scoreCoverageFromBreakdown,
  contributionToFinalScore,
  summarizeScoreCalculation,
  type BreakdownItem,
  type ScoreCalculationSummary,
  type SupplierDataSource,
} from "@triboon/shared";

const round1 = (n: number) => Math.round(n * 10) / 10;

const CATEGORY_TONE: Record<string, string> = {
  computed: "text-growth-deep bg-growth/10",
  no_history: "text-mist bg-surface",
  not_applicable: "text-mist bg-surface",
  insufficient: "text-gold-deep bg-gold/12",
  unchecked: "text-vio bg-vio/10",
  timeout: "text-gold-deep bg-gold/12",
  service_error: "text-rose-deep bg-rose-soft/10",
  neutral: "text-mist bg-surface",
  disabled: "text-mist/70 bg-surface/50",
  negative: "text-rose-deep bg-rose-soft/10",
};

export interface ScoreExplainProps {
  score: number;
  breakdown: BreakdownItem[];
  dataSources?: SupplierDataSource[];
  seoNote?: string | null;
  compact?: boolean;
}

export function ScoreExplain({ score, breakdown, dataSources, seoNote, compact }: ScoreExplainProps) {
  if (!breakdown.length) {
    return <p className="rounded-xl bg-surface/60 px-3 py-2 text-[11px] font-bold text-mist">ریز امتیاز برای این مورد ذخیره نشده است.</p>;
  }

  const cov = scoreCoverageFromBreakdown(breakdown);
  const calc = summarizeScoreCalculation(breakdown, score);
  const activeRows = breakdown.filter((b) => b.mode === "bonus" && !b.skipped);
  const penalties = breakdown.filter((b) => b.mode === "penalty");
  const skipped = breakdown.filter((b) => b.skipped);

  const weightPct = Math.round(cov.weightCoverage * 100);

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      <ScoreOverview
        score={score}
        computedCount={cov.computedBonusCount}
        activeCount={cov.activeBonusCount}
        weightPct={weightPct}
        lowData={cov.lowData}
        compact={compact}
      />

      {calc.reconstructionOk ? <CalcSummary calc={calc} /> : calc.reconstructionNote ? <p className="rounded-xl bg-surface/60 px-3 py-2 text-[10.5px] font-bold text-mist">{calc.reconstructionNote}</p> : null}

      <section>
        <h5 className="mb-2 text-[11px] font-black text-navy-deep">معیارهای محاسبه‌شده</h5>
        <ul className="space-y-2.5">
          {activeRows.map((b) => <Row key={b.id} b={b} breakdown={breakdown} calc={calc} dataSources={dataSources} seoNote={seoNote} />)}
          {penalties.map((b) => <Row key={b.id} b={b} breakdown={breakdown} calc={calc} dataSources={dataSources} seoNote={seoNote} />)}
        </ul>
      </section>

      {skipped.length > 0 && (
        <section>
          <h5 className="mb-2 text-[11px] font-black text-navy-deep">نیامده در میانگین</h5>
          <ul className="space-y-2">
            {skipped.map((b) => <SkipRow key={b.id} b={b} seoNote={seoNote} />)}
          </ul>
        </section>
      )}
    </div>
  );
}

function ScoreOverview({
  score,
  computedCount,
  activeCount,
  weightPct,
  lowData,
  compact,
}: {
  score: number;
  computedCount: number;
  activeCount: number;
  weightPct: number;
  lowData: boolean;
  compact?: boolean;
}) {
  return (
    <section
      className={`rounded-2xl border border-navy/10 bg-gradient-to-b from-panel to-surface/40 p-4 dark:border-navy/20 dark:from-panel dark:to-surface/25 ${compact ? "p-3" : ""}`}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-extrabold tracking-wide text-mist">امتیاز نهایی</p>
          <p className="mt-0.5 tabular-nums text-[28px] font-black leading-none text-navy-deep sm:text-[32px]">
            {faNum(score)}
            <span className="ms-1 text-[13px] font-bold text-mist">از ۱۰۰</span>
          </p>
        </div>
        {lowData && (
          <span className="rounded-full border border-gold/30 bg-gold/15 px-2.5 py-1 text-[10px] font-extrabold text-gold-deep">
            ارزیابی با داده محدود
          </span>
        )}
      </div>
      <dl className={`mt-4 grid gap-2 sm:grid-cols-2 ${compact ? "mt-3" : ""}`}>
        <div className="rounded-xl bg-surface/70 px-3 py-2.5 dark:bg-surface/50">
          <dt className="text-[9.5px] font-extrabold text-mist">معیار در میانگین</dt>
          <dd className="mt-0.5 text-[15px] font-black tabular-nums text-navy-deep">
            {faNum(computedCount)}
            <span className="text-[12px] font-bold text-mist"> از {faNum(activeCount)} فعال</span>
          </dd>
        </div>
        <div className="rounded-xl bg-surface/70 px-3 py-2.5 dark:bg-surface/50">
          <dt className="text-[9.5px] font-extrabold text-mist">پوشش وزنی</dt>
          <dd className="mt-0.5 text-[15px] font-black tabular-nums text-navy-deep">
            {faNum(weightPct)}
            <span className="text-[12px] font-bold text-mist">٪</span>
          </dd>
        </div>
      </dl>
    </section>
  );
}

function CalcSummary({ calc }: { calc: ReturnType<typeof summarizeScoreCalculation> }) {
  return (
    <section className="rounded-2xl border border-navy/10 bg-panel/80 p-3 dark:border-navy/20 dark:bg-panel">
      <h5 className="text-[11px] font-black text-navy-deep">خلاصهٔ محاسبه</h5>
      <ul className="mt-2 space-y-1 text-[10.5px] font-bold text-navy/85">
        <li className="flex justify-between gap-2">
          <span>جمع سهم‌های میانگین اولیه</span>
          <span className="tabular-nums">{calc.sumBasePoints != null ? faNum(calc.sumBasePoints) : faNum(calc.baseWeightedAverage ?? 0)}</span>
        </li>
        <li className="flex justify-between gap-2"><span>ضریب تعدیل (پوشش داده)</span><span className="tabular-nums">× {faNum(calc.adjustmentFactor!)}</span></li>
        {calc.penaltyTotal > 0 && <li className="flex justify-between gap-2 text-rose-deep"><span>جریمه</span><span>−{faNum(calc.penaltyTotal)}</span></li>}
        <li className="flex justify-between gap-2"><span>قبل از گرد کردن</span><span className="tabular-nums">{calc.unroundedComposite != null ? faNum(calc.unroundedComposite) : "—"}</span></li>
        <li className="flex justify-between gap-2 border-t border-navy/8 pt-1 font-extrabold text-navy-deep"><span>امتیاز نهایی (گردشده)</span><span className="tabular-nums">{faNum(calc.roundedFinal)}</span></li>
      </ul>
    </section>
  );
}

function stripNote(note: string) {
  return note.replace(/\s*\(در محاسبه نیامد\)\s*$/u, "").replace(/\s*\(امتیاز خنثی\)\s*$/u, "").trim();
}

function Row({ b, breakdown, calc, dataSources, seoNote }: { b: BreakdownItem; breakdown: BreakdownItem[]; calc: ScoreCalculationSummary; dataSources?: SupplierDataSource[]; seoNote?: string | null }) {
  const pct = criterionScorePercent(b);
  const prof = profileWeightSharePercent(b.weight, breakdown);
  const eff = effectiveWeightSharePercent(b.weight, breakdown);
  const baseContrib = b.mode === "penalty" ? -Math.abs(b.points) : round1(b.points);
  const finalContrib =
    calc.reconstructionOk && calc.adjustmentFactor != null && b.mode === "bonus" && !b.skipped
      ? contributionToFinalScore(baseContrib, calc.adjustmentFactor)
      : null;
  const { statusLabel } = classifyCriterionOutcome(b, { seoNote: b.kind === "seo_activity" ? seoNote : undefined });
  const present = dataSources?.filter((d) => relatedDataSourceIds(b.kind).includes(d.id) && d.present).map((d) => d.label) ?? [];

  return (
    <li className="rounded-xl border border-navy/10 bg-panel px-3 py-2.5">
      <div className="flex justify-between gap-2">
        <div>
          <div className="text-[11.5px] font-black text-navy-deep">{b.label}</div>
          <div className="text-[9.5px] text-mist">{CRITERION_KIND_LABELS[b.kind]}</div>
        </div>
        {pct != null && <div className="font-black tabular-nums text-navy-deep">{faNum(pct)}<span className="text-[10px] text-mist">/۱۰۰</span></div>}
      </div>
      <p className="mt-1 text-[10px] leading-5 text-mist">{criterionDefinition(b.kind, b.label)}</p>
      <p className="mt-2 text-[10px] text-navy/85">
        وضعیت: {statusLabel} · وزن {faNum(b.weight)} ({faNum(prof)}٪ پروفایل)
        {!b.skipped && b.mode === "bonus" ? ` · سهم مؤثر ${faNum(eff)}٪ · میانگین اولیه +${faNum(baseContrib)}` : ""}
        {finalContrib != null ? ` · امتیاز نهایی +${faNum(finalContrib)}` : ""}
      </p>
      <p className="mt-1 text-[10px] text-mist">منبع: {criterionDataSourceText(b.kind)}{present.length ? ` · شواهد: ${present.join("، ")}` : ""}</p>
      {b.note && <p className="mt-1 text-[10px] font-extrabold text-navy">دلیل: {stripNote(b.note)}</p>}
    </li>
  );
}

function SkipRow({ b, seoNote }: { b: BreakdownItem; seoNote?: string | null }) {
  const { category, statusLabel } = classifyCriterionOutcome(b, { seoNote: b.kind === "seo_activity" ? seoNote : undefined });
  return (
    <li className="rounded-xl border border-navy/8 bg-surface/40 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-extrabold text-navy">{b.label}</span>
        <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold ${CATEGORY_TONE[category]}`}>{statusLabel}</span>
      </div>
      <p className="mt-1 text-[10px] text-mist">{b.note ? stripNote(b.note) : "بدون توضیح"} — در میانگین نیامد (نه صفر).</p>
      <p className="mt-0.5 text-[9.5px] text-mist">{OUTCOME_CATEGORY_LABELS[category]}</p>
    </li>
  );
}