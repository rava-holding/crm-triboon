import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertCircle, Check, ChevronDown, FileSearch, Globe, GitMerge, History, Inbox, FlaskConical, Link2, Loader2, Minus, Radar, Sparkles, X } from "lucide-react";
import { DISCOVERY_STAGES, DISCOVERY_STAGE_LABELS, SEO_INSIGHT_TRACKS, SEO_INSIGHT_TRACK_LABELS, discoveryProgressStageLabel, discoveryProgressStageOrder, discoveryRadarMetrics, discoveryStageUserHint, discoveryStagesSequentialGate, discoverySupplyMetrics, effectiveSeoInsightTrackState, faNum, fmtUsdExact, formatJobSearchCredits, normalizeProgress, type DiscoveryStage, type JobProgress, type JobProgressRunContext, type StageProgress } from "@triboon/shared";
import { CountUp, HoverTip, ScoreRing, colorFor } from "./ui";
import { sourceLabel } from "../lib/scoring";

/** آنچه صحنه از یک کشف لازم دارد (زیرمجموعهٔ پاسخ GET /discovery/:id). */
export interface StageJob {
  status: "queued" | "running" | "done" | "failed" | "waiting_agent" | "cancelled";
  startedAt: string; finishedAt: string | null;
  progress: JobProgress | null;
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
    return st.startedAt && st.endedAt ? fmtDur(st.endedAt - st.startedAt) : "انجام شد";
  }
  if (st.state === "active") return st.total ? `${faNum(st.done ?? 0)} از ${faNum(st.total)}` : "در حال انجام";
  if (st.state === "failed") return "خطا";
  if (st.state === "skipped") return "رد شد";
  return null;
}

