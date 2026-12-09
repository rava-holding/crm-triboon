import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, CircleAlert, CircleDollarSign, Loader2, Sparkles } from "lucide-react";
import {
  DISCOVERY_ANALYSIS_MODE_BLURB,
  DISCOVERY_ANALYSIS_MODE_HELP_SHORT,
  DISCOVERY_ANALYSIS_MODE_LABELS,
  DISCOVERY_ANALYSIS_MODE_UI,
  DISCOVERY_ANALYSIS_MODES,
  discoveryAnalysisModeTooltip,
  DISCOVERY_GOAL_LABELS,
  DISCOVERY_RANK_LABELS,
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
const RESULT_MIN = 5, RESULT_MAX = 200;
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
  const [error, setError] = useState<string | null>(null);

  // هر بار که مودال باز می‌شود از اول شروع می‌کنیم؛ تازه‌شدن برنامه وسط کار (مثلاً برآورد جدید) مرحلهٔ فعلی را به‌هم نمی‌زند
  const open = !!plan;
  useEffect(() => {
    setStep(focusModels ? "cost" : plan?.vague && plan.questions.length ? "questions" : "phrases");
    setI(0); setPicked({}); setOther({}); setSkippedAll(false); setSaving(false); setError(null);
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
                ? <button type="button" onClick={() => void submit()} disabled={!answered.length || saving} className="btn-triboon px-5 py-2 text-[12px] disabled:opacity-60">{saving ? <><Loader2 size={13} className="animate-spin" /> ثبت…</> : "ثبت و ادامه"}</button>
                : <button type="button" onClick={() => setI(i + 1)} disabled={!canNext && !answered.length} className="btn-triboon px-5 py-2 text-[12px] disabled:opacity-60">{canNext ? "بعدی" : "رد کردن"} <ArrowLeft size={13} /></button>}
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
          title="حالت کشف و عبارت‌های جست‌وجو"
          subtitle={skippedAll ? "بدون پاسخ به سوال‌های روشن‌ساز؛ حالت و فهرست عبارت‌ها را بررسی کنید." : "حالت کشف را بگذارید و فهرست عبارت‌ها را ویرایش یا تکمیل کنید."}
          icon={<Sparkles size={18} className="text-vio" />}
          onClose={onClose}
          footer={(
            <FormActions fixed>
              <button type="button" onClick={onClose} className="btn-ghost px-4 py-2 text-[12px]">لغو</button>
              <button type="button" onClick={() => void savePhrases()} disabled={saving} className="btn-triboon ms-auto px-5 py-2 text-[12px] disabled:opacity-60">{saving ? <><Loader2 size={13} className="animate-spin" /> ثبت…</> : <>ادامه به تأیید هزینه <ArrowLeft size={13} /></>}</button>
            </FormActions>
          )}
        >
        <div className="space-y-3">
          <ModePicker mode={p.analysisMode ?? "professional"} resultCount={p.resultCount ?? RESULT_COUNT_DEFAULT} disabled={saving || !onChangeMode} onPick={async (mode) => {
            if (!onChangeMode) return;
            setSaving(true); setError(null);
            try { setP(await onChangeMode(mode)); }
            catch (e) { setError(e instanceof Error ? e.message : "برآورد حالت تازه ناموفق بود"); }
            finally { setSaving(false); }
          }} />
          <PhraseEditor ctl={phrases} autoFocus />
          {error && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{error}</p>}
        </div>
        </RequestModalLayout>
      ) : (
        <CostStep plan={p} focusModels={focusModels} starting={starting} skippedAll={skippedAll} onClose={onClose} onChangeModels={async (patch) => { const next = await onChangeModels(patch); setP(next); }} onChangeMode={onChangeMode ? async (mode) => { setP(await onChangeMode(mode)); } : undefined} onStart={(acceptedUsd) => onStart({ acceptedUsd, force: skippedAll })} />
      )}
    </Modal>
  );
}

