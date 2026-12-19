import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertCircle, Check, ChevronDown, FileSearch, Globe, GitMerge, History, Inbox, FlaskConical, Link2, ListTree, Loader2, Radar, Sparkles, X } from "lucide-react";
import { DISCOVERY_STAGES, DISCOVERY_STAGE_LABELS, SEO_INSIGHT_TRACKS, SEO_INSIGHT_TRACK_LABELS, discoveryProgressStageLabel, discoveryProgressStageOrder, discoveryRadarMetrics, discoveryStageUserHint, discoveryStagesSequentialGate, effectiveSeoInsightTrackState, faNum, fmtUsdExact, formatJobSearchCredits, normalizeProgress, type DiscoveryStage, type JobProgress, type JobProgressRunContext, type StageProgress } from "@triboon/shared";
import { SiteFavicon } from "./SiteFavicon";
import { DiscoveryRadar, useFinalizedCount } from "./DiscoveryRadar";
import { Modal, QuietCard, ScoreRing } from "./ui";
import { sourceLabel } from "../lib/scoring";

/** آنچه صحنه از یک کشف لازم دارد (زیرمجموعهٔ پاسخ GET /discovery/:id). */
export interface StageJob {
  id?: number;
  status: "queued" | "running" | "done" | "failed" | "waiting_agent" | "cancelled";
  startedAt: string; finishedAt: string | null;
  progress?: JobProgress | null;
  runs?: { source: string; found: number; error: string | null }[];
  planned?: string[];
  partialRun?: boolean;
}

const ICONS: Record<DiscoveryStage, typeof Radar> = { history: History, search: Radar, merge: GitMerge, sites: Globe, score: Sparkles, seo: Link2, insights: FileSearch, save: Inbox, enrich: FlaskConical };
const EASE = [0.22, 1, 0.36, 1] as const;

