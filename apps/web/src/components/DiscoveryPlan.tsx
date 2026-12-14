import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, CircleDollarSign, Loader2, Sparkles } from "lucide-react";
import {
  DISCOVERY_ANALYSIS_MODE_BLURB,
  DISCOVERY_ANALYSIS_MODE_HELP_DETAIL,
  DISCOVERY_ANALYSIS_MODE_HELP_SHORT,
  DISCOVERY_ANALYSIS_MODE_LABELS,
  DISCOVERY_ANALYSIS_MODE_UI,
  discoveryRunPledgeBullets,
  discoveryAnalysisModeTooltip,
  faNum,
  WEB_RESULTS_DEFAULT,
  WEB_RESULTS_MAX,
  WEB_RESULTS_MIN,
  type DiscoveryAnalysisExecution,
  type DiscoveryAnalysisMode,
  type DiscoveryGoalId,
  type DiscoveryRankBy,
} from "@triboon/shared";
import { RequestModalLayout } from "./RequestModalLayout";
import { FormActions, HelpPopover, HoverTip, Modal } from "./ui";
import { shortModel } from "../lib/scoring";
import { useCan } from "../lib/auth";
import { ModelPicker, suggestedForPrep } from "./ModelPicker";
import { PhraseEditor, type PhrasesCtl } from "./PhraseEditor";

/** خروجی `POST /discovery/:id/plan`: آیا نیاز مبهم است (سوال‌های چندگزینه‌ای) و کشف چند دلار خرج دارد. */
export interface PlanEstimate {
  usdMin: number; usdTypical: number; usdMax: number; basis: "history" | "price";
  aiUsdTypical?: number;
  searchUsdTypical?: number;
  aiSummaryFa?: string;
  pricedBy?: "formula" | "ai" | "blended";
  items: { step: string; label: string; model: string; calls: number; usd: number; basis: "history" | "price" | "default" }[];
  /** وقتی ارائه‌دهندهٔ سفارشی فعال است: موجودی و مصرف تقریبی این کشف */
  provider?: { name: string; balance: number | null; balancePeak: number | null; balancePct: number | null; unitsEstimate: number; priced: boolean };
}
export interface ClarifyQuestionDto { id: string; question: string; options: { id: string; label: string }[] }
export interface DiscoveryPlanDto {
  mode: "builtin" | "agent"; vague: boolean; reason: string | null;
  /** نام ارائه‌دهندهٔ سفارشی فعال؛ مدل هر مرحله را او تعیین می‌کند */
  provider?: string | null;
  /** تعداد نتیجهٔ مؤثر این اجرا */
  resultCount?: number;
  questions: ClarifyQuestionDto[]; questionsSource?: "ai" | "template" | null;
  queries?: string[];
  queryUsage?: { total: number; torob: number; emalls: number; google: number; reach: number; ai: number };
  querySource?: "saved" | "ai" | "rule";
  queryReason?: string | null;
  queryReasonDetail?: string | null;
  estimate: PlanEstimate | null; dailyCapRemainingUsd: number | null; needsConfirm: boolean;
  searchCredits?: { estimate: number; remaining: number | null; provider: string; discovery?: number; offpage?: number; visibility?: number; brand?: number; retry?: number } | null;
  /** مدل مؤثر هر مرحله و مدل‌های جست‌وجوی همین اجرا */
  models?: { query: string | null; scoring: string | null; profile: string | null }; searchModels?: string[]; /** نتایج وب برای هر جست‌وجو در همین اجرا */ webResults?: number;
  /** مدل‌های جست‌وجوی این اجرا که دفعهٔ قبل از این سرور ۴۰۳ گرفتند */
  blockedModels?: string[];
  continueFromJobId?: number | null;
  gapRemaining?: number | null;
  continueUsesPriorSettings?: boolean;
  analysisMode?: DiscoveryAnalysisMode;
  analysisExecution?: DiscoveryAnalysisExecution | null;
  discoveryGoal?: DiscoveryGoalId | null;
  discoveryRankBy?: DiscoveryRankBy | null;
  activeSources?: { google: boolean; aiSearch: boolean; torob: boolean; emalls: boolean; web: boolean };
  /** دلیل نامناسب بودن هر مدل جست‌وجو (از اجرای قبلی) */
  modelProblems?: Record<string, string>;
}
/** تغییر مدل برای همین اجرا؛ null = برگشت به پیش‌فرض */
export const RESULT_COUNT_DEFAULT = 10;
const RESULT_MIN = 1, RESULT_MAX = 30;
export interface ModelsPatch { /** تعداد نتیجهٔ همین اجرا؛ ذخیره نمی‌شود */ resultCount?: number; query?: string | null; scoring?: string | null; profile?: string | null; search?: string[]; webResults?: number | null; /** همهٔ انتخاب‌های ذخیره‌شدهٔ کاربر پاک شود */ reset?: boolean }
export interface BriefAnswerDto { question: string; answer: string }

import { fmtUsdExact } from "@triboon/shared";
export const fmtUsd = fmtUsdExact;

const OTHER = "__other__";

/**
 * مودال پیش از کشف هوشمند: اگر نیاز مبهم است ۲ تا ۳ سوال چندگزینه‌ای (یکی‌یکی)، بعد برآورد هزینهٔ دلاری و تصمیم کاربر برای ادامه.
 * پاسخ‌ها را والد روی نیاز ذخیره می‌کند و برنامهٔ تازه (با برآورد تازه) برمی‌گرداند.
 */