/** نوار موجودی باقی‌ماندهٔ ارائه‌دهندهٔ سفارشی نسبت به بیشترین موجودی دیده‌شده (۵۰٪ مصرف شده = نوار روی ۵۰٪) */
function CreditBar({ p }: { p: NonNullable<PlanEstimate["provider"]> }) {
  const pct = p.balancePct;
  const tone = pct == null ? "bg-mist/40" : pct >= 30 ? "bg-growth" : pct >= 10 ? "bg-gold" : "bg-rose-soft";
  return (
    <div className="space-y-2 border-t border-navy/8 px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[11px] font-bold text-navy">
        <span>موجودی «{p.name}»{pct != null ? <> · <b>{faNum(pct)}٪</b> باقی‌مانده</> : " · نامشخص"}</span>
        {p.unitsEstimate > 0 && <span className="text-[10.5px] font-extrabold text-mist">این کشف ≈ {faNum(p.unitsEstimate)} واحد</span>}
      </div>
      <div role="progressbar" aria-label={`موجودی ${p.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}
        className="h-1.5 overflow-hidden rounded-full bg-navy/10">
        <div className={`h-full rounded-full transition-[width] motion-reduce:transition-none ${tone}`} style={{ width: `${pct ?? 0}%` }} />
      </div>
      {p.balance != null && <p className="text-[10px] font-bold leading-5 text-mist">{faNum(Math.round(p.balance))}{p.balancePeak ? ` از ${faNum(Math.round(p.balancePeak))}` : ""} واحد اعتبار{p.priced ? "" : " · قیمت دلاری در تنظیمات ارائه‌دهنده وارد نشده است"}</p>}
    </div>
  );
}

function CostChip({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "vio" | "warn" }) {
  const cls = tone === "vio" ? "border-vio/25 bg-vio/10 text-vio" : tone === "warn" ? "border-gold/30 bg-gold/10 text-gold-deep" : "border-navy/10 bg-surface/50 text-navy";
  return <span className={`inline-flex max-w-full items-center rounded-full border px-2.5 py-1 text-[10px] font-extrabold leading-none ${cls}`}>{children}</span>;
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

function ModePicker({ mode, resultCount, disabled, onPick }: { mode: DiscoveryAnalysisMode; resultCount: number; disabled?: boolean; onPick: (mode: DiscoveryAnalysisMode) => void }) {
  return (
    <div className="space-y-1.5">
      <div className="grid w-full grid-cols-3 gap-0.5 rounded-xl border border-navy/12 bg-surface/50 p-0.5" role="radiogroup" aria-label="حالت کشف">
        {DISCOVERY_ANALYSIS_MODES.map((m) => {
          const ui = DISCOVERY_ANALYSIS_MODE_UI[m];
          const on = mode === m;
          const label = DISCOVERY_ANALYSIS_MODE_LABELS[m];
          const detail = discoveryAnalysisModeTooltip(m, resultCount);
          return (
            <div key={m} className={`flex min-w-0 items-stretch overflow-hidden rounded-lg ${on ? "bg-navy-deep/95 shadow-sm ring-1 ring-navy/20" : ""}`}>
              <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onPick(m)}
                className={`flex min-w-0 flex-1 items-center justify-center gap-0.5 px-1.5 py-2 text-center text-[11px] font-black transition disabled:opacity-60 sm:text-[11.5px] ${on ? "text-ink" : "text-navy/75 hover:bg-surface/80"}`}>
                <span className="truncate">{label}</span>
                {ui.recommended && on ? <span className="text-[9px] font-extrabold opacity-80">★</span> : null}
              </button>
              <HelpPopover
                shortHint={DISCOVERY_ANALYSIS_MODE_HELP_SHORT[m]}
                title={`حالت ${label}`}
                detail={detail}
                label={`راهنمای حالت ${label}`}
                className={on ? "text-ink/80 hover:text-ink" : ""}
              />
            </div>
          );
        })}
      </div>
      <p className="text-[10.5px] font-bold leading-5 text-navy/85">{DISCOVERY_ANALYSIS_MODE_BLURB[mode]}</p>
      <p className="text-[10px] font-bold leading-5 text-mist/90">تحلیل SEO عمیق‌تر زمان تکمیل گزارش را بیشتر می‌کند؛ نتایج اولیه کشف منتظر پایان SEO نمی‌مانند.</p>
    </div>
  );
}

function CostStep({ plan, focusModels, starting, skippedAll, onClose, onChangeModels, onChangeMode, onStart }: { plan: DiscoveryPlanDto; focusModels: boolean; starting: boolean; skippedAll: boolean; onClose: () => void; onChangeModels: (patch: ModelsPatch) => Promise<void>; onChangeMode?: (mode: DiscoveryAnalysisMode) => Promise<void>; onStart: (acceptedUsd: number | null) => void }) {
  const e = plan.estimate;
  const canConfigure = useCan()("discovery.configure");
  const [modelsOpen, setModelsOpen] = useState(focusModels || !!plan.blockedModels?.length);
  const [recalc, setRecalc] = useState(false);
  /** فقط یک ردیف مدل هم‌زمان باز است */
  const [editing, setEditing] = useState<"search" | "query" | "scoring" | "profile" | null>(focusModels || plan.blockedModels?.length ? "search" : null);
  const change = async (patch: ModelsPatch) => { setRecalc(true); try { await onChangeModels(patch); } finally { setRecalc(false); } };
  const free = !e || e.usdTypical <= 0;
  const overCap = !free && plan.dailyCapRemainingUsd != null && e.usdMax > plan.dailyCapRemainingUsd;
  const creditsOver = plan.searchCredits != null && plan.searchCredits.remaining != null && plan.searchCredits.estimate > plan.searchCredits.remaining;
  const sources = plan.activeSources ? activeSourceChips(plan.activeSources) : [];
  return (
    <RequestModalLayout
      title="تأیید هزینه و شروع کشف"
      subtitle="قبل از شروع، تعداد هدف، منابع، عبارت‌ها و برآورد هزینه را بررسی کنید."
      icon={<CircleDollarSign size={18} className="text-vio" />}
      onClose={onClose}
      footer={(
        <FormActions fixed>
          <button type="button" onClick={onClose} disabled={starting} className="btn-ghost px-4 py-2 text-[12px]">لغو</button>
          {!free && e && e.usdMax > e.usdTypical + 0.00005 && (
            <button type="button" onClick={() => onStart(e.usdMax)} disabled={starting || recalc} className="btn-ghost px-4 py-2 text-[12px] disabled:opacity-60">
              تأیید سقف <span dir="ltr">{fmtUsd(e.usdMax)}</span>
            </button>
          )}
          <button type="button" onClick={() => onStart(free || !e ? null : e.usdTypical)} disabled={starting || recalc} className="btn-triboon ms-auto min-h-11 px-5 py-2 text-[12px] disabled:opacity-60">
            {starting ? <><Loader2 size={13} className="animate-spin" /> در حال شروع…</> : free ? "شروع کشف" : "تأیید بودجه و شروع"}
          </button>
        </FormActions>
      )}
    >
    <div className="space-y-5">
      {(plan.continueUsesPriorSettings || !!plan.blockedModels?.length || skippedAll) && (
        <ul className="space-y-2">
          {plan.continueUsesPriorSettings ? (
            <li className="flex gap-2.5 rounded-xl border border-vio/20 bg-vio/8 px-3.5 py-2.5 text-[11px] font-bold leading-6 text-navy">
              <Sparkles size={14} className="mt-0.5 shrink-0 text-vio" />
              <span>
                تکمیل کسری با snapshot تنظیمات امتیازدهی و نیازِ اجرای #{faNum(plan.continueFromJobId ?? 0)} انجام می‌شود
                {plan.gapRemaining != null ? <> · باقی‌ماندهٔ سهمیه: {faNum(plan.gapRemaining)}</> : null}.
              </span>
            </li>
          ) : null}
          {!!plan.blockedModels?.length && (
            <li className="flex gap-2.5 rounded-xl border border-rose-soft/25 bg-rose-soft/10 px-3.5 py-2.5 text-[11px] font-bold leading-5 text-rose-deep">
              <CircleAlert size={14} className="mt-0.5 shrink-0" />
              <span>
                {plan.blockedModels.map((m) => <span key={m} className="block"><b dir="ltr">{shortModel(m)}</b>: {plan.modelProblems?.[m] ?? "دفعهٔ قبل در جست‌وجو شکست خورد"}.</span>)}
                با این مدل احتمالاً نتیجه‌ای نمی‌گیرید و هزینه‌اش را می‌دهید. در «تغییر مدل‌ها» مدل دیگری برای جست‌وجوی فروشگاه انتخاب کنید (مثلاً <span dir="ltr">gemini-2.5-flash</span>).
              </span>
            </li>
          )}
          {skippedAll ? (
            <li className="rounded-xl border border-gold/25 bg-gold/10 px-3.5 py-2 text-[11px] font-bold text-gold-deep">بدون پاسخ به سوال‌ها اجرا می‌شود؛ نتیجه ممکن است کلی‌تر باشد.</li>
          ) : null}
        </ul>
      )}

      {!free && e ? (
        <div className={`relative overflow-hidden rounded-2xl border border-navy/10 bg-gradient-to-b from-surface/80 to-panel/30 px-4 py-5 text-center sm:px-6 ${recalc ? "pointer-events-none opacity-50" : ""}`}>
          <p className="text-[10px] font-extrabold uppercase tracking-wide text-mist">برآورد هوش مصنوعی</p>
          <p className="mt-2 text-[32px] font-black leading-none tracking-tight text-navy-deep sm:text-[36px]" dir="ltr">≈ {fmtUsd(e.usdTypical)}</p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold text-mist">
            <span>معمول <b className="text-navy" dir="ltr">{fmtUsd(e.usdTypical)}</b></span>
            <span className="hidden text-navy/20 sm:inline" aria-hidden>·</span>
            <span>حداکثر <b className="text-navy" dir="ltr">{fmtUsd(e.usdMax)}</b></span>
          </div>
          <p className="mx-auto mt-3 max-w-md text-[10.5px] font-bold leading-5 text-mist/90">
            {e.basis === "history" ? "بر اساس مصرف واقعی کشف‌های قبلی، به‌علاوهٔ جست‌وجو و تحلیل SEO" : "بر اساس قیمت مدل‌ها و تعرفهٔ جست‌وجو؛ جست‌وجو و SEO در جزئیات جدا آمده‌اند"}
          </p>
          <p className="mt-2 text-[11px] font-extrabold text-navy">بودجهٔ پیشنهادی برای تکمیل همین کشف: <span dir="ltr">{fmtUsd(e.usdTypical)}</span></p>
        </div>
      ) : (
        <p className="rounded-xl border border-growth/25 bg-growth/8 px-3.5 py-2.5 text-[11.5px] font-bold leading-6 text-navy">این اجرا هزینهٔ هوش مصنوعی ندارد و آمادهٔ شروع است.</p>
      )}

      {!free ? (
        <p className="text-center text-[10.5px] font-bold leading-5 text-mist sm:text-start">مبلغ بالا برآورد است؛ هزینهٔ جست‌وجوی اصلی و تحلیل SEO تکمیلی در خلاصه و جزئیات آمده‌اند.</p>
      ) : null}

      <section className="overflow-hidden rounded-2xl border border-navy/10 bg-panel/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
        {plan.analysisMode ? (
          <div className="border-b border-navy/8 px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <CostChip tone="vio">{DISCOVERY_ANALYSIS_MODE_LABELS[plan.analysisMode]}</CostChip>
              {plan.discoveryGoal ? <CostChip>{DISCOVERY_GOAL_LABELS[plan.discoveryGoal] ?? plan.discoveryGoal}</CostChip> : null}
              {plan.discoveryRankBy ? <CostChip>{DISCOVERY_RANK_LABELS[plan.discoveryRankBy] ?? plan.discoveryRankBy}</CostChip> : null}
            </div>
            <p className="mt-2 text-[11px] font-bold leading-6 text-mist">{DISCOVERY_ANALYSIS_MODE_UI[plan.analysisMode].depth}</p>
            {onChangeMode ? (
              <p className="mt-1.5 text-[10px] font-bold text-mist/90">برای تغییر حالت (سریع/استاندارد/حرفه‌ای) به مرحلهٔ عبارت‌های جست‌وجو برگردید.</p>
            ) : null}
            <dl className="mt-3 grid gap-2 border-t border-navy/6 pt-3 text-[10.5px] font-bold sm:grid-cols-2">
              <div className="flex justify-between gap-2 sm:block"><dt className="text-mist">تأمین‌کننده هدف</dt><dd className="text-navy-deep">{faNum(plan.resultCount ?? RESULT_COUNT_DEFAULT)}</dd></div>
              {plan.analysisExecution ? (
                <div className="flex justify-between gap-2 sm:block"><dt className="text-mist">عمق On-page</dt><dd className="text-navy-deep">{plan.analysisExecution.multiPageOnPage ? `چندصفحه (حداکثر ${faNum(plan.analysisExecution.multiPageMax)})` : "تک‌صفحه"}</dd></div>
              ) : null}
            </dl>
            {!free ? <p className="mt-2 text-[10px] font-bold text-mist/80">سقف بودجهٔ تأییدشده پس از برآورد همین اجرا گرفته می‌شود.</p> : null}
          </div>
        ) : null}

        <div className="space-y-3 border-b border-navy/8 px-4 py-3 sm:px-5">
          {plan.activeSources ? (
            <div>
              <p className="text-[10px] font-extrabold text-mist">منابع فعال</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {sources.length ? sources.map((label) => <CostChip key={label}>{label}</CostChip>) : <CostChip tone="warn">هیچ منبعی فعال نیست</CostChip>}
              </div>
              {plan.queryUsage ? (
                <p className="mt-2 text-[10px] font-bold text-mist">عبارت Serper {faNum(plan.queryUsage.google)} · عبارت AI {faNum(plan.queryUsage.ai)}</p>
              ) : null}
            </div>
          ) : null}
          {plan.searchCredits ? (
            <div className={`rounded-xl px-3 py-2 text-[11px] font-bold leading-5 ${creditsOver ? "bg-rose-soft/10 text-rose-deep ring-1 ring-rose-soft/20" : "bg-surface/40 text-navy"}`}>
              جست‌وجوی وب ≈ <b>{faNum(plan.searchCredits.estimate)}</b> اعتبار
              {(plan.searchCredits.discovery != null || plan.searchCredits.offpage != null) && (
                <span className="mt-1 block text-[10px] font-bold opacity-90">عبارت‌ها {faNum(plan.searchCredits.discovery ?? 0)} · آف‌پیج {faNum(plan.searchCredits.offpage ?? 0)} · دیده شدن {faNum(plan.searchCredits.visibility ?? 0)} · برند {faNum(plan.searchCredits.brand ?? 0)} · تلاش مجدد {faNum(plan.searchCredits.retry ?? 0)}</span>
              )}
              {plan.searchCredits.remaining != null && <> از <b>{faNum(plan.searchCredits.remaining)}</b> اعتبار باقی‌ماندهٔ سقف{creditsOver ? " — به سقف می‌رسد و بخشی از بررسی‌ها اجرا نمی‌شود" : ""}</>}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5 mx-4 my-3 sm:mx-5">
          <span className="min-w-0 flex-1 text-[12px] font-extrabold text-navy">تعداد نتیجه</span>
          <Tip text={`حداکثر چند کاندید برتر در صف تأیید بیاید (${faNum(RESULT_MIN)} تا ${faNum(RESULT_MAX)}). عدد کمتر یعنی جست‌وجو و بررسی کوچک‌تر و ارزان‌تر؛ هر بار به ${faNum(RESULT_COUNT_DEFAULT)} برمی‌گردد.`} />
          <Stepper value={plan.resultCount ?? RESULT_COUNT_DEFAULT} min={RESULT_MIN} max={RESULT_MAX} step={5} label="تعداد نتیجه" disabled={recalc || starting} onChange={(n) => void change({ resultCount: n })} />
        </div>

        {e?.provider ? <CreditBar p={e.provider} /> : null}
      </section>

      {!free && e && (
        <>
          <div className={`space-y-3 transition-opacity motion-reduce:transition-none ${recalc ? "pointer-events-none opacity-50" : ""}`}>
            <details className="group overflow-hidden rounded-2xl border border-navy/10 bg-panel/20">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[12px] font-extrabold text-navy transition hover:bg-surface/30 motion-reduce:transition-none">
                <ChevronDown size={14} className="shrink-0 text-mist transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                جزئیات ردیف‌های هزینه (AI، جست‌وجو، SEO، رزرو)
              </summary>
              <ul className="divide-y divide-navy/8 border-t border-navy/8 text-[11.5px] font-bold">
                {e.items.map((it) => (
                  <li key={it.step} className="flex items-center gap-2 px-4 py-2.5">
                    <span className="min-w-0 flex-1 truncate text-navy">{it.label}{it.step.startsWith("ai_search:") || !it.model ? "" : <span className="ms-1 text-mist">· {shortModel(it.model)}</span>}</span>
                    {it.calls > 1 && <span className="text-[10px] text-mist">{faNum(it.calls)} بار</span>}
                    <span className="shrink-0 tabular-nums text-navy-deep" dir="ltr">{fmtUsd(it.usd)}</span>
                  </li>
                ))}
              </ul>
            </details>
            {plan.dailyCapRemainingUsd != null && (
              <p className={`rounded-xl px-3.5 py-2.5 text-[11px] font-bold leading-5 ${overCap ? "border border-gold/25 bg-gold/10 text-gold-deep" : "bg-surface/40 text-mist"}`}>
                {overCap ? "ممکن است به سقف هزینهٔ امروز برسد و بعضی مرحله‌ها اجرا نشوند. " : ""}باقی‌ماندهٔ سقف روزانهٔ هوش مصنوعی: <b dir="ltr">{fmtUsd(plan.dailyCapRemainingUsd)}</b>
              </p>
            )}
          </div>

          {plan.provider ? (
            <p className="rounded-2xl border border-navy/10 bg-surface/30 px-4 py-3 text-[11.5px] font-bold leading-6 text-navy">
              <Sparkles size={13} className="me-1.5 inline text-vio" />با «{plan.provider}» اجرا می‌شود؛ مدل‌ها: جست‌وجو «{(plan.searchModels ?? [])[0] ?? "—"}»، امتیازدهی «{plan.models?.scoring ?? "—"}». مدل هر نقش در تب «هوش مصنوعی» تنظیم می‌شود.
            </p>
          ) : (
          <div className="overflow-hidden rounded-2xl border border-navy/10 bg-panel/15">
            <div className="border-b border-navy/8 bg-surface/20 px-4 py-2">
              <p className="text-[10px] font-extrabold text-mist">تنظیمات پیشرفته</p>
            </div>
            <div className="flex items-center gap-2 px-3 py-2.5 sm:px-4">
              <button type="button" onClick={() => setModelsOpen((o) => !o)} aria-expanded={modelsOpen} className="flex min-w-0 flex-1 items-center gap-2 text-start text-[12px] font-extrabold text-navy">
                <Sparkles size={13} className="shrink-0 text-vio" /> تغییر مدل‌ها برای این اجرا
                {recalc && <Loader2 size={12} className="animate-spin text-mist" />}
                <ChevronDown size={14} className={`ms-auto shrink-0 text-mist transition-transform motion-reduce:transition-none ${modelsOpen ? "rotate-180" : ""}`} />
              </button>
              <Tip text="هر تغییر برآورد هزینه را دوباره حساب می‌کند و برای دفعه‌های بعد هم پیش‌فرض خود شما می‌شود. مدل‌های «پیشنهادی» برای کارهای متنی سبک ارزان و مناسب‌اند." />
            </div>
            {modelsOpen && (
              <ul className="divide-y divide-navy/8 border-t border-navy/10">
                <ModelRow label="جست‌وجوی فروشگاه" tip={`تا ۵ مدل با وب‌سرچ؛ هرکدام جدا جست‌وجو می‌کند و هزینهٔ خودش را دارد و مدلی که منبع وب نیاورد رد می‌شود.${canConfigure ? "" : " فقط مدیر می‌تواند آن را عوض کند."}`}
                  names={plan.searchModels ?? []} open={editing === "search"} onToggle={() => setEditing(editing === "search" ? null : "search")} disabled={!canConfigure}>
                  <ModelPicker hideNote value={plan.searchModels ?? []} onChange={(v) => void change({ search: v })} />
                </ModelRow>
                <li className="flex items-center gap-2 px-3 py-2 sm:px-4">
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
                <li className="px-3 py-2.5 sm:px-4"><button type="button" onClick={() => void change({ reset: true })} className="text-[11px] font-black text-mist underline hover:text-navy">برگرداندن همهٔ مدل‌ها به پیش‌فرض سیستم</button></li>
              </ul>
            )}
          </div>
          )}
        </>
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
  const btn = "grid size-7 place-items-center rounded-full border border-navy/12 text-[14px] font-black text-navy transition hover:border-navy/25 disabled:opacity-40 motion-reduce:transition-none";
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