const clock = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${faNum(String(Math.floor(s / 60)).padStart(2, "0"))}:${faNum(String(s % 60).padStart(2, "0"))}`; };
/** مدت مرحله: بدون اعشار (جداکنندهٔ «٫» در فونت شبیه «/» است و «۱۵۸٫۱ ث» مثل کسر دیده می‌شد)؛ بالای یک دقیقه «دقیقه و ثانیه» */
const fmtDur = (ms: number, long = false) => {
  const s = Math.max(0, ms) / 1000, u = long ? { m: "دقیقه", s: "ثانیه" } : { m: "د", s: "ث" };
  if (s < 1) return long ? "کمتر از ۱ ثانیه" : "کمتر از ۱ ث";
  if (s < 60) return `${faNum(Math.round(s))} ${u.s}`;
  const m = Math.floor(s / 60), r = Math.round(s % 60);
  return r === 60 ? `${faNum(m + 1)} ${u.m}` : r ? `${faNum(m)} ${u.m} و ${faNum(r)} ${u.s}` : `${faNum(m)} ${u.m}`;
};
const usd = (n: number, detail?: JobProgress["costDetail"]) => {
  if (!detail) return fmtUsdExact(n);
  const parts = [fmtUsdExact(n)];
  if (detail.aiUnknownTokens > 0) parts.push(`نامشخص: ${faNum(detail.aiUnknownTokens)} توکن`);
  const sc = formatJobSearchCredits(detail);
  if (sc) parts.push(`جست‌وجو: ${sc}`);
  if (detail.searchUnattributedCredits && detail.searchUnattributedCredits > 0) parts.push(`جست‌وجوی نامشخص: ${faNum(detail.searchUnattributedCredits)} اعتبار`);
  return parts.join(" · ");
};

/** ثانیه‌شمار؛ فقط تا وقتی کشف در حال اجراست می‌تپد. */
function useElapsed(startedAt: string, finishedAt: string | null, live: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!live) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [live]);
  const start = new Date(startedAt).getTime();
  return (finishedAt ? new Date(finishedAt).getTime() : live ? now : Date.now()) - start;
}

function SupplyCounterRow({ p }: { p: JobProgress }) {
  const c = p.counts;
  const raw = c.rawHits ?? p.outcome?.telemetry?.rawHits ?? 0;
  const unique = p.outcome?.telemetry?.uniqueDomains ?? Math.max(c.fresh ?? 0, c.found ?? 0);
  const qualified = c.qualified ?? c.ranked ?? 0;
  const saved = c.saved ?? p.outcome?.saved;
  const requested = c.requested ?? p.outcome?.requested;
  const cell = (label: string, value: string) => (
    <div className="flex min-h-[3.25rem] flex-col justify-center rounded-xl border border-navy/10 bg-panel/60 px-2.5 py-2">
      <p className="text-[9px] font-extrabold leading-4 text-mist">{label}</p>
      <p className="text-[15px] font-black leading-none text-navy-deep tabular-nums">{value}</p>
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="group" aria-label="شمارنده‌های کشف">
      {cell("هدف", requested != null ? faNum(requested) : "—")}
      {cell("نتایج خام", raw > 0 ? faNum(raw) : "—")}
      {cell("دامنهٔ یکتا", unique > 0 ? faNum(unique) : "—")}
      {cell("واجد شرایط", qualified > 0 ? faNum(qualified) : "—")}
      {cell("ذخیره‌شده", saved != null ? faNum(saved) : "—")}
    </div>
  );
}

/* ---------- گرهٔ یک مرحله ---------- */
/** زیرنویس گره: مدت مرحله وقتی تمام شده، یا وضعیتش. */
function stageLooksIncomplete(stage: DiscoveryStage, st: StageProgress): boolean {
  return stage === "seo" && st.state === "done" && (st.outcome === "partial" || !!(st.detail && /ناقص|بودجه|خطای سرویس/.test(st.detail)));
}

function nodeHint(st: StageProgress, stage?: DiscoveryStage): string | null {
  if (st.state === "done") {
    if (stage && stageLooksIncomplete(stage, st)) return "ناقص";
    return "انجام شد";
  }
  if (st.state === "active") return st.total ? `${faNum(st.done ?? 0)} از ${faNum(st.total)}` : "در حال انجام";
  if (st.state === "failed") return "خطا";
  if (st.state === "skipped") return "رد شد";
  return null;
}

const SHORT_LABELS: Record<DiscoveryStage, string> = {
  history: "سوابق", search: "جست‌وجو", merge: "پالایش", sites: "تطابق سایت",
  enrich: "تحقیق شرکت", seo: "بک‌لینک", score: "امتیازدهی", insights: "تحلیل سئو", save: "ذخیره",
};

function StageButton({ stage, st, selected, onSelect, smartRun }: {
  stage: DiscoveryStage; st: StageProgress; selected: boolean; onSelect: () => void; smartRun: boolean;
}) {
  const title = discoveryProgressStageLabel(stage, smartRun);
  const issue = st.state === "failed" || stageLooksIncomplete(stage, st);
  const Icon = issue ? AlertCircle : st.state === "done" ? Check : ICONS[stage];
  const tone = issue ? "bg-rose-soft/12 text-rose-deep" : st.state === "done" ? "bg-growth/15 text-growth-deep"
    : st.state === "active" ? "bg-vio text-ink" : "bg-navy/5 text-mist";
  const hint = nodeHint(st, stage) ?? "در انتظار";
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} aria-current={st.state === "active" ? "step" : undefined}
      aria-label={`${title}، ${hint}`} title={title}
      className={`flex h-full w-full min-w-0 items-center gap-2 rounded-xl border p-2 text-start transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vio @3xl:flex-col @3xl:text-center ${selected ? "border-vio/45 bg-vio/8 shadow-sm dark:border-vio/70" : "border-transparent hover:bg-navy/5"}`}>
      <span className={`grid size-7 shrink-0 place-items-center rounded-lg ${tone}`}><Icon size={16} aria-hidden /></span>
      <span className="min-w-0">
        <span className="block text-xs font-extrabold leading-5 text-navy-deep">{SHORT_LABELS[stage]}</span>
        <span className={`block text-[11px] font-bold leading-5 tabular-nums ${issue ? "text-rose-deep" : st.state === "active" ? "text-vio" : "text-mist"}`}>{hint}</span>
      </span>
    </button>
  );
}

/** جشن کوچک پایان: چند ذرهٔ رنگی از نشان موفقیت پخش می‌شود و محو می‌شود. */
function Burst() {
  const dots = Array.from({ length: 10 }, (_, i) => { const a = (Math.PI * 2 * i) / 10; return { x: Math.cos(a) * 26, y: Math.sin(a) * 26, c: i % 3 === 0 ? "bg-vio" : i % 3 === 1 ? "bg-growth" : "bg-gold" }; });
  return (
    <span className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
      {dots.map((d, i) => <motion.span key={i} className={`absolute size-1.5 rounded-full ${d.c}`} initial={{ x: 0, y: 0, opacity: 1, scale: 1 }} animate={{ x: d.x, y: d.y, opacity: 0, scale: 0.3 }} transition={{ duration: 0.8, ease: EASE, delay: 0.05 }} />)}
    </span>
  );
}

/* ---------- تیکر فروشگاه‌ها و برترین‌ها ---------- */
function Ticker({ p, stageView }: { p: JobProgress; stageView: Record<DiscoveryStage, StageProgress> }) {
  const showTop = stageView.score.state === "done" && p.top.length > 0;
  const items = showTop ? p.top : [...p.recent].reverse().slice(0, 4);
  return (
    <div className="min-w-0 flex-1">
      <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-black text-navy-deep">
        {showTop ? <><Sparkles size={15} className="text-vio" /> بالاترین امتیازها</> : <><Radar size={15} className="text-vio" /> تازه پیدا شده</>}
      </h4>
      <ul className="grid gap-x-4 @4xl:grid-cols-2">
        {items.map((s) => (
          <li key={s.domain} className="flex items-center gap-2.5 py-2">
            <SiteFavicon domain={s.domain} size={28} />
            <span className="min-w-0 flex-1">
              <bdi className="block truncate text-xs font-extrabold text-navy-deep" title={s.name}>{s.name || s.domain}</bdi>
              {s.name && s.name !== s.domain && <span className="block truncate text-end text-[11px] text-mist" dir="ltr">{s.domain}</span>}
            </span>
            {"score" in s ? <ScoreRing score={s.score} size={32} stroke={3} /> :
              <bdi className="max-w-[35%] truncate text-[11px] font-bold text-mist" title={sourceLabel(s.source)}>{sourceLabel(s.source)}</bdi>}
          </li>
        ))}
        {!items.length && <li className="rounded-xl border border-dashed border-navy/12 px-2 py-4 text-center text-xs text-mist">
          {stageView.search.state === "active" || stageView.search.state === "pending" ? "در انتظار اولین نتیجه" : "سایتی برای نمایش نیست"}
        </li>}
      </ul>
    </div>
  );
}

function SearchDetails({ context, sources, runs, active }: {
  context?: JobProgressRunContext; sources: string[]; runs: Map<string, NonNullable<StageJob["runs"]>[number]>; active: boolean;
}) {
  const ai = context?.aiSearch;
  return (
    <div className="mt-3 space-y-3 text-xs leading-6">
      <ul className="flex flex-wrap gap-2">
        {sources.map((source) => {
          const run = runs.get(source);
          const status = run?.error ? "خطا" : run ? `${faNum(run.found)} نتیجه` : active ? "در انتظار پاسخ" : "بدون گزارش";
          return (
            <li key={source} title={run?.error || sourceLabel(source)} className="flex min-w-0 flex-wrap items-center gap-x-2 rounded-lg bg-surface px-2.5 py-1 font-bold">
              <bdi className="text-navy-deep">{sourceLabel(source)}</bdi>
              <span className={run?.error ? "text-rose-deep" : run ? "text-growth-deep" : "text-mist"}>{status}</span>
            </li>
          );
        })}
      </ul>
      {ai?.skippedForQuota ? (
        <p className="rounded-xl bg-growth/10 p-2.5 text-growth-deep">گوگل به تعداد کافی سایت پیدا کرد. در جست‌وجوی اولیه نیازی به اجرای مدل نبود.</p>
      ) : ai?.phrases.length ? (
        <div className="border-t border-navy/10 pt-2.5">
          <h6 className="mb-1.5 flex items-center gap-1.5 font-extrabold text-navy-deep"><Sparkles size={14} className="text-vio" /> عبارت‌های جست‌وجوی اولیهٔ هوش مصنوعی</h6>
          <ul className="flex flex-wrap gap-1.5">
            {ai.phrases.map((q) => <li key={q} className="min-w-0 rounded-lg bg-vio/7 px-2 py-0.5 font-bold text-vio"><bdi>{q}</bdi></li>)}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/* ---------- پنل جزئیات یک مرحله ---------- */
const TRACK_BADGE: Record<string, string> = {
  pending: "در انتظار", active: "در حال انجام", done: "انجام شد", skipped: "رد شد", failed: "خطا", disabled: "غیرفعال",
};

function SeoInsightTracksPanel({ tracks, costUsd, costDetail, elapsedMs }: {
  tracks: NonNullable<JobProgress["seoInsightTracks"]>;
  costUsd: number;
  costDetail?: JobProgress["costDetail"];
  elapsedMs: number;
}) {
  const activeIds = SEO_INSIGHT_TRACKS.filter((id) => tracks[id] && tracks[id]!.state !== "disabled");
  if (!activeIds.length) return null;
  return (
    <div className="mt-3 space-y-2 border-t border-navy/8 pt-3">
      <p className="text-[10.5px] font-black text-mist">زیرمراحل تحلیل جامع سئو</p>
      <ul className="space-y-1.5">
        {SEO_INSIGHT_TRACKS.map((id) => {
          const tr = tracks[id];
          if (!tr || tr.state === "disabled") return null;
          const label = SEO_INSIGHT_TRACK_LABELS[id];
          const effState = effectiveSeoInsightTrackState(tr);
          const badge = TRACK_BADGE[effState] ?? effState;
          const counter = tr.total != null && tr.total > 0 ? `${faNum(tr.done ?? 0)} از ${faNum(tr.total)}` : null;
          return (
            <li key={id} className={`rounded-xl px-2.5 py-2 text-[10.5px] font-bold leading-5 ${effState === "active" ? "bg-vio/8 text-navy" : "bg-surface/50 text-navy/85"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-navy-deep">{label}</span>
                <span className="rounded-full bg-navy/6 px-2 py-0.5 text-[9px] font-extrabold text-mist">{badge}</span>
                {counter && <span className="ms-auto tabular-nums text-vio">{counter}</span>}
              </div>
              {tr.detail && <p className="mt-0.5 text-[10px] text-mist">{tr.detail}</p>}
            </li>
          );
        })}
      </ul>
      <p className="text-[10px] font-bold text-mist">
        هزینهٔ ثبت‌شده تا اینجا: {usd(costUsd, costDetail)} · زمان سپری‌شده: {fmtDur(elapsedMs, true)}
        {costDetail?.searchCacheHits ? ` · ${faNum(costDetail.searchCacheHits)} بار کش جست‌وجو` : ""}
      </p>
    </div>
  );
}

