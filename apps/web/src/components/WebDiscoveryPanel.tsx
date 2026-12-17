import { useEffect, useState, type ReactNode } from "react";
import { Calendar, ChevronDown, CircleDollarSign, Clock, Loader2, Pencil, Radar, Search, Users } from "lucide-react";
import { discoveryPrimaryStopText, discoveryQuotaFromJob, faNum, fmtTime, formatJobSearchCredits, normalizeProgress, type JobCostDetail } from "@triboon/shared";
import { Chip } from "./ui";
import type { StageJob } from "./DiscoveryStage";

type PanelJob = Omit<StageJob, "progress"> & {
  progress?: StageJob["progress"];
  log?: string[];
  costUsd?: number | null;
  cost?: JobCostDetail | null;
  estimate?: { usdTypical?: number } | null;
  runs?: { source: string; found: number; error: string | null }[];
  planned?: string[];
};

export type DiscoveryRunStatus = PanelJob["status"] | "idle";

export function useJobElapsed(startedAt: string | undefined, finishedAt: string | null | undefined, live: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);
  if (!startedAt) return null;
  const start = new Date(startedAt).getTime();
  const end = finishedAt ? new Date(finishedAt).getTime() : live ? now : null;
  if (end == null) return null;
  return end - start;
}

/** هزینهٔ دلاری در پنل کشف: ارقام لاتین و نقطهٔ اعشار. */
export function fmtUsdPanel(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "—";
  const digits = n >= 1 ? 2 : n >= 0.01 ? 4 : n >= 0.001 ? 5 : 6;
  return `$${n.toFixed(digits)}`;
}

const clockPanel = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

const TEHRAN = "Asia/Tehran";