export function DiscoveryPlanModal({ plan, starting, phrases, focusModels = false, onClose, onSubmitAnswers, onSavePhrases, onChangeModels, onChangeMode, onStart }: {
  plan: DiscoveryPlanDto | null; starting: boolean; phrases: PhrasesCtl;
  onClose: () => void;
  /** از کارت خطا: مستقیم مرحلهٔ هزینه با بخش مدل‌ها باز */
  focusModels?: boolean;
  /** عبارت‌ها ذخیره می‌شوند و برنامهٔ تازه (با برآورد تازه) برمی‌گردد */
  onSavePhrases: () => Promise<DiscoveryPlanDto>;
  onSubmitAnswers: (answers: BriefAnswerDto[]) => Promise<DiscoveryPlanDto>;
  onChangeModels: (patch: ModelsPatch) => Promise<DiscoveryPlanDto>;
  onChangeMode?: (mode: DiscoveryAnalysisMode) => Promise<DiscoveryPlanDto>;
  onStart: (opts: { acceptedUsd: number | null; force: boolean }) => void;
}) {
  const [p, setP] = useState<DiscoveryPlanDto | null>(plan);
  const [step, setStep] = useState<"questions" | "phrases" | "cost">("phrases");
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [skippedAll, setSkippedAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modeLoading, setModeLoading] = useState(false);
  const modeReq = useRef(0);
  const [error, setError] = useState<string | null>(null);

  // هر بار که مودال باز می‌شود از اول شروع می‌کنیم؛ تازه‌شدن برنامه وسط کار (مثلاً برآورد جدید) مرحلهٔ فعلی را به‌هم نمی‌زند
  const open = !!plan;
  useEffect(() => {
    setStep(focusModels ? "cost" : plan?.vague && plan.questions.length ? "questions" : "phrases");
    setI(0); setPicked({}); setOther({}); setSkippedAll(false); setSaving(false); setModeLoading(false); modeReq.current = 0; setError(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (plan) setP(plan); }, [plan]);

  if (!p) return <Modal open={false} onClose={onClose}>{null}</Modal>;
  const q = p.questions[i];
  const answerOf = (id: string) => (picked[id] === OTHER ? other[id]?.trim() : p.questions.find((x) => x.id === id)?.options.find((o) => o.id === picked[id])?.label) ?? "";
  const answered = p.questions.filter((x) => answerOf(x.id));
  const canNext = !!q && !!answerOf(q.id);
  const last = i === p.questions.length - 1;

  async function submit() {
    setSaving(true); setError(null);
    try {
      const next = await onSubmitAnswers(answered.map((x) => ({ question: x.question, answer: answerOf(x.id) })));
      setP(next); setStep("phrases");
    } catch (e) { setError(e instanceof Error ? e.message : "ذخیرهٔ پاسخ‌ها ناموفق بود"); }
    finally { setSaving(false); }
  }
  const skipAll = () => { setSkippedAll(true); setStep("phrases"); };
  async function savePhrases() {
    setSaving(true); setError(null);
    try { setP(await onSavePhrases()); setStep("cost"); }
    catch (e) { setError(e instanceof Error ? e.message : "ذخیرهٔ عبارت‌ها ناموفق بود"); }
    finally { setSaving(false); }
  }

  const modalWide = "sm:max-w-[44rem]";

  return (
    <Modal open={!!plan} onClose={onClose} label="آماده‌سازی کشف هوشمند" fixedChrome wide panelClassName={modalWide}>
      {step === "questions" && q ? (
        <RequestModalLayout
          title={q.question}
          subtitle={p.reason && i === 0 ? p.reason : "برای دقیق‌تر جست‌وجو کردن، یکی از گزینه‌ها را انتخاب کنید."}
          icon={<Sparkles size={18} className="text-vio" />}
          onClose={onClose}
          footer={(
            <FormActions fixed>
              <span className="self-center text-[10.5px] font-bold text-mist">{faNum(i + 1)} از {faNum(p.questions.length)}</span>
              <button type="button" onClick={skipAll} className="btn-ghost ms-auto px-3 py-2 text-[11.5px]">بدون جواب ادامه بده</button>
              {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="btn-ghost px-3 py-2 text-[11.5px]">قبلی</button>}
              {last
                ? <button type="button" onClick={() => void submit()} disabled={!answered.length || saving} className="btn-triboon dark:hover:bg-rose-700! px-5 py-2 text-[12px] disabled:opacity-60">{saving ? <><Loader2 size={13} className="animate-spin" /> ثبت…</> : "ثبت و ادامه"}</button>
                : <button type="button" onClick={() => setI(i + 1)} disabled={!canNext && !answered.length} className="btn-triboon dark:hover:bg-rose-700! px-5 py-2 text-[12px] disabled:opacity-60">{canNext ? "بعدی" : "رد کردن"} <ArrowLeft size={13} /></button>}
            </FormActions>
          )}
        >
        <div className="space-y-4">
          <div role="radiogroup" aria-label={q.question} className="space-y-2">
            {[...q.options, { id: OTHER, label: "سایر…" }].map((o) => {
              const on = picked[q.id] === o.id;
              return (
                <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => setPicked((s) => ({ ...s, [q.id]: o.id }))}
                  className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-start text-[12.5px] font-extrabold transition motion-reduce:transition-none ${on ? "border-vio bg-vio/10 text-navy-deep ring-1 ring-vio/40" : "border-navy/12 bg-surface/40 text-navy hover:border-navy/25"}`}>
                  <span className={`grid size-5 shrink-0 place-items-center rounded-full border ${on ? "border-vio bg-vio text-ink" : "border-navy/25"}`}>{on && <Check size={12} />}</span>
                  {o.label}
                </button>
              );
            })}
            {picked[q.id] === OTHER && (
              <input autoFocus className="field text-[12.5px]" maxLength={300} placeholder="جواب خودتان را بنویسید" aria-label="جواب دلخواه" value={other[q.id] ?? ""} onChange={(e) => setOther((s) => ({ ...s, [q.id]: e.target.value }))} />
            )}
          </div>
          {error && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{error}</p>}
        </div>
        </RequestModalLayout>
      ) : step === "phrases" ? (
        <RequestModalLayout
          title="کشف هوشمند و عبارت‌های جست‌وجو"
          subtitle={skippedAll ? "بدون پاسخ به سوال‌های روشن‌ساز؛ حالت و فهرست عبارت‌ها را بررسی کنید." : undefined}
          icon={<Sparkles size={18} className="text-vio" />}
          onClose={onClose}
          footer={(
            <FormActions fixed>
              <button type="button" onClick={onClose} className="btn-ghost px-4 py-2 text-[12px]">لغو</button>
              <button type="button" onClick={() => void savePhrases()} disabled={saving || modeLoading} className="btn-triboon dark:hover:bg-rose-700! ms-auto px-5 py-2 text-[12px] disabled:opacity-60">{saving ? <><Loader2 size={13} className="animate-spin" /> ثبت…</> : <>ادامه به تأیید هزینه <ArrowLeft size={13} /></>}</button>
            </FormActions>
          )}
        >
        <div className="space-y-3">
          <ModePicker
            mode={p.analysisMode ?? "smart"}
            resultCount={p.resultCount ?? RESULT_COUNT_DEFAULT}
            loading={modeLoading}
            disabled={!onChangeMode}
            onPick={(mode) => {
              if (!onChangeMode || mode === (p.analysisMode ?? "smart")) return;
              const req = ++modeReq.current;
              setModeLoading(true);
              setError(null);
              void onChangeMode(mode)
                .then((next) => { if (modeReq.current === req) setP(next); })
                .catch((e) => {
                  if (modeReq.current !== req) return;
                  setError(e instanceof Error ? e.message : "برآورد حالت تازه ناموفق بود");
                })
                .finally(() => { if (modeReq.current === req) setModeLoading(false); });
            }}
          />
          {p.estimate && p.estimate.usdTypical > 0 ? (
            <div className={`rounded-2xl border border-vio/15 bg-vio/[0.06] px-3 py-2.5 transition-opacity ${modeLoading ? "opacity-75" : ""}`}>
              <p className="flex items-center gap-1.5 text-[10px] font-extrabold text-mist">
                برآورد تقریبی کشف هوشمند
                {modeLoading ? <Loader2 size={11} className="animate-spin text-vio" aria-hidden /> : null}
              </p>
              <p className="mt-0.5 text-[22px] font-black leading-none text-navy-deep tabular-nums" dir="ltr">≈ {fmtUsd(planEstimateSplit(p.estimate).total)}</p>
              {p.estimate.aiSummaryFa ? (
                <p className="mt-1.5 text-[10.5px] font-bold leading-5 text-navy">{p.estimate.aiSummaryFa}</p>
              ) : (
                <p className="mt-1 text-[10px] font-bold leading-5 text-mist">با تغییر تعداد نتیجه به‌روز می‌شود؛ در مرحلهٔ بعد جزئیات کامل را می‌بینید.</p>
              )}
            </div>
          ) : null}
          <PhraseEditor ctl={phrases} autoFocus />
          {error && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{error}</p>}
        </div>
        </RequestModalLayout>
      ) : (
        <CostStep plan={p} focusModels={focusModels} starting={starting} skippedAll={skippedAll} onClose={onClose} onBackToPhrases={() => setStep("phrases")} onChangeModels={async (patch) => { const next = await onChangeModels(patch); setP(next); }} onStart={(acceptedUsd) => onStart({ acceptedUsd, force: skippedAll })} />
      )}
    </Modal>
  );
}

/** درصد باقی‌مانده برای نمایش — از balance/peak محاسبه می‌شود تا با نوار یکی باشد. */
function providerRemainingPct(p: NonNullable<PlanEstimate["provider"]>): number | null {
  const { balance, balancePeak, balancePct } = p;
  if (balance != null && balancePeak != null && balancePeak > 0) {
    const derived = Math.max(0, Math.min(100, Math.round((balance / balancePeak) * 100)));
    if (balancePct != null && Math.abs(derived - balancePct) > 1) return derived;
    return balancePct ?? derived;
  }
  return balancePct;
}

/** نوار موجودی باقی‌ماندهٔ ارائه‌دهندهٔ سفارشی نسبت به بیشترین موجودی دیده‌شده */
function CreditBar({ p, showBar = true }: { p: NonNullable<PlanEstimate["provider"]>; showBar?: boolean }) {
  const pct = providerRemainingPct(p);
  const tone = pct == null ? "bg-mist/40" : pct >= 30 ? "bg-growth" : pct >= 10 ? "bg-gold" : "bg-rose-soft";
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[11px] font-bold text-navy">
        <span className="text-mist">
          موجودی «<span dir="ltr" className="unicode-bidi-plaintext">{p.name}</span>»
          {pct != null ? <> · <b className="text-navy-deep" dir="ltr">{faNum(pct)}%</b> باقی‌مانده</> : ""}
        </span>
        {p.unitsEstimate > 0 && <span className="text-[10.5px] text-mist" dir="ltr">≈ {faNum(p.unitsEstimate)} واحد این کشف</span>}
      </div>
      {showBar && pct != null ? (
        <div dir="ltr" role="progressbar" aria-label={`موجودی ${p.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
          className="h-1 overflow-hidden rounded-full bg-navy/10">
          <div className={`h-full rounded-full transition-[width] motion-reduce:transition-none ${tone}`} style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {p.balance != null && (
        <p className="text-[10.5px] font-bold leading-5 text-mist" dir="ltr">
          {faNum(Math.round(p.balance))}{p.balancePeak ? ` / ${faNum(Math.round(p.balancePeak))}` : ""} واحد
          {!p.priced ? <span className="text-mist"> · قیمت دلاری در تنظیمات ارائه‌دهنده نیست</span> : null}
        </p>
      )}
    </div>
  );
}

function planEstimateSplit(e: PlanEstimate): { ai: number; search: number; total: number } {
  if (e.aiUsdTypical != null && e.searchUsdTypical != null) {
    return { ai: e.aiUsdTypical, search: e.searchUsdTypical, total: e.usdTypical };
  }
  let ai = 0;
  let search = 0;
  for (const it of e.items) {
    if (!(it.usd > 0)) continue;
    if (it.step.startsWith("search_") || it.step === "opr_reserve") search += it.usd;
    else if (it.calls > 0 || it.step === "ai_retry") ai += it.usd;
  }
  return { ai, search, total: e.usdTypical };
}

function CostEstimateHero({ estimate, recalc, credits }: { estimate: PlanEstimate; recalc: boolean; credits?: number }) {
  const { ai, search, total } = planEstimateSplit(estimate);
  return (
    <section aria-live="polite" aria-busy={recalc} className="rounded-2xl bg-linear-to-l from-[#073750] to-[#075f60] px-4 py-4 text-white shadow-sm sm:px-5">
      {recalc ? (
        <div className="flex min-h-20 items-center justify-center gap-2 text-sm font-bold">
          <Loader2 className="animate-spin motion-reduce:animate-none" size={18} /> در حال محاسبهٔ هزینه…
        </div>
      ) : (
        <div className="grid items-center gap-3 sm:grid-cols-2 sm:gap-6">
          <div>
            <p className="text-[12px] font-bold text-teal-100">برآورد هزینهٔ این کشف</p>
            <p className="mt-1 text-start font-black tabular-nums">
              {total > 0 ? <bdi dir="ltr" className="text-[30px] leading-tight">{fmtUsd(total)}</bdi> : "هزینهٔ دلاری ثبت نشده"}
            </p>
            <p className="mt-1 text-[10.5px] font-medium leading-5 text-teal-50 max-sm:hidden">
              {estimate.basis === "history" ? "با توجه به مصرف قبلی و تعرفه‌ها" : "بر اساس تعرفه‌های موجود"}
            </p>
          </div>
          <dl className="space-y-2 border-t border-white/20 pt-3 text-[11.5px] font-bold sm:border-s sm:border-t-0 sm:ps-5 sm:pt-0">
            <div className="flex justify-between gap-2"><dt>هوش مصنوعی</dt><dd dir="ltr">{ai > 0 ? fmtUsd(ai) : "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt>جست‌وجوی وب</dt><dd dir="ltr">{search > 0 ? fmtUsd(search) : "—"}</dd></div>
            {!!credits && <div className="text-[10.5px] text-teal-100">تا {faNum(credits)} اعتبار با احتساب تلاش مجدد</div>}
          </dl>
        </div>
      )}
    </section>
  );
}

function SettingsSummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-[10.5px] font-extrabold leading-5 text-mist max-sm:mt-1 max-sm:leading-4 first:max-sm:mt-0">{label}</dt>
      <dd className="min-w-0 text-start text-[11px] font-bold leading-5 text-navy-deep max-sm:leading-snug max-sm:break-words max-sm:text-pretty">{children}</dd>
    </div>
  );
}

function activeSourceChips(s: NonNullable<DiscoveryPlanDto["activeSources"]>): string[] {
  const out: string[] = [];
  if (s.google) out.push("Serper/Google");
  if (s.aiSearch) out.push("جست‌وجوی وب AI");
  if (s.torob) out.push("ترب");
  if (s.emalls) out.push("ایمالز");
  if (s.web) out.push("Exa");
  return out;
}

const ModePicker = memo(function ModePicker({ mode, resultCount, disabled, loading, onPick }: { mode: DiscoveryAnalysisMode; resultCount: number; disabled?: boolean; loading?: boolean; onPick: (mode: DiscoveryAnalysisMode) => void }) {
  return (
    <div className="space-y-1.5">
      <div className="grid w-full grid-cols-1 gap-0.5 rounded-xl border border-navy/12 bg-surface/50 p-0.5" role="radiogroup" aria-label="حالت کشف" aria-busy={loading || undefined}>
        {(["smart"] as const satisfies readonly DiscoveryAnalysisMode[]).map((m) => {
          const ui = DISCOVERY_ANALYSIS_MODE_UI[m];
          const on = mode === m;
          const label = DISCOVERY_ANALYSIS_MODE_LABELS[m];
          const technicalDetail = discoveryAnalysisModeTooltip(m, resultCount);
          return (
            <div key={m} className={`flex min-w-0 items-stretch overflow-hidden rounded-lg ${on ? "bg-navy-deep/95 shadow-sm ring-1 ring-navy/20 dark:bg-vio/15 dark:ring-vio/50" : ""}`}>
              <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onPick(m)}
                className={`flex min-w-0 flex-1 items-center justify-center gap-0.5 px-1.5 py-2 text-center text-[11px] font-black transition active:scale-[0.98] disabled:opacity-60 sm:text-[11.5px] ${on ? "text-ink dark:text-navy-deep" : "text-navy/75 hover:bg-surface/80"}`}>
                <span className="truncate">{label}</span>
                {ui.recommended && on ? <span className="text-[9px] font-extrabold opacity-80">★</span> : null}
                {loading && on ? <Loader2 size={10} className="ms-0.5 shrink-0 animate-spin opacity-90" aria-hidden /> : null}
              </button>
              <HelpPopover
                shortHint={DISCOVERY_ANALYSIS_MODE_HELP_SHORT[m]}
                title={`حالت ${label}`}
                modeHelp={DISCOVERY_ANALYSIS_MODE_HELP_DETAIL[m]}
                technicalDetail={technicalDetail}
                modeKey={m}
                label={`راهنمای حالت ${label}`}
              />
            </div>
          );
        })}
      </div>
      <p className="text-[10.5px] font-bold leading-5 text-navy/85">{DISCOVERY_ANALYSIS_MODE_BLURB[mode]}</p>
      <p className="text-[10px] font-bold leading-5 text-mist">تحلیل سئوی تخصصی فقط با دکمهٔ روی کارت است؛ کشف خودکار آن را اجرا نمی‌کند.</p>
    </div>
  );
});

function ModeRunPledge({ plan }: { plan: DiscoveryPlanDto }) {
  const exec = plan.analysisExecution;
  if (!exec || !plan.analysisMode) return null;
  const modeLabel = DISCOVERY_ANALYSIS_MODE_LABELS[plan.analysisMode];
  const bullets = discoveryRunPledgeBullets(exec, plan.resultCount ?? RESULT_COUNT_DEFAULT);
  return (
    <div dir="rtl" className="rounded-2xl border border-growth/25 bg-growth/[0.06] px-3.5 py-3 text-right">
      <p className="text-[11.5px] font-black leading-6 text-growth-deep">
        با زدن «شروع کشف» در حالت <span className="text-navy-deep">{modeLabel}</span> این مراحل برای همین نیاز اجرا می‌شود:
      </p>
      <ul className="mt-2.5 space-y-2 text-[11px] font-bold leading-6 text-navy" role="list">
        {bullets.map((b, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <Check size={13} className="mt-1 shrink-0 text-growth" aria-hidden />
            <span className="min-w-0 flex-1 text-pretty">{b}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CostStep({ plan, focusModels, starting, skippedAll, onClose, onBackToPhrases, onChangeModels, onStart }: { plan: DiscoveryPlanDto; focusModels: boolean; starting: boolean; skippedAll: boolean; onClose: () => void; onBackToPhrases?: () => void; onChangeModels: (patch: ModelsPatch) => Promise<void>; onStart: (acceptedUsd: number | null) => void }) {
  const e = plan.estimate;
  const canConfigure = useCan()("discovery.configure");
  const [modelsOpen, setModelsOpen] = useState(focusModels || !!plan.blockedModels?.length);
  const [recalc, setRecalc] = useState(false);
  /** فقط یک ردیف مدل هم‌زمان باز است */
  const [editing, setEditing] = useState<"search" | "query" | "scoring" | "profile" | null>(focusModels || plan.blockedModels?.length ? "search" : null);
  const [higher, setHigher] = useState(false);
  const [failed, setFailed] = useState<ModelsPatch | null>(null);
  const count = plan.resultCount ?? RESULT_COUNT_DEFAULT;
  const change = async (patch: ModelsPatch) => {
    if (recalc || starting) return;
    setRecalc(true);
    setFailed(null);
    try {
      await onChangeModels(patch);
      setHigher(false);
    } catch {
      setFailed(patch);
    } finally {
      setRecalc(false);
    }
  };
  const hasChoice = !!e && e.usdTypical > 0 && e.usdMax > e.usdTypical + 0.00005;
  const accepted = e && e.usdTypical > 0 ? (hasChoice && higher ? e.usdMax : e.usdTypical) : null;
  const free = !e || e.usdTypical <= 0;
  const overCap = !free && plan.dailyCapRemainingUsd != null && e.usdMax > plan.dailyCapRemainingUsd;
  const creditsOver = plan.searchCredits != null && plan.searchCredits.remaining != null && plan.searchCredits.estimate > plan.searchCredits.remaining;
  const sources = plan.activeSources ? activeSourceChips(plan.activeSources) : [];
  return (
    <RequestModalLayout
      title="تعداد سایت‌ها و بودجهٔ کشف"
      subtitle="با تغییر تعداد سایت‌ها، هزینه دوباره محاسبه می‌شود."
      icon={<CircleDollarSign size={20} />}
      onClose={onClose}
      footerClassName="max-sm:px-3 max-sm:py-2 max-sm:pb-[max(0.35rem,env(safe-area-inset-bottom))]"
      footer={(
        <div className="flex flex-wrap items-center justify-between gap-2">
          {onBackToPhrases && (
            <button type="button" onClick={onBackToPhrases} disabled={starting || recalc} className="flex items-center gap-1 py-2 text-[11.5px] font-bold text-navy hover:underline">
              <ArrowRight size={14} /> ویرایش عبارت‌ها
            </button>
          )}
          <button type="button" onClick={() => onStart(accepted)} disabled={starting || recalc || !!failed}
            className="btn-triboon dark:enabled:hover:bg-rose-700! dark:disabled:bg-surface! dark:disabled:text-mist! dark:disabled:opacity-100! ms-auto min-h-11 flex-wrap gap-2 px-5 py-2 text-[12px] disabled:opacity-60 max-sm:w-full">
            {starting || recalc ? <><Loader2 size={14} className="animate-spin" /> {starting ? "در حال شروع…" : "در حال محاسبه…"}</> : (
              <>تأیید و شروع کشف {accepted != null && <bdi dir="ltr" className="border-e border-white/30 pe-2">{fmtUsd(accepted)}</bdi>}</>
            )}
          </button>
        </div>
      )}
    >
    <div className="space-y-4">
      {!plan.continueUsesPriorSettings && (
        <section className="space-y-2.5" aria-label="تعداد سایت‌های جدید">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[13px] font-black text-navy-deep">چند سایت جدید پیدا کنیم؟</h4>
            <Stepper value={count} min={RESULT_MIN} max={RESULT_MAX} step={1} label="تعداد نتیجه" disabled={recalc || starting} onChange={(n) => void change({ resultCount: n })} />
          </div>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {[5, 10, 15, 20, 25, 30].map((n) => (
              <button type="button" key={n} aria-pressed={count === n} disabled={recalc || starting}
                onClick={() => { if (n !== count) void change({ resultCount: n }); }}
                className={`min-h-10 rounded-xl border text-[12px] font-extrabold transition disabled:opacity-60 ${count === n ? "border-mint-deep bg-mint/10 text-mint-deep dark:text-rose-deep ring-1 ring-mint-deep" : "border-navy/12 bg-panel text-navy hover:bg-surface dark:border-navy/25"}`}>
                {faNum(n)} سایت
              </button>
            ))}
          </div>
          <p className="text-[10.5px] font-bold leading-5 text-mist">از {faNum(RESULT_MIN)} تا {faNum(RESULT_MAX)} سایت جدید، بدون احتساب تکراری‌ها</p>
        </section>
      )}
      {failed && (
        <div role="alert" className="flex flex-wrap justify-between gap-2 rounded-xl bg-rose-50 p-3 text-[11px] font-bold text-rose-900 dark:bg-rose-soft/10 dark:text-rose-deep dark:ring-1 dark:ring-rose-soft/30">
          برآورد تازه دریافت نشد. انتخاب قبلی حفظ شده است.
          <button type="button" className="underline" onClick={() => void change(failed)}>تلاش دوباره</button>
        </div>
      )}

      {(plan.continueUsesPriorSettings || !!plan.blockedModels?.length || skippedAll) && (
        <ul className="space-y-2 text-[11px] font-bold leading-5">
          {plan.continueUsesPriorSettings ? (
            <li className="flex gap-2 text-vio">
              <Sparkles size={14} className="mt-0.5 shrink-0" />
              <span className="text-navy">
                تکمیل کسری با تنظیمات اجرای شمارهٔ {faNum(plan.continueFromJobId ?? 0)}
                {plan.gapRemaining != null ? <> · {faNum(plan.gapRemaining)} سایت باقی‌مانده</> : null}.
              </span>
            </li>
          ) : null}
          {!!plan.blockedModels?.length && (
            <li className="flex gap-2 text-rose-deep">
              <CircleAlert size={14} className="mt-0.5 shrink-0" />
              <span>
                {plan.blockedModels.map((m) => <span key={m} className="block"><b dir="ltr">{shortModel(m)}</b>: {plan.modelProblems?.[m] ?? "دفعهٔ قبل در جست‌وجو شکست خورد"}.</span>)}
                در «تغییر مدل‌ها» مدل جایگزین انتخاب کنید (مثلاً <span dir="ltr">gemini-2.5-flash</span>).
              </span>
            </li>
          )}
          {skippedAll ? <li className="text-gold-deep">بدون پاسخ به سوال‌ها اجرا می‌شود؛ نتیجه ممکن است کلی‌تر باشد.</li> : null}
        </ul>
      )}

      {e && <CostEstimateHero estimate={e} recalc={recalc} credits={plan.searchCredits?.estimate} />}
      {hasChoice && e && !recalc && (
        <fieldset disabled={starting} className="min-w-0 space-y-2">
          <legend className="text-[12px] font-black text-navy-deep">سقف بودجهٔ این اجرا</legend>
          <div className="grid grid-cols-2 gap-2">
            {[false, true].map((high) => (
              <label key={String(high)} className={`flex cursor-pointer flex-wrap items-center gap-2 rounded-xl border px-3 py-2.5 text-[11.5px] font-bold ${higher === high ? "border-mint-deep bg-mint/5 text-mint-deep dark:text-rose-deep" : "border-navy/12 text-navy dark:border-navy/25"}`}>
                <input type="radio" name="discovery-budget" checked={higher === high} onChange={() => setHigher(high)} className="accent-mint-deep" />
                {high ? "سقف بیشتر" : "برآورد معمول"}
                <bdi dir="ltr" className="ms-auto text-[13px] font-black">{fmtUsd(high ? e.usdMax : e.usdTypical)}</bdi>
              </label>
            ))}
          </div>
          <p className="text-[11px] font-medium leading-5 text-mist">سقف بیشتر برای تلاش‌های دوباره جا می‌گذارد. اگر بودجه تمام شود، ممکن است سایت‌های کمتری پیدا شود.</p>
        </fieldset>
      )}
      <details className="border-t border-navy/8 pt-3">
        <summary className="cursor-pointer text-[11.5px] font-extrabold text-navy">مراحل، منابع و عبارت‌های جست‌وجو</summary>
        <ModeRunPledge plan={plan} />
        {!!plan.queries?.length && <ul className="my-2 flex flex-wrap gap-1">{plan.queries.map((q) => <li key={q} className="max-w-full break-words rounded-lg bg-surface px-2 py-1 text-[11px] text-navy">{q}</li>)}</ul>}
      {plan.analysisMode ? (
        <div className="space-y-1 text-[11px] font-bold">
          <dl className="grid grid-cols-[minmax(0,11.5rem)_1fr] items-baseline gap-x-3 gap-y-1 max-sm:grid-cols-1 max-sm:gap-x-0 max-sm:gap-y-0 max-sm:[&>dt:first-child]:mt-0">
            <SettingsSummaryRow label="حالت کشف">{DISCOVERY_ANALYSIS_MODE_LABELS[plan.analysisMode]}</SettingsSummaryRow>
            {plan.analysisExecution ? (
              <SettingsSummaryRow label="عمق On-page">
                {plan.analysisExecution.multiPageOnPage ? `چندصفحه (حداکثر ${faNum(plan.analysisExecution.multiPageMax)})` : "تک‌صفحه"}
              </SettingsSummaryRow>
            ) : null}
            {plan.activeSources ? (
              <SettingsSummaryRow label="منابع فعال">{sources.length ? sources.join(" · ") : "هیچ‌کدام"}</SettingsSummaryRow>
            ) : null}
            {plan.queryUsage ? (
              <SettingsSummaryRow label="عبارت‌های جست‌وجو">
                <span dir="ltr" className="unicode-bidi-plaintext">Serper {faNum(plan.queryUsage.google)} · AI {faNum(plan.queryUsage.ai)}</span>
              </SettingsSummaryRow>
            ) : null}
          </dl>
        </div>
      ) : null}
      </details>

      {(plan.searchCredits || e?.provider || plan.dailyCapRemainingUsd != null) && (
        <div className="space-y-2 border-t border-navy/6 pt-2 text-[11px] font-bold leading-5">
          {plan.searchCredits && plan.searchCredits.remaining != null ? (
            <p className={creditsOver ? "text-rose-deep" : "text-navy"}>
              اعتبار باقی‌ماندهٔ جست‌وجو <b>{faNum(plan.searchCredits.remaining)}</b>
              {creditsOver ? " · به سقف می‌رسد" : ""}
            </p>
          ) : null}
          {e?.provider ? <CreditBar p={e.provider} showBar={e.provider.balancePct != null} /> : null}
          {plan.dailyCapRemainingUsd != null && (
            <p className={overCap ? "text-gold-deep" : "text-mist"}>
              {overCap ? "احتمال رسیدن به سقف هزینهٔ امروز · " : ""}
              باقی‌ماندهٔ سقف روزانهٔ AI: <b dir="ltr">{fmtUsd(plan.dailyCapRemainingUsd)}</b>
            </p>
          )}
        </div>
      )}

      {!free && e && (
        <div className={`space-y-1 border-t border-navy/6 pt-2 ${recalc ? "pointer-events-none opacity-50" : ""}`}>
          <details className="group border-b border-navy/6 py-2">
            <summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-[11.5px] font-extrabold text-navy">
              <ChevronDown size={14} className="shrink-0 text-mist transition-transform group-open:rotate-180 motion-reduce:transition-none" />
              جزئیات ردیف‌های هزینه
            </summary>
            <ul className="mt-2 space-y-1.5 text-[11px] font-bold">
              {e.aiSummaryFa && <li className="leading-6 text-mist">{e.aiSummaryFa}</li>}
              {e.items.map((it, index) => (
                <li key={`${it.step}-${index}`} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 break-words leading-5 text-navy">{it.label}{it.step.startsWith("ai_search:") || !it.model || it.model === "—" ? "" : <span className="ms-1 text-mist">· {shortModel(it.model)}</span>}</span>
                  {it.calls > 1 && <span className="text-[10px] text-mist">{faNum(it.calls)}×</span>}
                  <span className="shrink-0 tabular-nums text-navy-deep" dir="ltr">{fmtUsd(it.usd)}</span>
                </li>
              ))}
            </ul>
          </details>

          {plan.provider ? (
            <details className="group border-b border-navy/6 py-2">
              <summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-[11.5px] font-extrabold text-navy">
                <ChevronDown size={14} className="shrink-0 text-mist transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                ارائه‌دهندهٔ هوش مصنوعی
              </summary>
              <p className="mt-2 text-[11px] font-bold leading-6 text-navy">
                با «{plan.provider}» اجرا می‌شود؛ مدل‌ها: جست‌وجو «{(plan.searchModels ?? [])[0] ?? "—"}»، امتیازدهی «{plan.models?.scoring ?? "—"}». مدل هر نقش در تب «هوش مصنوعی» تنظیم می‌شود.
              </p>
            </details>
          ) : (
          <details className="group border-b border-navy/6 py-2" open={modelsOpen} onToggle={(ev) => setModelsOpen(ev.currentTarget.open)}>
            <summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-[11.5px] font-extrabold text-navy">
              <ChevronDown size={14} className="shrink-0 text-mist transition-transform group-open:rotate-180 motion-reduce:transition-none" />
              <Sparkles size={13} className="text-vio" />
              تغییر مدل‌ها برای این اجرا
              {recalc && <Loader2 size={12} className="animate-spin text-mist" />}
              <span className="ms-auto"><Tip text="هر تغییر برآورد هزینه را دوباره حساب می‌کند و برای دفعه‌های بعد هم پیش‌فرض خود شما می‌شود. مدل‌های «پیشنهادی» برای کارهای متنی سبک ارزان و مناسب‌اند." /></span>
            </summary>
              <ul className="mt-2 divide-y divide-navy/6">
                <ModelRow label="جست‌وجوی فروشگاه" tip={`تا ۵ مدل با وب‌سرچ؛ هرکدام جدا جست‌وجو می‌کند و هزینهٔ خودش را دارد و مدلی که منبع وب نیاورد رد می‌شود.${canConfigure ? "" : " فقط مدیر می‌تواند آن را عوض کند."}`}
                  names={plan.searchModels ?? []} open={editing === "search"} onToggle={() => setEditing(editing === "search" ? null : "search")} disabled={!canConfigure}>
                  <ModelPicker hideNote value={plan.searchModels ?? []} onChange={(v) => void change({ search: v })} />
                </ModelRow>
                <li className="flex items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 truncate text-[11.5px] font-extrabold text-navy">نتایج وب هر جست‌وجو</span>
                  <Tip text={`تعداد صفحه‌هایی که وب‌سرچ برای هر عبارت به مدل می‌دهد (${faNum(WEB_RESULTS_MIN)} تا ${faNum(WEB_RESULTS_MAX)}، پیش‌فرض ${faNum(WEB_RESULTS_DEFAULT)}). بیشتر یعنی فروشگاه‌های بیشتر و هزینهٔ بیشتر؛ هر عبارت جدا جست‌وجو می‌شود.${canConfigure ? "" : " فقط مدیر می‌تواند آن را عوض کند."}`} />
                  <Stepper value={plan.webResults ?? WEB_RESULTS_DEFAULT} min={WEB_RESULTS_MIN} max={WEB_RESULTS_MAX} disabled={!canConfigure} onChange={(n) => void change({ webResults: n === WEB_RESULTS_DEFAULT ? null : n })} />
                </li>
                <ModelRow label="ساخت عبارت‌ها و سوال‌ها" tip="عبارت‌های جست‌وجو و سوال‌های روشن‌ساز؛ وب‌سرچ لازم نیست و یک مدل ارزان کافی است."
                  names={plan.models?.query ? [plan.models.query] : []} open={editing === "query"} onToggle={() => setEditing(editing === "query" ? null : "query")}>
                  <ModelPicker single suggest={suggestedForPrep} value={plan.models?.query ? [plan.models.query] : []} onChange={(v) => { void change({ query: v[0] ?? null }); if (v.length) setEditing(null); }} />
                </ModelRow>
                <ModelRow label="امتیازدهی هوشمند" tip="سنجش معنایی ارتباط هر کاندید با نیاز؛ یک مدل ارزان کافی است."
                  names={plan.models?.scoring ? [plan.models.scoring] : []} open={editing === "scoring"} onToggle={() => setEditing(editing === "scoring" ? null : "scoring")}>
                  <ModelPicker single suggest={suggestedForPrep} value={plan.models?.scoring ? [plan.models.scoring] : []} onChange={(v) => { void change({ scoring: v[0] ?? null }); if (v.length) setEditing(null); }} />
                </ModelRow>
                <ModelRow label="تحقیق دربارهٔ شرکت‌ها" tip="معرفی شرکت‌های برتر از روی سایت و وب؛ یک مدل ارزان کافی است."
                  names={plan.models?.profile ? [plan.models.profile] : []} open={editing === "profile"} onToggle={() => setEditing(editing === "profile" ? null : "profile")}>
                  <ModelPicker single suggest={suggestedForPrep} value={plan.models?.profile ? [plan.models.profile] : []} onChange={(v) => { void change({ profile: v[0] ?? null }); if (v.length) setEditing(null); }} />
                </ModelRow>
                <li className="py-2"><button type="button" onClick={() => void change({ reset: true })} className="text-[11px] font-black text-mist underline hover:text-navy">برگرداندن همهٔ مدل‌ها به پیش‌فرض سیستم</button></li>
              </ul>
          </details>
          )}
        </div>
      )}
    </div>
    </RequestModalLayout>
  );
}

/** نشان «!» با Tooltip کوتاه یا Popover جزئیات */
function Tip({ text, shortHint }: { text: string; shortHint?: string }) {
  const hint = shortHint ?? (text.length > 52 ? `${text.slice(0, 49)}…` : text);
  if (text.length > 52) {
    return <HelpPopover shortHint={hint} detail={text} label="راهنما" className="!size-5 rounded-full" />;
  }
  return (
    <HoverTip text={text}>
      <button type="button" aria-label="راهنما" className="grid size-5 shrink-0 place-items-center rounded-full text-mist hover:text-navy"><CircleAlert size={14} /></button>
    </HoverTip>
  );
}

/** یک ردیف فشردهٔ مدل: برچسب، نام مدل فعلی؛ با کلیک انتخابگر زیرش باز می‌شود. */
function Stepper({ value, min, max, step = 1, label = "تعداد نتایج وب", disabled, onChange }: { value: number; min: number; max: number; step?: number; label?: string; disabled?: boolean; onChange: (n: number) => void }) {
  const btn = "grid size-7 place-items-center rounded-full border border-navy/12 dark:border-navy/30 text-[14px] font-black text-navy transition hover:border-navy/25 disabled:opacity-40 motion-reduce:transition-none";
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      <button type="button" className={btn} aria-label="کمتر" disabled={disabled || value <= min} onClick={() => onChange(Math.max(min, value - step))}>−</button>
      <span className="min-w-6 text-center text-[12px] font-black text-navy-deep" aria-live="polite">{faNum(value)}</span>
      <button type="button" className={btn} aria-label="بیشتر" disabled={disabled || value >= max} onClick={() => onChange(Math.min(max, value + step))}>+</button>
    </div>
  );
}

function ModelRow({ label, tip, names, open, onToggle, disabled, children }: { label: string; tip: string; names: string[]; open: boolean; onToggle: () => void; disabled?: boolean; children: ReactNode }) {
  const shown = names.length ? `${shortModel(names[0])}${names.length > 1 ? ` +${faNum(names.length - 1)}` : ""}` : "پیش‌فرض";
  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[11.5px] font-extrabold text-navy">{label}</span>
        <Tip text={tip} />
        <button type="button" onClick={onToggle} disabled={disabled} aria-expanded={open} title={names.join("، ") || "مدل پیش‌فرض سیستم"}
          className={`flex max-w-[55%] items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold transition motion-reduce:transition-none disabled:opacity-50 ${open ? "border-vio/50 bg-vio/10 text-vio" : "border-navy/12 text-navy hover:border-navy/25"}`}>
          <span dir="ltr" className="truncate">{shown}</span><ChevronDown size={12} className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      {open && !disabled && <div className="pt-2">{children}</div>}
    </li>
  );
}
