import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, CircleAlert, Loader2, List, Radar, ScrollText } from "lucide-react";
import {
  discoveryCompletionPercent,
  discoveryOpsSummaryFromTelemetry,
  discoveryQuotaFromJob,
  discoveryStopNarrative,
  faNum,
  normalizeProgress,
  type DiscoveryQuotaSnapshot,
  type DiscoveryStopNarrative,
  type ShortageJobView,
} from "@triboon/shared";
import { Modal, ScoreRing } from "./ui";

type Props = {
  open: boolean;
  job: ShortageJobView | null;
  onClose: () => void;
  liveQueuedTotal?: number | null;
  onViewResults?: () => void;
  onContinueFill?: () => void;
  continuePending?: boolean;
  agentMode?: boolean;
  running?: boolean;
  /** تکمیل کسری با snapshot تنظیمات و نیاز اجرای مرجع */
  continuationFromPrior?: boolean;
};

function MetricRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-navy/8 bg-surface/40 px-3 py-2.5">
      <span className="text-[11px] font-bold text-mist">{label}</span>
      <span className="text-[13px] font-black tabular-nums text-navy-deep">{value}</span>
    </div>
  );
}

function ShortageHeader({ toneIcon, headline }: { toneIcon: ReactNode; headline: string }) {
  return (
    <div className="flex items-start gap-3">
      {toneIcon}
      <div className="min-w-0">
        <h3 className="pe-8 text-[15px] font-black leading-7 text-navy-deep">گزارش تکمیل کشف هوشمند</h3>
        <p className="mt-0.5 text-[11px] font-extrabold text-vio">{headline}</p>
      </div>
    </div>
  );
}

function QuotaFigures({ quota, pct }: { quota: DiscoveryQuotaSnapshot; pct: number }) {
  return (
    <div className="grid grid-cols-[auto,1fr] gap-3 sm:gap-4">
      <ScoreRing score={pct} size={64} stroke={6} />
      <div className="grid gap-2 sm:grid-cols-3">
        <MetricRow label="تعداد درخواستی" value={faNum(quota.requested)} />
        <MetricRow label="تازه در این اجرا" value={faNum(quota.queuedTotal)} />
        <MetricRow label="باقی‌مانده" value={faNum(quota.gap)} />
      </div>
    </div>
  );
}