function Detail({
  stage,
  st,
  children,
  progress,
  elapsedMs,
  runContext,
  expanded,
}: {
  stage: DiscoveryStage;
  st: StageProgress;
  children?: ReactNode;
  progress?: JobProgress;
  elapsedMs?: number;
  runContext?: JobProgressRunContext;
  /** مرحله‌ای که کاربر از قطار انتخاب کرده — توضیح تکمیلی نشان داده می‌شود */
  expanded?: boolean;
}) {
  const took = st.startedAt && st.endedAt ? st.endedAt - st.startedAt : null;
  const pct = st.total ? Math.min(100, Math.round(((st.done ?? 0) / st.total) * 100)) : null;
  const badge = { pending: "در انتظار", active: "در حال انجام", done: "انجام شد", skipped: "رد شد", failed: "خطا" }[st.state];
  const hint = stage === "search"
    ? "سایت‌های مرتبط با نیاز شما از منابع فعال پیدا می‌شوند."
    : discoveryStageUserHint(stage, runContext);
  const lead = st.detail?.trim() || hint;
  const showLongHint = hint && hint !== lead && (expanded || st.state === "active");

  return (
    <motion.div
      key={stage}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: EASE }}
      className="min-w-0 rounded-2xl border border-navy/10 bg-panel p-3 text-navy [overflow-wrap:anywhere] @xl:p-4"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1" aria-live="polite">
        {st.state === "active" ? <Loader2 size={12} className="shrink-0 animate-spin text-vio" aria-hidden /> : null}
        <h5 className="text-sm font-black text-navy-deep">{discoveryProgressStageLabel(stage, runContext?.analysisMode === "smart")}</h5>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${st.state === "done" ? "bg-growth/15 text-growth-deep" : st.state === "failed" ? "bg-rose-soft/15 text-rose-deep" : st.state === "active" ? "bg-vio/10 text-vio" : "bg-navy/6 text-mist"}`}
        >
          {badge}
        </span>
        {st.total != null && st.total > 0 ? (
          <span className="ms-auto text-xs font-extrabold tabular-nums text-vio">
            {faNum(st.done ?? 0)} از {faNum(st.total)}
          </span>
        ) : expanded && took != null ? (
          <span className="ms-auto text-xs font-bold text-mist">{fmtDur(took, true)}</span>
        ) : null}
      </div>
      <p className="mt-2 text-[13px] font-bold leading-6 text-navy">{lead}</p>
      {showLongHint ? <p className="mt-1 text-xs leading-6 text-mist">{hint}</p> : null}
      {st.state === "active" && (
        <div className="mt-1.5 flex items-center gap-2">
          <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-navy/8" role="progressbar" aria-label="پیشرفت مرحله" aria-valuenow={pct ?? undefined} aria-valuemin={0} aria-valuemax={100}>
            {pct != null ? (
              <motion.div className="h-full rounded-full bg-vio" initial={false} animate={{ width: `${pct}%` }} transition={{ duration: 0.4, ease: EASE }} />
            ) : (
              <div className="relative h-full w-full">
                <span className="absolute inset-y-0 w-1/3 rounded-full bg-vio/70" style={{ animation: "indeterminate 1.4s ease-in-out infinite" }} />
              </div>
            )}
          </div>
        </div>
      )}
      {children}
      {expanded && stage === "insights" && progress?.seoInsightTracks && (st.state === "active" || st.state === "done") && (
        <SeoInsightTracksPanel tracks={progress.seoInsightTracks} costUsd={progress.costUsd} costDetail={progress.costDetail} elapsedMs={elapsedMs ?? 0} />
      )}
      {st.notes.length > 0 && (
        <details className="mt-3 border-t border-navy/8 pt-2 text-xs leading-6">
          <summary className="cursor-pointer font-bold text-vio">گزارش این مرحله ({faNum(st.notes.length)})</summary>
          <ul className="mt-1.5 max-h-48 space-y-1 overflow-y-auto text-navy">
            {st.notes.map((n, i) => (
              <li key={i}>• {n}</li>
            ))}
          </ul>
        </details>
      )}
    </motion.div>
  );
}

/**
 * صحنهٔ کشف زنده: قطار مرحله‌ها، رادار با منبع‌های دورش، تیکر فروشگاه‌ها و جزئیات هر مرحله.
 * همهٔ عددها از progress واقعی runner می‌آیند. بعد از پایان به یک خلاصهٔ جمع‌وجور تبدیل می‌شود که با «مشاهدهٔ مراحل» باز می‌شود.
 */
export function DiscoveryStage({ job, onCancel, cancelling, metricsInParent = false, dock = null, collapseWhenOffpageBackground = false }: { job: StageJob; onCancel?: () => void; cancelling?: boolean; /** شاخص‌های KPI در پنل والد؛ از تکرار زمان/هزینه در خلاصه جلوگیری می‌شود */ metricsInParent?: boolean; /** اگر باشد، دکمهٔ مراحل در این گره و جزئیات در پنجره نشان داده می‌شود */ dock?: HTMLElement | null; /** کشف تمام شده ولی بک‌لینک روی کارت‌ها ادامه دارد → صحنه جمع شود */ collapseWhenOffpageBackground?: boolean; }) {
  const reduce = !!useReducedMotion();
  const p = job.progress ? normalizeProgress(job.progress) : null;
  const live = job.status === "queued" || job.status === "running";
  const elapsed = useElapsed(job.startedAt, job.finishedAt, live);
  const radar = p ? discoveryRadarMetrics(p) : null;
  const runId = String(job.id ?? job.startedAt);
  const count = useFinalizedCount(runId, radar?.deliverable ?? 0, reduce);
  const revealing = count < (radar?.deliverable ?? 0);
  const [pinned, setPinned] = useState<DiscoveryStage | null>(null);
  // پایان زنده‌دیده‌شده: کمی جشن، بعد جمع می‌شود؛ صفحه‌ای که با کشفِ تمام‌شده باز می‌شود از اول جمع‌شده است
  const wasLive = useRef(live);
  useEffect(() => { setPinned(null); }, [job.startedAt]);
  const [open, setOpen] = useState(live);
  useEffect(() => {
    if (live) { wasLive.current = true; setOpen(true); return; }
    if (collapseWhenOffpageBackground && job.status === "done") {
      wasLive.current = false;
      setOpen(false);
      return;
    }
    if (!wasLive.current || pinned || revealing) return;
    const t = setTimeout(() => { wasLive.current = false; setOpen(false); }, 4500);
    return () => clearTimeout(t);
  }, [live, job.status, pinned, revealing, collapseWhenOffpageBackground]);

  const runs = useMemo(() => new Map((job.runs ?? []).map((r) => [r.source, r])), [job.runs]);
  const keys = useMemo(() => [...new Set([...(job.planned ?? []), ...runs.keys()])], [job.planned, runs]);
  if (!p) return null;

  const smartRun = p.runContext?.analysisMode === "smart";
  const stageOrder = discoveryProgressStageOrder(smartRun);
  const visible = stageOrder.filter((s) => {
    if (s === "merge" || s === "save") return false;
    if (smartRun && (s === "insights" || s === "enrich" || s === "sites")) return false;
    return p.stages[s].state !== "skipped";
  });
  const stageView = live ? discoveryStagesSequentialGate(p.stages, visible) : p.stages;
  const active = visible.find((s) => stageView[s].state === "active");
  const lastTouched = [...visible].reverse().find((s) => stageView[s].state !== "pending");
  const selection = pinned && visible.includes(pinned) ? pinned : null;
  const shown = selection ?? active ?? lastTouched ?? visible[0] ?? "search";
  const doneCount = visible.filter((s) => stageView[s].state === "done").length;
  const stopped = job.status === "failed" || job.status === "cancelled";

  // پیشرفت کلی: مرحله‌های تمام‌شده + بخشی از مرحلهٔ فعال
  const activeFrac = active && stageView[active].total ? (stageView[active].done ?? 0) / stageView[active].total! : 0;
  const overall = job.status === "done" ? 1 : Math.min(1, (doneCount + activeFrac) / Math.max(1, visible.length));
  const justFinished = wasLive.current && !live && job.status === "done";


  /* خلاصهٔ جمع‌شده */
  if (!open && !live && !dock) {
    return (
      <motion.div initial={reduce ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}
        className="flex flex-wrap items-center gap-3 rounded-2xl border border-navy/10 bg-surface/40 px-4 py-2.5 text-[11.5px] font-bold text-navy">
        <span className="flex items-center gap-1" aria-hidden>
          {visible.map((s, i) => <motion.span key={s} initial={reduce ? false : { scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.04, type: "spring", stiffness: 400, damping: 18 }} title={`${DISCOVERY_STAGE_LABELS[s]}: ${nodeHint(p.stages[s]) ?? "در انتظار"}`}
            className={`size-2 rounded-full ${p.stages[s].state === "done" ? "bg-growth" : p.stages[s].state === "failed" ? "bg-rose-soft" : p.stages[s].state === "skipped" ? "bg-navy/20" : "bg-navy/10"}`} />)}
        </span>
        {!metricsInParent && (
          <span>{job.status === "cancelled" ? "کشف لغو شد" : job.status === "failed" ? "کشف ناموفق بود" : job.partialRun ? `کشف ناقص · ${faNum(p.counts.saved ?? p.counts.fresh)} ذخیره‌شده` : DISCOVERY_STAGES.some((k) => p.stages[k].state === "failed") ? `کشف با خطا تمام شد · ${faNum(p.counts.saved ?? p.counts.fresh)} ذخیره‌شده` : `کشف تمام شد · ${faNum(p.counts.saved ?? p.counts.fresh)} از ${faNum(p.outcome?.requested ?? p.counts.requested ?? "؟")} وب ذخیره شد`}</span>
        )}
        {metricsInParent && (
          <span className="text-mist">
            {radar?.requested ? <span className="me-3 font-black text-growth-deep">{faNum(count)} از {faNum(radar.requested)} سایت نهایی</span> : null}
            {job.status === "cancelled" ? "مراحل کشف (لغوشده)" : job.status === "failed" ? "مراحل کشف (ناموفق)" : job.partialRun ? "مراحل کشف (ناقص)" : "مراحل کشف"}
            {" · "}
            <b className="text-navy">{faNum(doneCount)}</b> از <b className="text-navy">{faNum(visible.length)}</b> مرحله
          </span>
        )}
        {!metricsInParent && <span className="text-mist">{clock(elapsed)}{p.costUsd > 0 || p.costDetail ? ` · ${usd(p.costUsd, p.costDetail)}` : ""}</span>}
        <button type="button" onClick={() => setOpen(true)} className="ms-auto flex items-center gap-1 text-[11px] font-black text-vio">مشاهدهٔ مراحل <ChevronDown size={13} /></button>
      </motion.div>
    );
  }

  const scene = (
    <motion.section initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }} aria-label="پیشرفت زندهٔ کشف"
      className="@container relative min-w-0 space-y-3 rounded-2xl border border-vio/15 bg-gradient-to-b from-vio/[0.04] to-surface/40 p-2.5 sm:p-4">
      {!metricsInParent ? <SupplyCounterRow p={p} /> : null}
      <header className="flex flex-wrap items-center gap-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-navy-deep" aria-live="polite">
          {live ? <Loader2 size={14} className="animate-spin text-vio" /> : stopped ? <X size={14} className="text-rose-deep" /> : (
            <span className="relative grid size-5 place-items-center rounded-full bg-growth/15">
              <motion.span initial={reduce ? false : { scale: 0, rotate: -45 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 420, damping: 16 }}><Check size={12} strokeWidth={3} className="text-growth-deep" /></motion.span>
              {justFinished && !reduce && <Burst />}
            </span>
          )}
          {job.status === "queued" ? "در صف کشف…" : active && live ? `مرحلهٔ ${faNum(visible.indexOf(active) + 1)} از ${faNum(visible.length)} · ${discoveryProgressStageLabel(active, smartRun)}` : live ? "کشف در حال انجام است" : job.status === "cancelled" ? "کشف لغو شد" : job.status === "failed" ? "کشف ناموفق بود" : job.partialRun ? "کشف ناقص (مهلت زمانی)" : "کشف تمام شد"}
        </h3>
        {p.runContext?.analysisModeLabel ? (
          <span className="hidden rounded-full bg-vio/12 px-2.5 py-1 text-[11px] font-extrabold text-vio @sm:inline">{p.runContext.analysisModeLabel}</span>
        ) : null}
        {!metricsInParent && <span className="rounded-full bg-navy/6 px-2.5 py-0.5 text-[10.5px] font-extrabold tabular-nums text-navy" dir="ltr">{clock(elapsed)}</span>}
        {!metricsInParent && (p.costUsd > 0 || p.costDetail) && <span className="text-[10.5px] font-bold text-mist">هزینه تا اینجا <b dir="ltr" className="text-navy">{usd(p.costUsd, p.costDetail)}</b></span>}
        <span className="ms-auto flex items-center gap-2">
          {live && onCancel && <button type="button" onClick={onCancel} disabled={cancelling} className="min-h-9 rounded-xl border border-rose-soft/30 px-3 text-xs font-bold text-rose-deep hover:bg-rose-soft/10 disabled:opacity-50">لغو کشف</button>}
          {!live && !dock && <button type="button" onClick={() => setOpen(false)} className="text-[11px] font-black text-mist hover:text-navy">جمع کردن</button>}
        </span>
      </header>
      {/* نوار پیشرفت کلی */}
      <div className="h-1 overflow-hidden rounded-full bg-navy/8" role="progressbar" aria-label="پیشرفت کلی کشف" aria-valuenow={Math.round(overall * 100)} aria-valuemin={0} aria-valuemax={100}>
        <motion.div className={`relative h-full rounded-full ${stopped ? "bg-rose-soft" : "bg-gradient-to-l from-growth to-vio"}`} initial={false} animate={{ width: `${overall * 100}%` }} transition={{ duration: 0.7, ease: EASE }}>
          {live && !reduce && <span className="absolute inset-y-0 end-0 w-8 rounded-full bg-white/40 blur-[2px]" style={{ animation: "pulse-ring 1.6s ease-out infinite" }} />}
        </motion.div>
      </div>

      <ol aria-label="مراحل کشف" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2"
        >
        {visible.map((s) => (
          <li key={s} className="min-w-0">
            <StageButton stage={s} st={stageView[s]} selected={shown === s} smartRun={smartRun} onSelect={() => setPinned(selection === s ? null : s)} />
          </li>
        ))}
      </ol>
      {selection && live && (
        <button type="button" onClick={() => setPinned(null)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-vio/10 px-3 text-xs font-bold text-vio">
          <Radar size={15} /> بازگشت به مرحلهٔ زنده
        </button>
      )}

      <div className="grid min-w-0 items-start gap-3 @2xl:grid-cols-[minmax(15rem,32%)_minmax(0,1fr)]">
        <DiscoveryRadar progress={p} count={count} requested={radar?.requested} live={live || revealing} reduce={reduce} />
        <div className="min-w-0 space-y-3">
        <AnimatePresence mode="wait" initial={false}>
          <Detail key={shown} stage={shown} st={stageView[shown]} progress={p} elapsedMs={elapsed} runContext={p.runContext} expanded={selection === shown}>
            {shown === "search" && <SearchDetails context={p.runContext} sources={keys} runs={runs} active={live && active === "search"} />}
          </Detail>
        </AnimatePresence>
        {(p.top.length > 0 || p.recent.length > 0) && (
          <div className="min-w-0 rounded-2xl border border-navy/8 bg-panel p-3">
            <Ticker p={p} stageView={stageView} />
          </div>
        )}
        </div>
      </div>
      {p.runContext?.pledgeFa?.length ? (
        <details dir="rtl" className="group rounded-2xl border border-vio/15 bg-vio/[0.04] px-3 py-2 text-right text-xs font-bold text-navy">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-extrabold text-vio marker:content-none [&::-webkit-details-marker]:hidden">
            <span>
              این اجرا دقیقاً چه می‌کند؟ <span className="text-mist font-bold">({faNum(p.runContext.pledgeFa.length)} مورد)</span>
            </span>
            <ChevronDown size={14} className="shrink-0 text-vio/80 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="mt-2 space-y-1.5 leading-6 text-navy/90" role="list">
            {p.runContext.pledgeFa.map((line, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0 text-vio" aria-hidden>✓</span>
                <span className="min-w-0 flex-1 text-pretty">{line}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

    </motion.section>
  );

  if (dock && !live) {
    const stageMeta = job.status === "cancelled" ? "لغو شد" : job.status === "failed" ? "ناموفق" : job.partialRun ? "ناقص" : "تمام شد";
    return (
      <>
        {createPortal(
          <QuietCard compact icon={<ListTree size={13} />} title="مراحل کشف" meta={`${faNum(doneCount)} از ${faNum(visible.length)} · ${stageMeta}`} onClick={() => setOpen(true)} />,
          dock,
        )}
        <Modal open={open} onClose={() => setOpen(false)} wide label="مراحل کشف">
          <div className="pe-8">{scene}</div>
        </Modal>
      </>
    );
  }

  return scene;
}

/* ---------- فقط توسعه: خط زمانی ساختگی برای دیدن و تنظیم انیمیشن (?demo=1) ---------- */
export function useDemoJob(enabled: boolean): StageJob | null {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setT((x) => (x >= 50 ? 0 : x + 1)), 700);
    return () => clearInterval(id);
  }, [enabled]);
  return useMemo(() => {
    if (!enabled) return null;
    const now = Date.now();
    const st = (k: DiscoveryStage, from: number, to: number, detail: string, total?: number, skip = false): StageProgress => {
      const state = t < from ? "pending" : t < to ? "active" : skip ? "skipped" : "done";
      const prog = total ? Math.min(total, Math.round(((t - from) / (to - from)) * total)) : undefined;
      return { state, detail: state === "pending" ? undefined : state === "active" ? detail : skip ? "خواندن سایت‌ها در این پروفایل خاموش است" : detail, startedAt: t >= from ? now - (t - from) * 700 : undefined, endedAt: t >= to ? now - (t - to) * 700 : undefined, done: state === "active" ? prog : state === "done" ? total : undefined, total, notes: t >= from ? [`یادداشت نمونهٔ مرحلهٔ ${DISCOVERY_STAGE_LABELS[k]}`] : [] };
    };
    const shops = [["فروشگاه نمونهٔ یک", "demo-one.ir"], ["دفتر و تحریر الف", "alef-tahrir.com"], ["بازار نوشت‌افزار", "nevesht.shop"], ["پارس خودکار", "pars-pen.ir"], ["دفتر مشق نو", "moshgh-no.ir"], ["کاغذ ایرانیان", "kaghaz-iranian.com"]];
    const requested = 12;
    const found = Math.min(shops.length * 4, Math.max(0, (t - 1) * 2));
    const supplementLive = t >= 38;
    const fresh = supplementLive ? 0 : t >= 19 ? found : 0;
    const savedLive = supplementLive ? Math.min(requested, Math.max(0, Math.floor((t - 37) * 1.5))) : undefined;
    const recent = shops.slice(0, Math.min(shops.length, Math.max(1, Math.floor(found / 2)))).map(([name, domain], i) => ({ name, domain, source: i % 2 ? "ai:openai/gpt-5.6-luna" : "google" }));
    const progress: JobProgress = {
      stages: { history: st("history", 0, 1, "بررسی تأمین‌کننده‌های قبلی"), search: st("search", 1, 14, "۳ منبع در حال جست‌وجو", 3), merge: st("merge", 14, 19, "یکتاسازی بر اساس دامنه"), sites: st("sites", 19, 19, "", undefined, true), score: st("score", 19, 34, "پرسش هوشمند از مدل", 4), seo: st("seo", 34, 37, "جست‌وجوی رپورتاژ و بک‌لینک", 3), insights: st("insights", 37, 40, "تحلیل تکمیلی سئو", 5), save: st("save", 40, 46, supplementLive ? "دور تکمیلی" : "ذخیره در صف تأیید"), enrich: st("enrich", 46, 50, "تحقیق دربارهٔ شرکت‌های برتر") },
      counts: { found, fresh, rawHits: found > 0 ? found * 2 + 1 : 0, ranked: t >= 36 ? Math.max(found, shops.length) : 0, qualified: t >= 36 ? Math.max(found, shops.length) : 0, saved: savedLive, requested },
      seoInsightTracks: t >= 37 ? {
        onPage: { state: t >= 40 ? "done" : "active", done: Math.min(4, Math.max(1, t - 36)), total: 4 },
        openPageScore: { state: t >= 42 ? "done" : "active", detail: "در پس‌زمینه، بدون توقف ذخیره", done: 1, total: 4 },
        brokenLinks: { state: t >= 44 ? "done" : "pending", done: t >= 44 ? 4 : 0, total: 4 },
        googleVisibility: { state: "disabled", detail: "غیرفعال در این اجرا" },
        brandMention: { state: "disabled", detail: "غیرفعال در این اجرا" },
      } : undefined,
      adaptive: supplementLive ? { ephemeralQueries: ["عمده‌فروشی لوازم اداری"], complementCount: 1, supplementRound: Math.min(3, t - 37), supplementMax: 5, stopCode: null, stopMessage: null } : undefined,
      recent,
      top: t >= 36 ? shops.slice(0, 3).map(([name, domain], i) => ({ name, domain, score: 82 - i * 9 })) : [], costUsd: t > 3 ? 0.012 * t : 0, startedAt: now - t * 700, updatedAt: now,
    };
    const done = t >= 50;
    return {
      status: done ? "done" : "running", startedAt: new Date(now - t * 700).toISOString(), finishedAt: done ? new Date(now).toISOString() : null, progress,
      planned: ["google", "ai:openai/gpt-5.6-luna", "torob"],
      runs: [t >= 6 ? { source: "google", found: 5, error: null } : null, t >= 10 ? { source: "ai:openai/gpt-5.6-luna", found: 9, error: null } : null, t >= 12 ? { source: "torob", found: 0, error: "ترب پاسخ ۴۰۳ داد" } : null].filter((x): x is NonNullable<typeof x> => !!x),
    };
  }, [enabled, t]);
}