export function parseJobInstant(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** تاریخ شمسی + ساعت تهران؛ مثلاً «۱۰ آذر ۱۴۰۵، ساعت ۱۱:۰۰». */
export function fmtPanelJalaliDateTime(d: Date): string {
  const parts = new Intl.DateTimeFormat("fa-IR", { day: "numeric", month: "long", year: "numeric", timeZone: TEHRAN }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")}، ساعت ${fmtTime(d)}`;
}

/** هدر پنل: زمان شروع آخرین job؛ در اجرا «شروع کشف»، وگرنه «آخرین کشف». */
export function DiscoveryPanelTimeMeta({ job, live }: { job: (PanelJob & { startedByName?: string | null }) | null | undefined; live: boolean }) {
  const start = parseJobInstant(job?.startedAt);
  if (!job || !start) return null;
  const end = !live ? parseJobInstant(job.finishedAt) : null;
  const prefix = live ? "شروع کشف" : "آخرین کشف";
  return (
    <p className="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[10px] font-bold leading-5 text-mist">
      <Calendar size={11} className="shrink-0 text-mist/75" strokeWidth={2.25} aria-hidden />
      <span>
        {prefix}: <span className="font-extrabold text-navy/85">{fmtPanelJalaliDateTime(start)}</span>
      </span>
      {end ? (
        <span>
          · پایان: <span className="font-extrabold text-navy/85">{fmtPanelJalaliDateTime(end)}</span>
        </span>
      ) : null}
      {job.startedByName ? (
        <span>
          · درخواست: <span className="font-extrabold text-navy/85">{job.startedByName}</span>
        </span>
      ) : null}
    </p>
  );
}

function discoveryOutcomeComplete(job: PanelJob, liveQueuedTotal?: number | null): boolean | null {
  if (job.status !== "done" || job.partialRun) return false;
  const prog = job.progress ? normalizeProgress(job.progress) : null;
  const quota = prog ? discoveryQuotaFromJob(job, liveQueuedTotal) : null;
  if (quota) return quota.gap <= 0;
  const saved = prog?.outcome?.saved ?? prog?.counts.saved;
  const req = prog?.outcome?.requested ?? prog?.counts.requested;
  if (saved != null && req != null) return saved >= req;
  return true;
}

/** برچسب و رنگ وضعیت اجرای کشف؛ بدون جایگزینی «تمام شد» با «آماده». */
export function discoveryStatusView(job: PanelJob | null | undefined, live: boolean, waiting: boolean, offpageFollowUp = false): { label: string; tone: "vio" | "growth" | "gold" | "rose" | "mist" | "navy"; spin?: boolean } {
  if (waiting) return { label: "منتظر ایجنت", tone: "vio", spin: true };
  if (!job) return { label: "شروع نشده", tone: "mist" };
  if (job.status === "queued") return { label: "در صف", tone: "vio", spin: true };
  if (job.status === "running" || live) return { label: "در حال اجرا", tone: "vio", spin: true };
  if (job.status === "done" && offpageFollowUp) return { label: "تکمیل بک‌لینک و رپورتاژ", tone: "gold", spin: true };
  if (job.status === "cancelled") return { label: "لغوشده", tone: "mist" };
  if (job.status === "failed") return { label: "ناموفق", tone: "rose" };
  if (job.status === "done" && job.partialRun) return { label: "ناقص", tone: "gold" };
  if (job.status === "done") {
    const full = discoveryOutcomeComplete(job, null);
    return full ? { label: "کشف تکمیل شد", tone: "growth" } : { label: "کشف تمام شد", tone: "navy" };
  }
  if (job.status === "waiting_agent") return { label: "منتظر ایجنت", tone: "vio", spin: true };
  return { label: "—", tone: "mist" };
}

const CHIP_TONE: Record<string, string> = {
  vio: "border-vio/35 bg-vio/10 text-vio",
  growth: "border-growth/35 bg-growth/10 text-growth-deep",
  gold: "border-gold/35 bg-gold/12 text-gold-deep",
  rose: "border-rose-soft/35 bg-rose-soft/10 text-rose-deep",
  mist: "border-navy/12 bg-surface/60 text-mist",
  navy: "border-navy/15 bg-navy/6 text-navy",
};

export function DiscoveryStatusChip({ job, live, waiting, offpageFollowUp }: { job: PanelJob | null | undefined; live: boolean; waiting: boolean; offpageFollowUp?: boolean }) {
  const st = discoveryStatusView(job, live, waiting, offpageFollowUp);
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold ${CHIP_TONE[st.tone]}`}>
      {st.spin ? <Loader2 size={11} className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
      {st.label}
    </span>
  );
}

/** «تمام شد» و «تکمیل شد» در هدر کشف اضافی‌اند؛ وضعیت‌های در جریان و خطا می‌مانند. */
export function DiscoveryRunStatus({ job, live, waiting, offpageFollowUp }: { job: PanelJob | null | undefined; live: boolean; waiting: boolean; offpageFollowUp?: boolean }) {
  const st = discoveryStatusView(job, live, waiting, offpageFollowUp);
  if (st.label === "کشف تکمیل شد" || st.label === "کشف تمام شد") return null;
  return <DiscoveryStatusChip job={job} live={live} waiting={waiting} />;
}

export interface PanelMetrics {
  suppliers: string;
  /** ۰–۱ برای نوار پیشرفت ذخیره نسبت به سقف درخواست */
  suppliersProgress: number | null;
  duration: string;
  durationSub?: string | null;
  aiCost: string;
  credits: string;
  creditsSub: string | null;
}

export function computePanelMetrics(job: PanelJob | null | undefined, elapsedMs: number | null, liveQueuedTotal?: number | null, durationSub?: string | null): PanelMetrics {
  const dash = "—";
  if (!job) {
    return { suppliers: dash, suppliersProgress: null, duration: dash, durationSub: null, aiCost: dash, credits: dash, creditsSub: null };
  }

  const prog = job.progress ? normalizeProgress(job.progress) : null;
  let suppliers = dash;
  let suppliersProgress: number | null = null;
  if (prog) {
    const quota = discoveryQuotaFromJob(job, liveQueuedTotal);
    if (quota) {
      suppliers = `${faNum(quota.queuedTotal)} از ${faNum(quota.requested)}`;
      if (quota.requested > 0) suppliersProgress = Math.min(1, quota.queuedTotal / quota.requested);
    } else {
      const saved = prog.outcome?.saved ?? prog.counts.saved;
      const req = prog.outcome?.requested ?? prog.counts.requested;
      if (saved != null && req != null) {
        suppliers = `${faNum(saved)} از ${faNum(req)}`;
        if (req > 0) suppliersProgress = Math.min(1, saved / req);
      } else if (saved != null) suppliers = faNum(saved);
    }
  } else if (job.runs?.length) {
    const found = job.runs.reduce((n, r) => n + (r.error ? 0 : r.found), 0);
    suppliers = found > 0 ? `${faNum(found)} (بدون سقف درخواستی)` : dash;
  }

  const duration = elapsedMs != null ? clockPanel(elapsedMs) : dash;

  let aiCost = dash;
  const cost = job.cost ?? prog?.costDetail;
  if (cost && cost.aiKnownUsd > 0) aiCost = fmtUsdPanel(cost.aiKnownUsd);
  else if (prog && prog.costUsd > 0) aiCost = fmtUsdPanel(prog.costUsd);
  else if (job.status === "done" && job.costUsd != null && job.costUsd > 0) aiCost = fmtUsdPanel(job.costUsd);

  let credits = dash;
  let creditsSub: string | null = null;
  const detail = job.cost ?? prog?.costDetail;
  if (detail && detail.searchCredits > 0) {
    const disc = detail.searchCreditsDiscovery ?? 0;
    const seo = (detail.searchCreditsSeo ?? 0) + (detail.searchCreditsDiscoveryBacklink ?? 0) + (detail.searchCreditsSeoInsights ?? 0) + (detail.searchCreditsEnrichmentOffpage ?? 0);
    credits = faNum(detail.searchCredits);
    if (disc || seo) creditsSub = [disc ? `کشف ${faNum(disc)}` : null, seo ? `سئو ${faNum(seo)}` : null].filter(Boolean).join(" · ");
    else creditsSub = "بدون تفکیک";
  }

  return { suppliers, suppliersProgress, duration, durationSub: durationSub ?? null, aiCost, credits, creditsSub };
}

const KPI_TINT = {
  growth: "bg-growth/12 text-growth-deep dark:bg-growth/18",
  vio: "bg-vio/10 text-vio dark:bg-vio/16",
  gold: "bg-gold/12 text-gold-deep dark:bg-gold/16",
  mist: "bg-navy/6 text-mist dark:bg-mist/10 dark:text-mist",
} as const;

function KpiCard({
  label,
  value,
  sub,
  dir,
  icon: Icon,
  tint,
  progress,
}: {
  label: string;
  value: string;
  sub?: string | null;
  dir?: "ltr" | "rtl";
  icon: typeof Users;
  tint: keyof typeof KPI_TINT;
  progress?: number | null;
}) {
  const empty = value === "—";
  return (
    <div className="relative flex min-w-0 items-center gap-1.5 px-2 py-1 sm:px-2.5 sm:py-1">
      <span className={`grid size-4 shrink-0 place-items-center rounded ${KPI_TINT[tint]}`} aria-hidden>
        <Icon size={9} strokeWidth={2.25} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[7.5px] font-bold leading-3 text-mist/90">{label}</p>
        <p
          className={`truncate leading-none tracking-tight ${dir === "ltr" ? "tabular-nums" : ""} ${
            empty ? "text-[10px] font-bold text-mist/35" : "text-[11px] font-black text-navy-deep"
          }`}
          dir={dir}
          title={sub ? `${value} — ${sub}` : value}
        >
          {value}
          {sub ? <span className="ms-1 text-[7.5px] font-bold text-mist/70">{sub}</span> : null}
        </p>
        {progress != null && progress > 0 ? (
          <div className="mt-0.5 h-px max-w-[4.5rem] overflow-hidden rounded-full bg-navy/8 dark:bg-mist/12" role="presentation">
            <div
              className={`h-full rounded-full transition-[width] duration-500 ease-out ${tint === "growth" ? "bg-growth" : "bg-vio/70"}`}
              style={{ width: `${Math.round(Math.min(1, progress) * 100)}%` }}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function DiscoveryKpiGrid({ metrics }: { metrics: PanelMetrics }) {
  return (
    <div
      className="grid grid-cols-2 divide-x divide-y divide-navy/6 overflow-hidden rounded-lg border border-navy/6 bg-panel/40 dark:divide-mist/10 dark:border-mist/10 sm:grid-cols-4 sm:divide-y-0"
      role="group"
      aria-label="شاخص‌های کشف"
    >
      <KpiCard label="ذخیره در صف" value={metrics.suppliers} icon={Users} tint="growth" progress={metrics.suppliersProgress} />
      <KpiCard label="مدت اجرا" value={metrics.duration} sub={metrics.durationSub} dir="ltr" icon={Clock} tint="vio" />
      <KpiCard label="هزینه AI" value={metrics.aiCost} dir="ltr" icon={CircleDollarSign} tint="gold" />
      <KpiCard label="اعتبار جست‌وجو تا این لحظه" value={metrics.credits} sub={metrics.creditsSub} icon={Search} tint="mist" />
    </div>
  );
}

export function QueryPhraseChips({ queries, onEdit }: { queries: string[]; onEdit: () => void }) {
  const [open, setOpen] = useState(false);
  const list = queries.filter(Boolean);
  const preview = list[0];
  return (
    <div className="rounded-lg border border-navy/6 bg-panel/25">
      <div className="flex items-center gap-2 px-2 py-1">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1 text-start text-[10px] font-black text-navy-deep hover:text-vio"
        >
          <ChevronDown
            size={12}
            className={`shrink-0 text-mist transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            aria-hidden
          />
          <Search size={10} className="shrink-0 text-mist" aria-hidden />
          عبارت‌های جست‌وجو
          {list.length > 0 ? (
            <span className="truncate font-bold text-mist">
              · {faNum(list.length)}
              {!open && preview ? ` — ${preview}` : ""}
            </span>
          ) : null}
        </button>
        <button type="button" onClick={onEdit} className="btn-ghost shrink-0 gap-0.5! px-1.5! py-px! text-[9.5px]!">
          <Pencil size={10} /> ویرایش
        </button>
      </div>
      {open ? (
        <div className="border-t border-navy/5 px-2 pb-1.5 pt-1">
          {list.length === 0 ? (
            <p className="text-[10px] font-bold text-mist">خودکار از عنوان نیاز ساخته می‌شود</p>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              {list.map((q) => (
                <span key={q} title={q} className="inline-block max-w-[min(100%,13rem)] truncate">
                  <Chip tone="mist" className="px-1.5! py-px! text-[9px]! leading-4!">
                    {q}
                  </Chip>
                </span>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** جزئیات مصرف، لاگ و منبع‌ها — فقط در حالت بازشونده؛ بدون تکرار KPI. */
export function DiscoveryPanelDetails({
  job,
  running,
  logContent,
  sourceChips,
}: {
  job: PanelJob;
  running: boolean;
  logContent: ReactNode;
  sourceChips: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const cost = job.cost;
  const prog = job.progress ? normalizeProgress(job.progress) : null;
  const progCost = prog?.costDetail;
  const hasLog = (job.log?.length ?? 0) > 0;
  const opStart = parseJobInstant(job.startedAt);
  const opEnd = parseJobInstant(job.finishedAt);
  const adaptive = prog?.adaptive;
  const hasExtra =
    hasLog ||
    !!sourceChips ||
    !!opStart ||
    !!opEnd ||
    !!(cost?.aiUnknownTokens) ||
    !!(cost && formatJobSearchCredits(cost)) ||
    job.estimate?.usdTypical ||
    !!(progCost && (progCost.aiUnknownTokens || formatJobSearchCredits(progCost) || progCost.searchUnattributedCredits)) ||
    !!(adaptive?.complementCount || adaptive?.stopMessage || adaptive?.ephemeralQueries?.length);

  if (!hasExtra) return null;

  return (
    <div className="rounded-xl border border-navy/8 bg-surface/30">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[11px] font-extrabold text-navy hover:text-vio"
      >
        <ChevronDown size={13} className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
        جزئیات عملیات و هزینه‌ها
      </button>
      {open && (
        <div className="space-y-2 border-t border-navy/8 px-3 py-2.5 text-[10.5px] font-bold text-mist">
          {opStart ? <p className="text-navy/90">شروع عملیات: <b>{fmtPanelJalaliDateTime(opStart)}</b></p> : null}
          {opEnd ? <p className="text-navy/90">پایان عملیات: <b>{fmtPanelJalaliDateTime(opEnd)}</b></p> : null}
          {(cost?.aiUnknownTokens ?? progCost?.aiUnknownTokens) ? (
            <p className="text-navy">توکن بدون قیمت دلاری: <b>{faNum((cost?.aiUnknownTokens ?? progCost?.aiUnknownTokens) ?? 0)}</b></p>
          ) : null}
          {job.estimate?.usdTypical && job.status === "done" ? (
            <p>برآورد پیش از اجرا: <b dir="ltr" className="tabular-nums text-navy">{fmtUsdPanel(job.estimate.usdTypical)}</b></p>
          ) : null}
          {cost && formatJobSearchCredits(cost) ? <p className="text-navy">اعتبار (ریز): {formatJobSearchCredits(cost)}</p> : null}
          {adaptive?.complementCount ? (
            <p className="text-navy">
              عبارات مکمل این اجرا: <b>{faNum(adaptive.complementCount)}</b>
              {adaptive.ephemeralQueries?.length ? (
                <span className="mt-1 block font-bold text-mist">موقت: {adaptive.ephemeralQueries.join(" · ")}</span>
              ) : null}
            </p>
          ) : null}
          {adaptive?.supplementRound != null && adaptive.supplementRound > 0 ? (
            <p className="text-mist">جست‌وجوی تکمیلی: {faNum(adaptive.supplementRound)} دور</p>
          ) : null}
          {discoveryPrimaryStopText(job) ? (
            <p className="text-navy/90">علت پایان: {discoveryPrimaryStopText(job)}</p>
          ) : null}
          {sourceChips}
          {!running && logContent}
        </div>
      )}
    </div>
  );
}

export function CompactResearchBanner({ candidates }: { candidates: { profile: { status: string } | null }[] }) {
  const all = candidates.filter((c) => c.profile);
  const pending = all.filter((c) => c.profile!.status === "pending").length;
  if (!pending) return null;

  return (
    <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-2 rounded-xl border border-vio/20 bg-vio/6 px-3 py-2 text-[11px] font-bold text-navy">
      <Loader2 size={12} className="shrink-0 animate-spin text-vio motion-reduce:animate-none" />
      <span className="min-w-0 flex-1">تحقیق درخواستی در حال انجام است</span>
      <span className="shrink-0 font-black text-vio">{faNum(pending)} سایت</span>
    </div>
  );
}

export function DiscoverActionButton({
  agentMode,
  job,
  waiting,
  running,
  queued,
  preparePending,
  startPending,
  onAction,
}: {
  agentMode: boolean;
  job: PanelJob | null | undefined;
  waiting: boolean;
  running: boolean;
  queued: boolean;
  preparePending: boolean;
  startPending: boolean;
  onAction: () => void;
}) {
  const disabled = running || waiting || startPending || preparePending;
  const label = preparePending ? "بررسی نیاز…"
    : queued ? "در صف…"
    : running ? "در حال کشف…"
    : waiting ? "منتظر ایجنت…"
    : agentMode ? "درخواست از ایجنت"
    : job ? "کشف دوباره"
    : "شروع کشف";
  return (
    <button type="button" onClick={onAction} disabled={disabled} className="btn-triboon shrink-0 px-4 py-2 text-[11.5px] disabled:opacity-60">
      {preparePending || queued || running || waiting ? <Loader2 size={13} className="animate-spin" /> : <Radar size={13} />}
      {label}
    </button>
  );
}