function Node({ stage, st, selected, onSelect, reduce, index, runContext, aiHeavy, smartRun }: { stage: DiscoveryStage; st: StageProgress; selected: boolean; onSelect: () => void; reduce: boolean; index: number; runContext?: JobProgressRunContext; aiHeavy?: boolean; smartRun?: boolean }) {
  const stageTitle = discoveryProgressStageLabel(stage, !!smartRun);
  const Icon = ICONS[stage];
  const hint = nodeHint(st, stage);
  const incomplete = stageLooksIncomplete(stage, st);
  const donePartial = st.state === "done" && incomplete;
  const tone = donePartial ? "border-gold/50 bg-gold/12 text-gold-deep" : st.state === "done" ? "border-growth bg-growth/15 text-growth-deep" : st.state === "failed" ? "border-rose-soft bg-rose-soft/15 text-rose-deep" : st.state === "active" ? "border-vio bg-vio/10 text-vio" : st.state === "skipped" ? "border-dashed border-navy/20 text-mist/70" : "border-navy/15 text-mist/60";
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} aria-label={`${stageTitle}: ${st.detail ?? st.state}`} className="group relative z-10 flex w-full min-w-0 flex-col items-center gap-1 outline-none">
      <HoverTip text={discoveryStageUserHint(stage, runContext)} side="top" arrow>
      <motion.span
        animate={st.state === "failed" && !reduce ? { x: [0, -4, 4, -3, 3, 0], opacity: 1, scale: 1 } : { x: 0, opacity: 1, scale: 1 }} transition={{ duration: 0.45, delay: st.state === "failed" ? 0 : index * 0.05 }}
        initial={reduce ? false : { opacity: 0, scale: 0.6 }} whileHover={reduce ? undefined : { scale: 1.08 }} whileTap={reduce ? undefined : { scale: 0.95 }}
        className={`relative grid size-11 place-items-center rounded-full border-2 bg-panel transition-[color,border-color,box-shadow] duration-300 ${tone} ${st.state === "done" ? "shadow-[0_0_18px_-4px_var(--color-growth)]" : st.state === "active" ? "shadow-[0_0_22px_-3px_var(--color-vio)]" : ""} ${selected ? "ring-2 ring-vio/30 ring-offset-2 ring-offset-transparent" : ""}`}>
        {st.state === "active" && !reduce && <span className="absolute inset-0 rounded-full border-2 border-vio" style={{ animation: "pulse-ring 1.8s ease-out infinite" }} />}
        <AnimatePresence mode="popLayout" initial={false}>
          {st.state === "done" ? (
            donePartial
              ? <motion.span key="partial" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 420, damping: 18 }}><AlertCircle size={18} strokeWidth={2.5} /></motion.span>
              : <motion.span key="done" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 420, damping: 18 }}><Check size={18} strokeWidth={3} /></motion.span>
          ) : st.state === "failed" ? (
            <motion.span key="fail" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 420, damping: 18 }}><X size={18} strokeWidth={3} /></motion.span>
          ) : st.state === "skipped" ? (
            <motion.span key="skip" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><Minus size={16} /></motion.span>
          ) : (
            <motion.span key="icon" animate={st.state === "active" && !reduce ? { scale: [1, 1.14, 1], rotate: stage === "search" || stage === "sites" ? 360 : [0, -8, 8, 0] } : { scale: 1, rotate: 0 }}
              transition={st.state === "active" ? { duration: stage === "search" || stage === "sites" ? 2.4 : 1.6, repeat: Infinity, ease: stage === "search" || stage === "sites" ? "linear" : "easeInOut" } : { duration: 0.2 }}>
              <Icon size={18} />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.span>
      </HoverTip>
      <span className={`flex max-w-full items-center justify-center gap-0.5 truncate text-[10.5px] font-extrabold transition-colors ${st.state === "active" ? "text-navy-deep" : st.state === "pending" || st.state === "skipped" ? "text-mist" : "text-navy"}`}>
        {aiHeavy ? <Sparkles size={10} className="shrink-0 text-vio" aria-hidden /> : null}
        <span className="truncate">{stageTitle}{incomplete ? " · ناقص" : ""}</span>
      </span>
      <AnimatePresence mode="wait" initial={false}>
        {hint && <motion.span key={hint} initial={reduce ? false : { opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
          className={`text-[9.5px] font-bold tabular-nums ${st.state === "failed" ? "text-rose-deep" : st.state === "active" ? "text-vio" : "text-mist/80"}`}>{hint}</motion.span>}
      </AnimatePresence>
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

/* ---------- رادار مرکزی (بصری) — شمارنده از props عملکردی همان قبلی است ---------- */
const RADAR_C = 110;
const RADAR_R = 98;

function sourcePinState(r: { found: number; error: string | null } | undefined, live: boolean): "ok" | "fail" | "run" | "hide" {
  if (!r) return live ? "run" : "hide";
  if (r.error) return "fail";
  if (r.found > 0) return "ok";
  return live ? "run" : "hide";
}

function Radar3({
  keys,
  runs,
  deliverable,
  scanPool,
  live,
  reduce,
  targetFrac,
  targetRequested,
}: {
  keys: string[];
  runs: Map<string, { found: number; error: string | null }>;
  /** تعداد بررسی‌شده که قرار است در نتیجه نشان داده شود */
  deliverable: number;
  /** فقط برای بلیپ‌های تزئینی رادار؛ به کاربر نمایش داده نمی‌شود */
  scanPool: number;
  live: boolean;
  reduce: boolean;
  targetFrac?: number | null;
  targetRequested?: number;
}) {
  const ringPct = targetFrac != null && targetFrac > 0 ? Math.min(1, targetFrac) : null;
  const prevDeliverable = useRef(deliverable);
  const [hitPulse, setHitPulse] = useState(false);
  useEffect(() => {
    if (reduce || deliverable <= prevDeliverable.current) {
      prevDeliverable.current = deliverable;
      return;
    }
    setHitPulse(true);
    const t = setTimeout(() => setHitPulse(false), 700);
    prevDeliverable.current = deliverable;
    return () => clearTimeout(t);
  }, [deliverable, reduce]);

  const pins = useMemo(() => {
    const visible = keys
      .map((k, i) => ({ k, i, r: runs.get(k), state: sourcePinState(runs.get(k), live) }))
      .filter((x) => x.state !== "hide");
    const n = visible.length || 1;
    return visible.map((x, idx) => {
      const deg = -90 + (360 / n) * idx;
      const rad = (deg * Math.PI) / 180;
      const rr = RADAR_R - 8;
      return { ...x, x: RADAR_C + Math.cos(rad) * rr, y: RADAR_C + Math.sin(rad) * rr, deg };
    });
  }, [keys, runs, live]);

  const blips = useMemo(() => {
    const n = Math.min(4, scanPool);
    if (n <= 0) return [];
    return Array.from({ length: n }, (_, i) => {
      const a = ((i * 1.618033988749895) % 1) * Math.PI * 2 - Math.PI / 2;
      const dist = 28 + (i % 4) * 12 + (i % 2) * 6;
      return { id: i, cx: RADAR_C + Math.cos(a) * dist, cy: RADAR_C + Math.sin(a) * dist };
    });
  }, [scanPool]);

  const showTarget = targetRequested != null && targetRequested > 0;
  const aria = showTarget
    ? `آماده برای نمایش: ${faNum(deliverable)} از ${faNum(targetRequested)}`
    : `آماده برای نمایش: ${faNum(deliverable)}`;

  return (
    <div className={`discovery-radar relative mx-auto size-[96px] shrink-0 sm:size-[108px] ${live ? "pb-3.5" : ""}`} role="img" aria-label={aria}>
      <div
        className={`pointer-events-none absolute inset-[6%] rounded-full bg-gradient-to-b from-vio/8 via-transparent to-growth/6 blur-md dark:from-vio/12 dark:to-growth/8 ${live ? "opacity-70" : "opacity-40"}`}
        aria-hidden
      />
      <div className="relative size-full overflow-visible">
        <svg viewBox="0 0 220 220" className="size-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id="discoveryRadarProg" x1="20%" y1="80%" x2="80%" y2="20%">
              <stop offset="0%" stopColor="var(--color-vio)" />
              <stop offset="100%" stopColor="var(--color-growth)" />
            </linearGradient>
          </defs>
          {Array.from({ length: 36 }, (_, i) => {
            const a = (i / 36) * Math.PI * 2 - Math.PI / 2;
            const major = i % 3 === 0;
            const r0 = major ? RADAR_R - 5 : RADAR_R - 2;
            const r1 = RADAR_R;
            return (
              <line
                key={i}
                x1={RADAR_C + Math.cos(a) * r0}
                y1={RADAR_C + Math.sin(a) * r0}
                x2={RADAR_C + Math.cos(a) * r1}
                y2={RADAR_C + Math.sin(a) * r1}
                stroke="currentColor"
                className={major ? "text-navy/18 dark:text-mist/24" : "text-navy/8 dark:text-mist/12"}
                strokeWidth={major ? 1 : 0.6}
              />
            );
          })}
          {[48, 78].map((r) => (
            <circle key={r} cx={RADAR_C} cy={RADAR_C} r={r} fill="none" stroke="currentColor" className="text-navy/6 dark:text-mist/10" strokeWidth="0.6" />
          ))}
          <line x1={RADAR_C} y1={18} x2={RADAR_C} y2={202} stroke="currentColor" className="text-navy/6 dark:text-mist/10" strokeWidth="0.5" />
          <line x1={18} y1={RADAR_C} x2={202} y2={RADAR_C} stroke="currentColor" className="text-navy/6 dark:text-mist/10" strokeWidth="0.5" />
          <circle cx={RADAR_C} cy={RADAR_C} r={RADAR_R} fill="none" stroke="currentColor" className="text-navy/10 dark:text-mist/16" strokeWidth="6" />
          {ringPct != null ? (
            <circle
              cx={RADAR_C}
              cy={RADAR_C}
              r={RADAR_R}
              fill="none"
              stroke="url(#discoveryRadarProg)"
              strokeWidth="6"
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray={`${ringPct} 1`}
              transform={`rotate(-90 ${RADAR_C} ${RADAR_C})`}
            />
          ) : null}
          {blips.map((b) => (
            <g key={b.id}>
              <circle cx={b.cx} cy={b.cy} r="5" className="fill-vio/25" />
              <circle cx={b.cx} cy={b.cy} r="2.2" className="fill-mint dark:fill-growth shadow-sm" />
            </g>
          ))}
        </svg>
        {live && !reduce && (
          <div className="pointer-events-none absolute inset-[3%] overflow-hidden rounded-full" aria-hidden>
            <div className="radar-sweep-smooth absolute inset-[6%] rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,transparent_292deg,color-mix(in_oklab,var(--color-vio)_36%,transparent)_360deg)] opacity-70 dark:opacity-75" />
          </div>
        )}
        {hitPulse && !reduce && (
          <span className="discovery-radar-found-pulse pointer-events-none absolute inset-[18%] rounded-full border-2 border-growth/50" aria-hidden />
        )}
        <div className="absolute inset-0 grid place-items-center">
          <motion.div
            key={deliverable}
            initial={reduce ? false : { scale: 1.08 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.4, ease: EASE }}
            className={`grid aspect-square size-[56%] min-h-0 min-w-0 place-items-center rounded-full border border-vio/15 text-center shadow-[0_0_16px_-12px_var(--color-vio)] dark:border-vio/22 ${live ? "ring-1 ring-vio/10" : "ring-1 ring-growth/10"}`}
            style={{ background: "var(--radar-hub-bg)" }}
          >
            <div className="flex w-[90%] flex-col items-center justify-center leading-none">
              <div className="discovery-radar-count text-[clamp(1rem,3.2vw,1.15rem)] font-black tabular-nums">
                <CountUp value={deliverable} />
              </div>
              {showTarget ? (
                <p className="discovery-radar-meta mt-0.5 text-center text-[7px] font-extrabold leading-tight">
                  از <span className="discovery-radar-target-num font-black">{faNum(targetRequested)}</span>
                </p>
              ) : (
                <p className="discovery-radar-meta mt-0.5 text-center text-[7px] font-extrabold">آماده</p>
              )}
            </div>
          </motion.div>
        </div>
        {pins.map(({ k, r, state, x, y }) => (
          <HoverTip key={k} text={`${sourceLabel(k)}${r?.error ? `: ${r.error}` : r && r.found > 0 ? ` · ${faNum(r.found)}` : live ? " · در حال جست‌وجو" : ""}`} side="top">
            <span
              className={`absolute z-10 grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border text-[7px] font-black shadow-sm transition-colors ${
                state === "ok" ? "border-growth/45 bg-growth/18 text-growth-deep" : state === "fail" ? "border-rose-soft/45 bg-rose-soft/12 text-rose-deep" : "border-vio/35 bg-vio/10 text-vio"
              }`}
              style={{ left: `${(x / 220) * 100}%`, top: `${(y / 220) * 100}%` }}
            >
              {state === "ok" ? <Check size={8} strokeWidth={3} /> : state === "fail" ? <X size={8} strokeWidth={3} /> : <Loader2 size={8} className="animate-spin" />}
            </span>
          </HoverTip>
        ))}
      </div>
      {live ? (
        <p className="pointer-events-none absolute -bottom-3 inset-x-0 flex items-center justify-center gap-0.5 text-[7.5px] font-extrabold text-vio/90">
          <Radar size={8} className="shrink-0 opacity-75" aria-hidden />
          اسکن
        </p>
      ) : null}
    </div>
  );
}

/* ---------- تیکر فروشگاه‌ها و برترین‌ها ---------- */
function Ticker({ p, stageView }: { p: JobProgress; stageView: Record<DiscoveryStage, StageProgress> }) {
  const showTop = stageView.score.state === "done" && p.top.length > 0;
  const items = showTop ? [] : [...p.recent].reverse().slice(0, 4);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" aria-live="polite">
      <h4 className="mb-1 flex shrink-0 items-center gap-1 text-[9.5px] font-black text-navy-deep">
        {showTop ? <><Sparkles size={10} className="text-vio" /> برترین‌ها</> : <><Radar size={10} className="text-vio" /> یافت‌شده</>}
      </h4>
      <ul className="scroll-thin max-h-[min(7.25rem,22vh)] space-y-1 overflow-y-auto overscroll-contain pe-0.5">
        <AnimatePresence initial={false} mode="popLayout">
          {showTop
            ? p.top.map((t, i) => (
              <motion.li layout key={`top-${t.domain}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08, duration: 0.25, ease: EASE }}
                className="flex items-center gap-2 rounded-xl border border-navy/8 bg-surface/40 px-2 py-1">
                <ScoreRing score={t.score} size={28} stroke={3} />
                <span className="min-w-0"><span className="block truncate text-[10.5px] font-extrabold text-navy-deep" dir="auto">{t.name}</span><span className="block truncate text-[9px] font-bold text-mist" dir="ltr">{t.domain}</span></span>
              </motion.li>
            ))
            : items.map((s) => (
              <motion.li layout key={s.domain} initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.25, ease: EASE }}
                className="flex items-center gap-2 rounded-xl border border-navy/8 bg-surface/40 px-2 py-1">
                <span className="grid size-6 shrink-0 place-items-center rounded-full text-[9px] font-black text-white" style={{ background: colorFor(s.domain) }} aria-hidden>{(s.name || s.domain).trim().charAt(0).toUpperCase()}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[10.5px] font-extrabold text-navy-deep" dir="auto">{s.name || s.domain}</span><span className="block truncate text-[9px] font-bold text-mist" dir="ltr">{s.domain}</span></span>
              </motion.li>
            ))}
        </AnimatePresence>
        {!showTop && items.length === 0 && <li className="rounded-xl border border-dashed border-navy/12 px-2 py-2 text-center text-[9.5px] font-bold text-mist">منتظر نتیجه…</li>}
      </ul>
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
  const pct = st.total ? Math.round(((st.done ?? 0) / st.total) * 100) : null;
  const badge = { pending: "در انتظار", active: "در حال انجام", done: "انجام شد", skipped: "رد شد", failed: "خطا" }[st.state];
  const hint = discoveryStageUserHint(stage, runContext);
  const lead =
    st.detail?.trim() ||
    (st.state === "active" ? "در حال انجام…" : st.state === "done" ? "انجام شد" : hint);
  const showLongHint = expanded && hint && hint !== lead;

  return (
    <motion.div
      key={stage}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: EASE }}
      className="rounded-xl border border-navy/8 bg-surface/40 px-3 py-2 sm:px-3.5 sm:py-2.5"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {st.state === "active" ? <Loader2 size={12} className="shrink-0 animate-spin text-vio" aria-hidden /> : null}
        <h5 className="text-[11.5px] font-black text-navy-deep">{discoveryProgressStageLabel(stage, runContext?.analysisMode === "smart")}</h5>
        <span
          className={`rounded-full px-1.5 py-px text-[9px] font-extrabold ${st.state === "done" ? "bg-growth/15 text-growth-deep" : st.state === "failed" ? "bg-rose-soft/15 text-rose-deep" : st.state === "active" ? "bg-vio/10 text-vio" : "bg-navy/6 text-mist"}`}
        >
          {badge}
        </span>
        {st.total != null && st.total > 0 ? (
          <span className="ms-auto text-[10px] font-extrabold tabular-nums text-vio">
            {faNum(st.done ?? 0)} از {faNum(st.total)}
          </span>
        ) : took != null ? (
          <span className="ms-auto text-[10px] font-bold text-mist">{fmtDur(took)}</span>
        ) : null}
      </div>
      <p className="mt-1 text-[11px] font-bold leading-5 text-navy/90">{lead}</p>
      {showLongHint ? <p className="mt-0.5 text-[10px] font-bold leading-5 text-mist">{hint}</p> : null}
      {st.state === "active" && (
        <div className="mt-1.5 flex items-center gap-2">
          <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-navy/8" role="progressbar" aria-valuenow={pct ?? undefined} aria-valuemin={0} aria-valuemax={100}>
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
      {expanded && st.notes.length > 0 && (
        <ul className="mt-2 space-y-0.5 border-t border-navy/6 pt-1.5 text-[10px] font-bold text-mist">
          {st.notes.map((n, i) => (
            <li key={i}>• {n}</li>
          ))}
        </ul>
      )}
    </motion.div>
  );
}

/**
 * صحنهٔ کشف زنده: قطار مرحله‌ها، رادار با منبع‌های دورش، تیکر فروشگاه‌ها و جزئیات هر مرحله.
 * همهٔ عددها از progress واقعی runner می‌آیند. بعد از پایان به یک خلاصهٔ جمع‌وجور تبدیل می‌شود که با «مشاهدهٔ مراحل» باز می‌شود.
 */
export function DiscoveryStage({ job, onCancel, cancelling, metricsInParent = false, liveQueuedTotal = null }: { job: StageJob; onCancel?: () => void; cancelling?: boolean; /** شاخص‌های KPI در پنل والد؛ از تکرار زمان/هزینه در خلاصه جلوگیری می‌شود */ metricsInParent?: boolean; /** صف تأیید زنده از GET discovery (هم‌منبع KPI) */ liveQueuedTotal?: number | null }) {
  const reduce = !!useReducedMotion();
  const p = job.progress ? normalizeProgress(job.progress) : null;
  const live = job.status === "queued" || job.status === "running";
  const elapsed = useElapsed(job.startedAt, job.finishedAt, live);
  const [pinned, setPinned] = useState<DiscoveryStage | null>(null);
  // پایان زنده‌دیده‌شده: کمی جشن، بعد جمع می‌شود؛ صفحه‌ای که با کشفِ تمام‌شده باز می‌شود از اول جمع‌شده است
  const wasLive = useRef(live);
  const [open, setOpen] = useState(live);
  useEffect(() => {
    if (live) { wasLive.current = true; setOpen(true); return; }
    if (!wasLive.current) return;
    const t = setTimeout(() => setOpen(false), job.status === "done" ? 2600 : 4000);
    return () => clearTimeout(t);
  }, [live, job.status]);

  const runs = useMemo(() => new Map((job.runs ?? []).map((r) => [r.source, r])), [job.runs]);
  const keys = useMemo(() => [...new Set([...(job.planned ?? []), ...runs.keys()])], [job.planned, runs]);
  if (!p) return null;

  const smartRun = p.runContext?.analysisMode === "smart";
  const stageOrder = discoveryProgressStageOrder(smartRun);
  const visible = stageOrder.filter((s) => {
    if (smartRun && s === "insights") return false;
    return p.stages[s].state !== "skipped";
  });
  const stageView = discoveryStagesSequentialGate(p.stages, visible);
  const active = visible.find((s) => stageView[s].state === "active");
  const lastTouched = [...visible].reverse().find((s) => stageView[s].state !== "pending");
  const shown = pinned ?? active ?? lastTouched ?? "search";
  const doneCount = visible.filter((s) => stageView[s].state === "done").length;
  const stopped = job.status === "failed" || job.status === "cancelled";

  // پیشرفت کلی: مرحله‌های تمام‌شده + بخشی از مرحلهٔ فعال
  const activeFrac = active && stageView[active].total ? (stageView[active].done ?? 0) / stageView[active].total! : 0;
  const overall = job.status === "done" ? 1 : Math.min(1, (doneCount + (active ? Math.max(0.15, activeFrac) : 0)) / Math.max(1, visible.length));
  const justFinished = wasLive.current && !live && job.status === "done";
  const supply = discoverySupplyMetrics(p);
  const radar = discoveryRadarMetrics(p, job, liveQueuedTotal);

  /* خلاصهٔ جمع‌شده */
  if (!open && !live) {
    return (
      <motion.div initial={reduce ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}
        className="flex flex-wrap items-center gap-3 rounded-2xl border border-navy/10 bg-surface/40 px-4 py-2.5 text-[11.5px] font-bold text-navy">
        <span className="flex items-center gap-1" aria-hidden>
          {DISCOVERY_STAGES.map((s, i) => <motion.span key={s} initial={reduce ? false : { scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.04, type: "spring", stiffness: 400, damping: 18 }} title={`${DISCOVERY_STAGE_LABELS[s]}: ${nodeHint(p.stages[s]) ?? "در انتظار"}`}
            className={`size-2 rounded-full ${p.stages[s].state === "done" ? "bg-growth" : p.stages[s].state === "failed" ? "bg-rose-soft" : p.stages[s].state === "skipped" ? "bg-navy/20" : "bg-navy/10"}`} />)}
        </span>
        {!metricsInParent && (
          <span>{job.status === "cancelled" ? "کشف لغو شد" : job.status === "failed" ? "کشف ناموفق بود" : job.partialRun ? `کشف ناقص · ${faNum(p.counts.saved ?? p.counts.fresh)} ذخیره‌شده` : DISCOVERY_STAGES.some((k) => p.stages[k].state === "failed") ? `کشف با خطا تمام شد · ${faNum(p.counts.saved ?? p.counts.fresh)} ذخیره‌شده` : `کشف تمام شد · ${faNum(p.counts.saved ?? p.counts.fresh)} از ${faNum(p.outcome?.requested ?? p.counts.requested ?? "؟")} وب ذخیره شد`}</span>
        )}
        {metricsInParent && (
          <span className="text-mist">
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

  const compact = metricsInParent;

  return (
    <motion.section initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }} aria-label="پیشرفت زندهٔ کشف"
      className={`relative overflow-hidden rounded-2xl border border-vio/18 bg-gradient-to-b from-vio/[0.05] to-transparent ${compact ? "space-y-2.5 p-3" : "space-y-4 rounded-3xl p-4 sm:p-5"}`}>
      {!compact ? <SupplyCounterRow p={p} /> : null}
      <header className="flex flex-wrap items-center gap-3">
        <h3 className="flex items-center gap-2 text-[13px] font-black text-navy-deep">
          {live ? <Loader2 size={14} className="animate-spin text-vio" /> : stopped ? <X size={14} className="text-rose-deep" /> : (
            <span className="relative grid size-5 place-items-center rounded-full bg-growth/15">
              <motion.span initial={reduce ? false : { scale: 0, rotate: -45 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 420, damping: 16 }}><Check size={12} strokeWidth={3} className="text-growth-deep" /></motion.span>
              {justFinished && !reduce && <Burst />}
            </span>
          )}
          {job.status === "queued" ? "در صف کشف…" : live ? "کشف در حال انجام است" : job.status === "cancelled" ? "کشف لغو شد" : job.status === "failed" ? "کشف ناموفق بود" : job.partialRun ? "کشف ناقص (مهلت زمانی)" : "کشف تمام شد"}
        </h3>
        {p.runContext?.analysisModeLabel ? (
          <span className="rounded-full bg-vio/12 px-2.5 py-0.5 text-[10px] font-extrabold text-vio">حالت {p.runContext.analysisModeLabel}{p.runContext.insightsTarget != null ? ` · ${faNum(p.runContext.insightsTarget)} فینالیست AI` : ""}</span>
        ) : null}
        {!metricsInParent && <span className="rounded-full bg-navy/6 px-2.5 py-0.5 text-[10.5px] font-extrabold tabular-nums text-navy" dir="ltr">{clock(elapsed)}</span>}
        {!metricsInParent && (p.costUsd > 0 || p.costDetail) && <span className="text-[10.5px] font-bold text-mist">هزینه تا اینجا <b dir="ltr" className="text-navy">{usd(p.costUsd, p.costDetail)}</b></span>}
        <span className="ms-auto flex items-center gap-2">
          {live && onCancel && <button type="button" onClick={onCancel} disabled={cancelling} className="text-[11.5px] font-black text-rose-deep disabled:opacity-50">لغو کشف</button>}
          {!live && <button type="button" onClick={() => setOpen(false)} className="text-[11px] font-black text-mist hover:text-navy">جمع کردن</button>}
        </span>
      </header>
      {p.runContext?.pledgeFa?.length ? (
        <details dir="rtl" className="group rounded-2xl border border-vio/15 bg-vio/[0.04] px-3 py-2 text-right text-[10.5px] font-bold text-navy">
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

      {/* نوار پیشرفت کلی */}
      <div className="h-1 overflow-hidden rounded-full bg-navy/8" role="progressbar" aria-label="پیشرفت کلی کشف" aria-valuenow={Math.round(overall * 100)} aria-valuemin={0} aria-valuemax={100}>
        <motion.div className={`relative h-full rounded-full ${stopped ? "bg-rose-soft" : "bg-gradient-to-l from-growth to-vio"}`} initial={false} animate={{ width: `${Math.max(3, overall * 100)}%` }} transition={{ duration: 0.7, ease: EASE }}>
          {live && !reduce && <span className="absolute inset-y-0 end-0 w-8 rounded-full bg-white/40 blur-[2px]" style={{ animation: "pulse-ring 1.6s ease-out infinite" }} />}
        </motion.div>
      </div>

      {/* وضعیت مرحلهٔ جاری — بالای قطار تا بدون اسکرول دیده شود */}
      <AnimatePresence mode="wait" initial={false}>
        <Detail
          key={shown}
          stage={shown}
          st={stageView[shown]}
          progress={p}
          elapsedMs={elapsed}
          runContext={p.runContext}
          expanded={pinned === shown}
        />
      </AnimatePresence>

      {/* قطار مرحله‌ها */}
      <div className="relative">
        <ol className="grid grid-cols-4 gap-y-4 sm:[grid-template-columns:repeat(var(--n),minmax(0,1fr))]" style={{ "--n": visible.length } as React.CSSProperties}>
          {visible.map((s, i) => {
            const st = stageView[s];
            const done = st.state === "done";
            return (
              <li key={s} className="relative flex justify-center">
                {i < visible.length - 1 && (
                  <span className="absolute start-[calc(50%+30px)] top-[22px] hidden h-0.5 w-[calc(100%-60px)] overflow-hidden rounded-full bg-navy/10 sm:block" aria-hidden>
                    <motion.span className="absolute inset-y-0 start-0 bg-gradient-to-l from-growth to-growth/60" initial={false} animate={{ width: done ? "100%" : st.state === "active" && st.total ? `${Math.round(((st.done ?? 0) / st.total!) * 100)}%` : "0%" }} transition={{ duration: 0.6, ease: EASE }} />
                    {st.state === "active" && !reduce && <span className="absolute inset-y-0 w-1/3 rounded-full bg-vio/60" style={{ animation: "indeterminate 1.4s ease-in-out infinite" }} />}
                  </span>
                )}
                <Node stage={s} index={i} st={st} selected={shown === s} reduce={reduce} runContext={p.runContext} smartRun={smartRun} aiHeavy={s === "score" || s === "insights" || s === "enrich"} onSelect={() => setPinned(pinned === s ? null : s)} />
              </li>
            );
          })}
        </ol>
      </div>

      {/* نتایج زنده */}
      <div className="space-y-1">
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-start sm:gap-3">
          <Radar3 keys={keys} runs={runs} deliverable={radar.deliverable} scanPool={supply.uniqueFound} live={live} reduce={reduce} targetFrac={radar.targetFrac} targetRequested={radar.requested} />
          <Ticker p={p} stageView={stageView} />
        </div>
        {!live && (
          <p className="text-center text-[10.5px] font-bold text-mist">
            {faNum(doneCount)} از {faNum(visible.length)} مرحله انجام شد
          </p>
        )}
      </div>
    </motion.section>
  );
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
