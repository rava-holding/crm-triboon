import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, Globe, GitMerge, History, Inbox, FlaskConical, Link2, Loader2, Minus, Radar, Sparkles, X } from "lucide-react";
import { DISCOVERY_STAGES, DISCOVERY_STAGE_LABELS, faNum, fmtUsdExact, formatJobSearchCredits, normalizeProgress, type DiscoveryStage, type JobProgress, type StageProgress } from "@triboon/shared";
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

const ICONS: Record<DiscoveryStage, typeof Radar> = { history: History, search: Radar, merge: GitMerge, sites: Globe, score: Sparkles, seo: Link2, save: Inbox, enrich: FlaskConical };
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

/* ---------- گرهٔ یک مرحله ---------- */
/** زیرنویس گره: مدت مرحله وقتی تمام شده، یا وضعیتش. */
function nodeHint(st: StageProgress): string | null {
  if (st.state === "done") return st.startedAt && st.endedAt ? fmtDur(st.endedAt - st.startedAt) : "انجام شد";
  if (st.state === "active") return st.total ? `${faNum(st.done ?? 0)} از ${faNum(st.total)}` : "در حال انجام";
  if (st.state === "failed") return "خطا";
  if (st.state === "skipped") return "رد شد";
  return null;
}

/** توضیح ساده و غیرفنی هر مرحله، برای تولتیپ هنگام هاور */
const STAGE_HELP: Record<DiscoveryStage, string> = {
  history: "اول بین تأمین‌کننده‌هایی که از قبل در سیستم دارید می‌گردیم و آن‌هایی را که به این نیاز نزدیک‌اند جدا می‌کنیم؛ سایت و امتیازشان در مرحله‌های بعد بررسی می‌شود.",
  search: "در سایت‌ها و فروشگاه‌های اینترنتی دنبال فروشندگان این محصول می‌گردیم.",
  merge: "نتیجه‌های تکراری یکی می‌شوند و کسانی که قبلاً داخل سیستم بوده‌اند یا رد شده‌اند کنار می‌روند.",
  sites: "صفحهٔ سایت هر فروشنده را می‌خوانیم تا معلوم شود واقعاً این محصول را دارد یا نه.",
  score: "به هر فروشنده نمره می‌دهیم که چقدر به نیاز شما می‌خورد؛ هرچه نمره بالاتر، مناسب‌تر.",
  seo: "برای بهترین‌ها در اینترنت می‌گردیم ببینیم در رسانه‌های دیگر رپورتاژ یا لینک دارند؛ نشانهٔ بودجهٔ تبلیغاتی و مشتری مناسب تهاتر رسانه‌ای.",
  save: "فروشنده‌های مناسب در صف تأیید می‌روند تا شما انتخاب کنید کدام وارد پایپ‌لاین شوند.",
  enrich: "دربارهٔ شرکت، تماس و شبکه‌های اجتماعی هر کاندید اطلاعات جمع می‌کنیم تا امتیازدهی با همهٔ داده‌ها انجام شود.",
};

function Node({ stage, st, selected, onSelect, reduce, index }: { stage: DiscoveryStage; st: StageProgress; selected: boolean; onSelect: () => void; reduce: boolean; index: number }) {
  const Icon = ICONS[stage];
  const hint = nodeHint(st);
  const tone = st.state === "done" ? "border-growth bg-growth/15 text-growth-deep" : st.state === "failed" ? "border-rose-soft bg-rose-soft/15 text-rose-deep" : st.state === "active" ? "border-vio bg-vio/10 text-vio" : st.state === "skipped" ? "border-dashed border-navy/20 text-mist/70" : "border-navy/15 text-mist/60";
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} aria-label={`${DISCOVERY_STAGE_LABELS[stage]}: ${st.detail ?? st.state}`} className="group relative z-10 flex w-full min-w-0 flex-col items-center gap-1 outline-none">
      <HoverTip text={STAGE_HELP[stage]} side="top" arrow>
      <motion.span
        animate={st.state === "failed" && !reduce ? { x: [0, -4, 4, -3, 3, 0], opacity: 1, scale: 1 } : { x: 0, opacity: 1, scale: 1 }} transition={{ duration: 0.45, delay: st.state === "failed" ? 0 : index * 0.05 }}
        initial={reduce ? false : { opacity: 0, scale: 0.6 }} whileHover={reduce ? undefined : { scale: 1.08 }} whileTap={reduce ? undefined : { scale: 0.95 }}
        className={`relative grid size-11 place-items-center rounded-full border-2 bg-panel transition-[color,border-color,box-shadow] duration-300 ${tone} ${st.state === "done" ? "shadow-[0_0_18px_-4px_var(--color-growth)]" : st.state === "active" ? "shadow-[0_0_22px_-3px_var(--color-vio)]" : ""} ${selected ? "ring-2 ring-vio/30 ring-offset-2 ring-offset-transparent" : ""}`}>
        {st.state === "active" && !reduce && <span className="absolute inset-0 rounded-full border-2 border-vio" style={{ animation: "pulse-ring 1.8s ease-out infinite" }} />}
        <AnimatePresence mode="popLayout" initial={false}>
          {st.state === "done" ? (
            <motion.span key="done" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 420, damping: 18 }}><Check size={18} strokeWidth={3} /></motion.span>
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
      <span className={`max-w-full truncate text-[10.5px] font-extrabold transition-colors ${st.state === "active" ? "text-navy-deep" : st.state === "pending" || st.state === "skipped" ? "text-mist" : "text-navy"}`}>{DISCOVERY_STAGE_LABELS[stage]}</span>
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

