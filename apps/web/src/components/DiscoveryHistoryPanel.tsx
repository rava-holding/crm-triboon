import { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, History, Loader2, UserRound } from "lucide-react";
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
  const sorted = useMemo(() => {
    const people = new Map<string, DiscoveryJobHistoryItem & { count: number }>();
    for (const job of [...history].sort((a, b) => b.id - a.id)) {
      if (!job.startedById || !job.startedByName) continue;
      const previous = people.get(job.startedById);
      if (previous) previous.count++;
      else people.set(job.startedById, { ...job, count: 1 });
    }
    return [...people.values()];
  }, [history]);
  const [open, setOpen] = useState(false);
  if (!sorted.length && !activeOwners.length) return null;

  return (
    <section dir="rtl" className="space-y-2" aria-label="کشف‌های این نیاز">
      {activeOwners.length > 0 && <MotionOwners owners={activeOwners} />}
      {sorted.length > 0 && (
        <div className="rounded-lg border border-navy/8 bg-panel/25">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2 py-1">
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
              <History size={11} className="shrink-0 text-vio" aria-hidden />
              کشف‌های این نیاز
              <span className="font-bold text-mist">({faNum(sorted.length)})</span>
            </button>
            {open && selectedJobId != null && (
              <button type="button" onClick={() => onSelectJob(null)} className="shrink-0 text-[9px] font-black text-vio hover:underline">
                همهٔ نتایج
              </button>
            )}
          </div>
          {open ? (
            <ul className="divide-y divide-navy/5 border-t border-navy/5">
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
          ) : null}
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
  run: DiscoveryJobHistoryItem & { count: number };
  picked: boolean;
  onSelect: () => void;
  onOpenReport?: (jobId: number) => void;
}) {
  const st = STATUS[run.status] ?? { label: run.status, tone: "mist" as const };
  const live = run.status === "running" || run.status === "queued" || run.status === "waiting_agent";
  const when = fmtRunWhen(run.finishedAt ?? run.startedAt);
  const who = run.startedByName + " · " + faNum(run.count) + " کشف";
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