function OpsGrid({ ops }: { ops: ReturnType<typeof discoveryOpsSummaryFromTelemetry> }) {
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2">
        {ops.uniqueDomains != null ? <MetricRow label="دامنهٔ یکتا" value={faNum(ops.uniqueDomains)} /> : null}
        {ops.searchPhrasesMain != null ? <MetricRow label="عبارت جست‌وجو (اصلی)" value={faNum(ops.searchPhrasesMain)} /> : null}
        {ops.searchPhrasesSupplement != null ? <MetricRow label="عبارت تکمیلی" value={faNum(ops.searchPhrasesSupplement)} /> : null}
        {ops.searchPagesExtra != null && ops.searchPagesExtra > 0 ? (
          <MetricRow label="صفحات تکمیلی گوگل" value={faNum(ops.searchPagesExtra)} />
        ) : null}
        {ops.duplicates != null ? <MetricRow label="تکراری / قبلاً در صف" value={faNum(ops.duplicates)} /> : null}
      </div>
      {ops.rejects.length > 0 ? (
        <div className="mt-2 rounded-xl border border-navy/8 bg-surface/30 px-3 py-2">
          <p className="mb-1.5 text-[10px] font-black text-navy-deep">ردشده‌ها</p>
          <ul className="space-y-1 text-[10px] font-bold text-mist">
            {ops.rejects.map((r) => (
              <li key={r.key} className="flex justify-between gap-2">
                <span>{r.label}</span>
                <span className="font-black text-navy tabular-nums">{faNum(r.count)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

function ShortageFooter({
  narrative,
  onClose,
  onViewResults,
  onContinueFill,
  continuePending,
}: {
  narrative: DiscoveryStopNarrative;
  onClose: () => void;
  onViewResults?: () => void;
  onContinueFill?: () => void;
  continuePending?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      {narrative.fillGapCaution && narrative.canFillGap ? (
        <p className="w-full text-[10px] font-bold leading-5 text-gold-deep">{narrative.fillGapCaution}</p>
      ) : null}
      {narrative.fillGapBlockReason && !narrative.canFillGap ? (
        <p className="w-full text-[10px] font-bold leading-5 text-mist">{narrative.fillGapBlockReason}</p>
      ) : null}
      <button type="button" onClick={onClose} className="btn-ghost order-2 px-4 py-2 text-[11.5px] sm:order-1">
        بستن
      </button>
      {onViewResults ? (
        <button type="button" onClick={onViewResults} className="btn-ghost order-3 flex items-center gap-1.5 px-4 py-2 text-[11.5px] sm:ms-auto sm:order-2">
          <List size={13} />
          مشاهدهٔ نتایج
        </button>
      ) : null}
      {narrative.canFillGap && onContinueFill ? (
        <button
          type="button"
          onClick={onContinueFill}
          disabled={continuePending}
          className="btn-triboon order-1 flex w-full items-center justify-center gap-1.5 px-5 py-2.5 text-[12px] disabled:opacity-60 sm:order-3 sm:ms-auto sm:w-auto"
        >
          {continuePending ? <Loader2 size={14} className="animate-spin" /> : <Radar size={14} />}
          تکمیل کسری
        </button>
      ) : null}
    </div>
  );
}

export function DiscoveryShortageModal({
  open,
  job,
  onClose,
  liveQueuedTotal,
  onViewResults,
  onContinueFill,
  continuePending,
  agentMode,
  running,
  continuationFromPrior,
}: Props) {
  const [techOpen, setTechOpen] = useState(false);
  const quota = useMemo(() => (job ? discoveryQuotaFromJob(job, liveQueuedTotal) : null), [job, liveQueuedTotal]);
  const narrative = useMemo(
    () => (job ? discoveryStopNarrative(job, { agentMode, running, liveQueuedTotal }) : null),
    [job, agentMode, running, liveQueuedTotal],
  );
  const prog = job?.progress ? normalizeProgress(job.progress) : null;
  const tel = prog?.outcome?.telemetry;
  const ops = useMemo(() => discoveryOpsSummaryFromTelemetry(tel), [tel]);
  const pct = quota ? discoveryCompletionPercent(quota) : 0;

  if (!job || !quota || !narrative) return null;

  const empty = quota.queuedTotal === 0 && quota.requested > 0;
  const toneIcon =
    narrative.kind === "technical" || narrative.kind === "cancelled" ? (
      <CircleAlert size={18} className="shrink-0 text-rose-deep" />
    ) : empty ? (
      <AlertTriangle size={18} className="shrink-0 text-gold-deep" />
    ) : (
      <ScrollText size={18} className="shrink-0 text-vio" />
    );

  const hasOps =
    ops.uniqueDomains != null ||
    ops.searchPhrasesMain != null ||
    ops.searchPhrasesSupplement != null ||
    ops.searchPagesExtra != null ||
    ops.duplicates != null ||
    ops.rejects.length > 0;

  return (
    <Modal open={open} onClose={onClose} wide label="گزارش تکمیل کشف هوشمند" fixedChrome panelClassName="sm:max-w-[40rem]">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-navy/8 px-5 py-4 sm:px-6">
          <ShortageHeader toneIcon={toneIcon} headline={narrative.headline} />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {continuationFromPrior ? (
            <p className="mb-4 rounded-2xl border border-vio/20 bg-vio/8 px-4 py-3 text-[11px] font-bold leading-6 text-navy">
              ادامهٔ کشف با همان تنظیمات امتیازدهی و snapshot نیازِ اجرای مرجع انجام می‌شود؛ تغییرات جدید فرم نیاز روی این تکمیل اثر نمی‌گذارد.
            </p>
          ) : null}
          {empty ? (
            <div className="mb-4 rounded-2xl border border-gold/25 bg-gold/10 px-4 py-3 text-[11.5px] font-bold leading-6 text-gold-deep">
              این بار سایت تازه‌ای پیدا نشد. علت احتمالاً فیلتر کیفیت، تکراری بودن دامنه‌ها یا محدودیت جست‌وجو بوده است — نه لزوماً خالی بودن بازار.
            </div>
          ) : null}

          <QuotaFigures quota={quota} pct={pct} />
          {!!prog?.stages.seo.total && (
            <p className={`mt-3 text-xs font-bold leading-6 ${prog.stages.seo.outcome === "complete" ? "text-growth-deep" : "text-gold-deep"}`}>
              بک‌لینک و رپورتاژ این اجرا · {faNum(prog.stages.seo.done ?? 0)} از {faNum(prog.stages.seo.total)} · {prog.stages.seo.detail}
            </p>
          )}
          {tel?.priorQueued && tel.savedThisRun != null ? (
            <p className="mt-2 text-xs text-mist">
              {faNum(tel.priorQueued)} سایت از قبل در صف بود. با {faNum(tel.savedThisRun)} سایت تازه، مجموع به {faNum(tel.priorQueued + tel.savedThisRun)} رسید.
            </p>
          ) : null}

          {!quota.quotaTrusted ? (
            <p className="mt-2 text-[10px] font-bold leading-5 text-mist">
              {liveQueuedTotal != null
                ? "این اجرا telemetry کامل ندارد؛ اعداد تجمیعی صف از شمارش زندهٔ همین نیاز تکمیل شده است."
                : "این گزارش تاریخی telemetry کامل ندارد؛ اعداد بالا فقط از ثبت همین اجرا هستند و ممکن است با صف فعلی متفاوت باشند."}
            </p>
          ) : null}

          <section className="mt-4 space-y-2">
            <h4 className="text-[11px] font-black text-navy-deep">علت توقف</h4>
            <p className="rounded-2xl border border-navy/10 bg-panel/80 px-3.5 py-3 text-[11.5px] font-bold leading-6 text-navy">
              {narrative.detail}
            </p>
            {narrative.hint ? <p className="text-[10.5px] font-bold leading-5 text-mist">{narrative.hint}</p> : null}
          </section>

          {hasOps ? (
            <section className="mt-4 space-y-2">
              <h4 className="text-[11px] font-black text-navy-deep">خلاصهٔ عملیات</h4>
              <OpsGrid ops={ops} />
            </section>
          ) : (
            <p className="mt-4 text-[10.5px] font-bold text-mist">خلاصهٔ عملیات برای این اجرا در telemetry ثبت نشده است.</p>
          )}

          {prog?.adaptive || prog?.outcome?.stopCode || tel ? (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setTechOpen((o) => !o)}
                aria-expanded={techOpen}
                className="flex w-full items-center gap-2 rounded-xl border border-navy/8 bg-surface/30 px-3 py-2 text-[10.5px] font-extrabold text-navy hover:text-vio"
              >
                <ChevronDown size={13} className={`shrink-0 transition-transform ${techOpen ? "rotate-180" : ""}`} />
                جزئیات فنی
              </button>
              {techOpen ? (
                <ul className="mt-2 space-y-1 rounded-xl border border-navy/8 bg-surface/20 px-3 py-2 text-[10px] font-bold text-mist">
                  {prog?.outcome?.stopCode ? <li>کد توقف: <span dir="ltr" className="text-navy">{prog.outcome.stopCode}</span></li> : null}
                  {prog?.adaptive?.supplementRound != null ? (
                    <li>دور تکمیلی: {faNum(prog.adaptive.supplementRound)}</li>
                  ) : null}
                  {tel?.priorQueued != null ? <li>در صف از قبل: {faNum(tel.priorQueued)}</li> : null}
                  {tel?.savedThisRun != null ? <li>ذخیره این اجرا: {faNum(tel.savedThisRun)}</li> : null}
                  {job.partialRun ? <li>ذخیرهٔ ناقص مهلت زمانی</li> : null}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>

        <footer className="shrink-0 border-t border-navy/8 bg-panel/95 px-5 py-3 sm:px-6">
          <ShortageFooter
            narrative={narrative}
            onClose={onClose}
            onViewResults={onViewResults}
            onContinueFill={onContinueFill}
            continuePending={continuePending}
          />
        </footer>
      </div>
    </Modal>
  );
}