/* ---------- رادار مرکزی با قمرهای منبع ---------- */
function Radar3({ keys, runs, found, live, reduce, label = "یافت‌شده" }: { keys: string[]; runs: Map<string, { found: number; error: string | null }>; found: number; live: boolean; reduce: boolean; label?: string }) {
  const R = 66;
  return (
    <div className="relative mx-auto size-[168px] shrink-0" aria-hidden={false}>
      {[0, 1, 2].map((i) => <span key={i} className="absolute rounded-full border border-vio/15" style={{ inset: 22 + i * 18 }} />)}
      {live && !reduce && (
        <span className="radar-sweep absolute rounded-full" style={{ inset: 22, background: "conic-gradient(from 0deg, transparent 0deg, transparent 250deg, color-mix(in oklab, var(--color-vio) 38%, transparent) 360deg)" }} />
      )}
      {live && !reduce && [0, 1].map((i) => <span key={i} className="absolute rounded-full border border-vio/40" style={{ inset: 56, animation: `pulse-ring 2.6s ease-out ${i * 1.3}s infinite` }} />)}
      <div className="absolute inset-0 grid place-items-center">
        <div className={`grid size-[78px] place-items-center rounded-full border border-vio/25 bg-panel text-center shadow-lg transition-shadow duration-500 ${live ? "shadow-[0_0_34px_-6px_var(--color-vio)]" : "shadow-[0_0_28px_-8px_var(--color-growth)]"}`}>
          <motion.div key={found} initial={reduce ? false : { scale: 1.18 }} animate={{ scale: 1 }} transition={{ duration: 0.35, ease: EASE }} className="leading-tight">
            <div className="text-[22px] font-black text-navy-deep"><CountUp value={found} /></div>
            <div className="text-[9.5px] font-extrabold text-mist">{label}</div>
          </motion.div>
        </div>
      </div>
      {/* قمرها: منبع‌ها دور رادار می‌چرخند و هر کدام نتیجهٔ خودش را نشان می‌دهد */}
      <div className={`absolute inset-0 ${live && !reduce ? "animate-orbit" : ""}`}>
        {keys.map((k, i) => {
          const a = (360 / keys.length) * i;
          const r = runs.get(k);
          const state = r ? (r.error ? "fail" : "ok") : live ? "run" : "skip";
          const tone = state === "ok" ? "border-growth bg-growth/15 text-growth-deep" : state === "fail" ? "border-rose-soft bg-rose-soft/15 text-rose-deep" : state === "run" ? "border-vio bg-vio/10 text-vio" : "border-navy/20 text-mist";
          return (
            <div key={k} className="absolute start-1/2 top-1/2 size-0" style={{ transform: `rotate(${a}deg) translateY(-${R}px)` }}>
              <div style={{ transform: `rotate(${-a}deg)` }}>
                <div className={live && !reduce ? "animate-orbit-rev" : ""}>
                  <motion.span initial={reduce ? false : { scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 300, damping: 20, delay: i * 0.08 }} title={`${sourceLabel(k)}${r?.error ? `: ${r.error}` : r ? ` · ${faNum(r.found)}` : ""}`}
                    className={`-ms-3.5 -mt-3.5 grid size-7 place-items-center rounded-full border-2 bg-panel text-[10px] font-black ${tone}`}>
                    {state === "ok" ? faNum(r!.found) : state === "fail" ? <X size={12} strokeWidth={3} /> : state === "run" ? <Loader2 size={12} className="animate-spin" /> : <Minus size={12} />}
                  </motion.span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- تیکر فروشگاه‌ها و برترین‌ها ---------- */
function Ticker({ p }: { p: JobProgress }) {
  const showTop = p.stages.score.state === "done" && p.top.length > 0;
  const items = showTop ? [] : [...p.recent].reverse().slice(0, 5);
  return (
    <div className="min-w-0 flex-1" aria-live="off">
      <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-black text-navy-deep">{showTop ? <><Sparkles size={12} className="text-vio" /> برترین‌ها تا اینجا</> : <><Radar size={12} className="text-vio" /> تأمین‌کننده‌های یافت‌شده</>}</h4>
      <ul className="space-y-1.5">
        <AnimatePresence initial={false} mode="popLayout">
          {showTop
            ? p.top.map((t, i) => (
              <motion.li layout key={`top-${t.domain}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.12, duration: 0.3, ease: EASE }}
                className="flex items-center gap-3 rounded-2xl border border-navy/10 bg-surface/50 px-3 py-1.5">
                <ScoreRing score={t.score} size={36} stroke={4} />
                <span className="min-w-0"><span className="block truncate text-[12px] font-extrabold text-navy-deep" dir="auto">{t.name}</span><span className="block truncate text-[10.5px] font-bold text-mist" dir="ltr">{t.domain}</span></span>
              </motion.li>
            ))
            : items.map((s) => (
              <motion.li layout key={s.domain} initial={{ opacity: 0, y: -14, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} transition={{ duration: 0.3, ease: EASE }}
                className="flex items-center gap-2.5 rounded-2xl border border-navy/10 bg-surface/50 px-3 py-1.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-black text-white" style={{ background: colorFor(s.domain) }} aria-hidden>{(s.name || s.domain).trim().charAt(0).toUpperCase()}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-extrabold text-navy-deep" dir="auto">{s.name || s.domain}</span><span className="block truncate text-[10.5px] font-bold text-mist" dir="ltr">{s.domain}</span></span>
                <span className="shrink-0 rounded-full bg-navy/6 px-2 py-0.5 text-[9.5px] font-extrabold text-mist">{sourceLabel(s.source)}</span>
              </motion.li>
            ))}
        </AnimatePresence>
        {!showTop && items.length === 0 && <li className="rounded-2xl border border-dashed border-navy/15 px-3 py-3 text-center text-[11px] font-bold text-mist">منتظر اولین نتیجه…</li>}
      </ul>
    </div>
  );
}

/* ---------- پنل جزئیات یک مرحله ---------- */
function Detail({ stage, st, children }: { stage: DiscoveryStage; st: StageProgress; children?: ReactNode }) {
  const took = st.startedAt && st.endedAt ? st.endedAt - st.startedAt : null;
  const pct = st.total ? Math.round(((st.done ?? 0) / st.total) * 100) : null;
  const badge = { pending: "در انتظار", active: "در حال انجام", done: "انجام شد", skipped: "رد شد", failed: "خطا" }[st.state];
  return (
    <motion.div key={stage} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: EASE }} className="space-y-2 rounded-2xl bg-surface/50 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h5 className="text-[12px] font-black text-navy-deep">{DISCOVERY_STAGE_LABELS[stage]}</h5>
        <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold ${st.state === "done" ? "bg-growth/15 text-growth-deep" : st.state === "failed" ? "bg-rose-soft/15 text-rose-deep" : st.state === "active" ? "bg-vio/10 text-vio" : "bg-navy/6 text-mist"}`}>{badge}</span>
        {took != null && <span className="ms-auto text-[10.5px] font-bold text-mist">{fmtDur(took, true)}</span>}
      </div>
      {st.detail && <p className="text-[11.5px] font-bold leading-5 text-navy">{st.detail}</p>}
      {st.state === "active" && (
        <div className="h-1.5 overflow-hidden rounded-full bg-navy/8" role="progressbar" aria-valuenow={pct ?? undefined} aria-valuemin={0} aria-valuemax={100}>
          {pct != null
            ? <motion.div className="h-full rounded-full bg-vio" initial={false} animate={{ width: `${pct}%` }} transition={{ duration: 0.4, ease: EASE }} />
            : <div className="relative h-full w-full"><span className="absolute inset-y-0 w-1/3 rounded-full bg-vio/70" style={{ animation: "indeterminate 1.4s ease-in-out infinite" }} /></div>}
        </div>
      )}
      {st.total ? <p className="text-[10.5px] font-bold text-mist">{faNum(st.done ?? 0)} از {faNum(st.total)}</p> : null}
      {children}
      {st.notes.length > 0 && <ul className="space-y-0.5 border-t border-navy/8 pt-2 text-[10.5px] font-bold text-mist">{st.notes.map((n, i) => <li key={i}>• {n}</li>)}</ul>}
    </motion.div>
  );
}

/**
 * صحنهٔ کشف زنده: قطار مرحله‌ها، رادار با منبع‌های دورش، تیکر فروشگاه‌ها و جزئیات هر مرحله.
 * همهٔ عددها از progress واقعی runner می‌آیند. بعد از پایان به یک خلاصهٔ جمع‌وجور تبدیل می‌شود که با «مشاهدهٔ مراحل» باز می‌شود.
 */
export function DiscoveryStage({ job, onCancel, cancelling, metricsInParent = false }: { job: StageJob; onCancel?: () => void; cancelling?: boolean; /** شاخص‌های KPI در پنل والد؛ از تکرار زمان/هزینه در خلاصه جلوگیری می‌شود */ metricsInParent?: boolean }) {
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

  const active = DISCOVERY_STAGES.find((s) => p.stages[s].state === "active");
  const lastTouched = [...DISCOVERY_STAGES].reverse().find((s) => p.stages[s].state !== "pending");
  const shown = pinned ?? active ?? lastTouched ?? "search";
  // مرحله‌ای که رد شد (مثلاً خواندن سایت‌ها وقتی خاموش است) در قطار نمی‌آید؛ گره‌ای که کاری نکرده فقط شلوغی است
  const visible = DISCOVERY_STAGES.filter((s) => p.stages[s].state !== "skipped");
  const doneCount = visible.filter((s) => p.stages[s].state === "done").length;
  const stopped = job.status === "failed" || job.status === "cancelled";

  // پیشرفت کلی: مرحله‌های تمام‌شده + بخشی از مرحلهٔ فعال
  const activeFrac = active && p.stages[active].total ? (p.stages[active].done ?? 0) / p.stages[active].total! : 0;
  const overall = job.status === "done" ? 1 : Math.min(1, (doneCount + (active ? Math.max(0.15, activeFrac) : 0)) / Math.max(1, visible.length));
  const justFinished = wasLive.current && !live && job.status === "done";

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

  return (
    <motion.section initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }} aria-label="پیشرفت زندهٔ کشف"
      className="relative space-y-4 overflow-hidden rounded-3xl border border-vio/20 bg-gradient-to-b from-vio/[0.06] to-transparent p-4 sm:p-5">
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
        {!metricsInParent && <span className="rounded-full bg-navy/6 px-2.5 py-0.5 text-[10.5px] font-extrabold tabular-nums text-navy" dir="ltr">{clock(elapsed)}</span>}
        {!metricsInParent && (p.costUsd > 0 || p.costDetail) && <span className="text-[10.5px] font-bold text-mist">هزینه تا اینجا <b dir="ltr" className="text-navy">{usd(p.costUsd, p.costDetail)}</b></span>}
        <span className="ms-auto flex items-center gap-2">
          {live && onCancel && <button type="button" onClick={onCancel} disabled={cancelling} className="text-[11.5px] font-black text-rose-deep disabled:opacity-50">لغو کشف</button>}
          {!live && <button type="button" onClick={() => setOpen(false)} className="text-[11px] font-black text-mist hover:text-navy">جمع کردن</button>}
        </span>
      </header>

      {/* نوار پیشرفت کلی */}
      <div className="h-1 overflow-hidden rounded-full bg-navy/8" role="progressbar" aria-label="پیشرفت کلی کشف" aria-valuenow={Math.round(overall * 100)} aria-valuemin={0} aria-valuemax={100}>
        <motion.div className={`relative h-full rounded-full ${stopped ? "bg-rose-soft" : "bg-gradient-to-l from-growth to-vio"}`} initial={false} animate={{ width: `${Math.max(3, overall * 100)}%` }} transition={{ duration: 0.7, ease: EASE }}>
          {live && !reduce && <span className="absolute inset-y-0 end-0 w-8 rounded-full bg-white/40 blur-[2px]" style={{ animation: "pulse-ring 1.6s ease-out infinite" }} />}
        </motion.div>
      </div>

      {/* قطار مرحله‌ها */}
      <div className="relative">
        <ol className="grid grid-cols-4 gap-y-4 sm:[grid-template-columns:repeat(var(--n),minmax(0,1fr))]" style={{ "--n": visible.length } as React.CSSProperties}>
          {visible.map((s, i) => {
            const done = p.stages[s].state === "done";
            return (
              <li key={s} className="relative flex justify-center">
                {i < visible.length - 1 && (
                  <span className="absolute start-[calc(50%+30px)] top-[22px] hidden h-0.5 w-[calc(100%-60px)] overflow-hidden rounded-full bg-navy/10 sm:block" aria-hidden>
                    <motion.span className="absolute inset-y-0 start-0 bg-gradient-to-l from-growth to-growth/60" initial={false} animate={{ width: done ? "100%" : p.stages[s].state === "active" && p.stages[s].total ? `${Math.round(((p.stages[s].done ?? 0) / p.stages[s].total!) * 100)}%` : "0%" }} transition={{ duration: 0.6, ease: EASE }} />
                    {p.stages[s].state === "active" && !reduce && <span className="absolute inset-y-0 w-1/3 rounded-full bg-vio/60" style={{ animation: "indeterminate 1.4s ease-in-out infinite" }} />}
                  </span>
                )}
                <Node stage={s} index={i} st={p.stages[s]} selected={shown === s} reduce={reduce} onSelect={() => setPinned(pinned === s ? null : s)} />
              </li>
            );
          })}
        </ol>
      </div>

      {/* رادار + تیکر */}
      <div className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-center">
        <Radar3 keys={keys} runs={runs} found={p.counts.saved ?? p.counts.fresh ?? p.counts.found} live={live} reduce={reduce} label={p.counts.saved != null ? "ذخیره‌شده" : "یافت‌شده"} />
        <Ticker p={p} />
      </div>

      {/* خط وضعیت جاری (برای صفحه‌خوان هم اعلام می‌شود) */}
      <p className="flex items-center gap-2 text-[11.5px] font-bold text-navy" aria-live="polite">
        {live ? <Loader2 size={12} className="animate-spin text-vio" /> : null}
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={`${shown}-${p.stages[shown].detail ?? ""}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            {live && active ? `${DISCOVERY_STAGE_LABELS[active]}: ${p.stages[active].detail ?? "در حال انجام"}` : `${faNum(doneCount)} از ${faNum(visible.length)} مرحله انجام شد`}
          </motion.span>
        </AnimatePresence>
      </p>

      <AnimatePresence mode="wait" initial={false}>
        <Detail key={shown} stage={shown} st={p.stages[shown]} />
      </AnimatePresence>
    </motion.section>
  );
}

/* ---------- فقط توسعه: خط زمانی ساختگی برای دیدن و تنظیم انیمیشن (?demo=1) ---------- */
export function useDemoJob(enabled: boolean): StageJob | null {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setT((x) => (x >= 46 ? 0 : x + 1)), 700);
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
    const found = Math.min(shops.length * 3, Math.max(0, (t - 1) * 2));
    const recent = shops.slice(0, Math.min(shops.length, Math.floor(found / 2))).map(([name, domain], i) => ({ name, domain, source: i % 2 ? "ai:openai/gpt-5.6-luna" : "google" }));
    const progress: JobProgress = {
      stages: { history: st("history", 0, 1, "بررسی تأمین‌کننده‌های قبلی"), search: st("search", 1, 14, "۳ منبع در حال جست‌وجو", 3), merge: st("merge", 14, 19, "یکتاسازی بر اساس دامنه"), sites: st("sites", 19, 19, "", undefined, true), score: st("score", 19, 34, "پرسش هوشمند از مدل", 4), seo: st("seo", 34, 37, "جست‌وجوی رپورتاژ و بک‌لینک", 3), save: st("save", 37, 40, "ذخیره در صف تأیید"), enrich: st("enrich", 40, 44, "تحقیق دربارهٔ شرکت‌های برتر") },
      counts: { found, fresh: t >= 19 ? found : 0, ranked: t >= 36 ? shops.length : 0 }, recent,
      top: t >= 36 ? shops.slice(0, 3).map(([name, domain], i) => ({ name, domain, score: 82 - i * 9 })) : [], costUsd: t > 3 ? 0.012 * t : 0, startedAt: now - t * 700, updatedAt: now,
    };
    const done = t >= 44;
    return {
      status: done ? "done" : "running", startedAt: new Date(now - t * 700).toISOString(), finishedAt: done ? new Date(now).toISOString() : null, progress,
      planned: ["google", "ai:openai/gpt-5.6-luna", "torob"],
      runs: [t >= 6 ? { source: "google", found: 5, error: null } : null, t >= 10 ? { source: "ai:openai/gpt-5.6-luna", found: 9, error: null } : null, t >= 12 ? { source: "torob", found: 0, error: "ترب پاسخ ۴۰۳ داد" } : null].filter((x): x is NonNullable<typeof x> => !!x),
    };
  }, [enabled, t]);
}
