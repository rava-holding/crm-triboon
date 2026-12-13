import { useMemo } from "react";
import { ChevronLeft, History, Loader2, UserRound } from "lucide-react";
import { faNum, type DiscoveryActiveOwner, type DiscoveryJobHistoryItem } from "@triboon/shared";
import { Chip } from "./ui";
import { fmtPanelJalaliDateTime, parseJobInstant } from "./WebDiscoveryPanel";

const STATUS: Record<string, { label: string; tone: "growth" | "vio" | "gold" | "rose" | "mist" }> = {
  done: { label: "تمام", tone: "growth" },
  running: { label: "در حال اجرا", tone: "vio" },
  queued: { label: "صف", tone: "vio" },
  failed: { label: "ناموفق", tone: "rose" },
  cancelled: { label: "لغو", tone: "mist" },
  waiting_agent: { label: "ایجنت", tone: "gold" },
};

function fmtRunWhen(iso: string | null) {
  const d = parseJobInstant(iso);
  return d ? fmtPanelJalaliDateTime(d) : "—";
}

function runSummary(run: DiscoveryJobHistoryItem): string {
  if (run.resultCount > 0) {
    const parts = [`${faNum(run.resultCount)} نتیجه`];
    if (run.pendingCount > 0) parts.push(`${faNum(run.pendingCount)} در صف`);
    return parts.join(" · ");
  }
  if (run.status === "done") return "بدون نتیجهٔ جدید";
  return STATUS[run.status]?.label ?? run.status;
}

export function DiscoveryHistoryPanel({
  history,
  activeOwners,
  selectedJobId,
  onSelectJob,
  onOpenReport,
}: {
  history: DiscoveryJobHistoryItem[];
  activeOwners: DiscoveryActiveOwner[];
  selectedJobId: number | null;
  onSelectJob: (jobId: number | null) => void;
  onOpenReport?: (jobId: number) => void;
}) {
  const sorted = useMemo(() => [...history].sort((a, b) => b.id - a.id), [history]);
  if (!sorted.length && !activeOwners.length) return null;

  return (
    <section dir="rtl" className="space-y-2" aria-label="کشف‌های این نیاز">
      {activeOwners.length > 0 && <MotionOwners owners={activeOwners} />}
      {sorted.length > 0 && (
        <div className="rounded-xl border border-navy/8 bg-panel/30">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-navy/6 px-2.5 py-1.5">
            <h3 className="flex items-center gap-1 text-[10.5px] font-black text-navy-deep">
              <History size={12} className="text-vio" aria-hidden />
              کشف‌های این نیاز
              <span className="font-bold text-mist">({faNum(sorted.length)})</span>
            </h3>
            {selectedJobId != null && (
              <button type="button" onClick={() => onSelectJob(null)} className="text-[9.5px] font-black text-vio hover:underline">
                همهٔ نتایج
              </button>
            )}
          </div>
          <ul className="divide-y divide-navy/5">
            {sorted.map((run) => (
              <DiscoveryRunRow
                key={run.id}
                run={run}
                picked={selectedJobId === run.id}
                onSelect={() => onSelectJob(selectedJobId === run.id ? null : run.id)}
                onOpenReport={onOpenReport}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function MotionOwners({ owners }: { owners: DiscoveryActiveOwner[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-mist">
      <UserRound size={11} className="text-vio" aria-hidden />
      <span className="font-black text-navy-deep">روی نیاز:</span>
      {owners.map((o) => (
        <span key={o.id} className="rounded-full bg-growth/10 px-1.5 py-px font-extrabold text-growth-deep">
          {o.name}
          <span className="font-bold text-mist/90"> · {faNum(o.leadCount)} سرنخ</span>
        </span>
      ))}
    </div>
  );
}

function DiscoveryRunRow({
  run,
  picked,
  onSelect,
  onOpenReport,
}: {
  run: DiscoveryJobHistoryItem;
  picked: boolean;
  onSelect: () => void;
  onOpenReport?: (jobId: number) => void;
}) {
  const st = STATUS[run.status] ?? { label: run.status, tone: "mist" as const };
  const live = run.status === "running" || run.status === "queued" || run.status === "waiting_agent";
  const when = fmtRunWhen(run.finishedAt ?? run.startedAt);
  const who = run.startedByName ?? "سیستم";
  const showReport =
    onOpenReport && (run.status === "done" || run.status === "failed" || run.status === "cancelled");

  return (
    <li className="list-none">
      <div
        className={`group flex items-center gap-2 px-2 py-1.5 text-start transition sm:gap-2.5 ${picked ? "bg-vio/10" : "hover:bg-surface/50"}`}
      >
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={picked}
          className="flex min-w-0 flex-1 items-center gap-2 text-start sm:gap-2.5"
        >
          <Chip tone={st.tone} className="shrink-0! px-1.5! py-px! text-[9px]! leading-4!">
            {live ? <Loader2 size={8} className="animate-spin motion-reduce:animate-none" /> : null}
            {st.label}
          </Chip>
          {run.analysisModeLabel ? (
            <span className="hidden shrink-0 text-[9.5px] font-extrabold text-mist sm:inline">{run.analysisModeLabel}</span>
          ) : null}
          {run.kind === "agent" ? (
            <span className="hidden shrink-0 text-[9px] font-bold text-vio sm:inline">MCP</span>
          ) : null}
          <span className={`min-w-0 flex-1 truncate text-[11px] font-black ${picked ? "text-vio" : "text-navy-deep"}`}>
            {runSummary(run)}
          </span>
          <span className="hidden shrink-0 text-[9px] font-bold text-mist lg:inline">
            {when}
            <span className="mx-0.5 text-navy/15">·</span>
            {who}
          </span>
          {picked ? (
            <ChevronLeft size={12} className="shrink-0 text-vio opacity-80" aria-hidden />
          ) : null}
        </button>
        {showReport ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenReport(run.id);
            }}
            className="shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-black text-vio hover:bg-vio/12"
          >
            گزارش
          </button>
        ) : null}
      </div>
      <p className="px-2 pb-1 text-[9px] font-bold text-mist/90 lg:hidden">
        {when}
        <span className="mx-0.5 text-navy/15">·</span>
        {who}
        {run.analysisModeLabel ? (
          <>
            <span className="mx-0.5 text-navy/15">·</span>
            {run.analysisModeLabel}
          </>
        ) : null}
      </p>
    </li>
  );
}