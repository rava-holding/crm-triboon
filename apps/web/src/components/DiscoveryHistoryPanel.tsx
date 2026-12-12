import { useMemo } from "react";
import { History, Loader2, UserRound } from "lucide-react";
import { faNum, type DiscoveryActiveOwner, type DiscoveryJobHistoryItem } from "@triboon/shared";
import { Chip } from "./ui";
import { fmtPanelJalaliDateTime, parseJobInstant } from "./WebDiscoveryPanel";

const STATUS: Record<string, { label: string; tone: "growth" | "vio" | "gold" | "rose" | "mist" }> = {
  done: { label: "تمام‌شده", tone: "growth" },
  running: { label: "در حال اجرا", tone: "vio" },
  queued: { label: "در صف", tone: "vio" },
  failed: { label: "ناموفق", tone: "rose" },
  cancelled: { label: "لغوشده", tone: "mist" },
  waiting_agent: { label: "منتظر ایجنت", tone: "gold" },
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
    <section dir="rtl" className="space-y-3" aria-label="کشف‌های این نیاز">
      {activeOwners.length > 0 && (
        <MotionOwners owners={activeOwners} />
      )}
      {sorted.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[12px] font-black text-navy-deep">
              <History size={14} className="text-vio" aria-hidden />
              کشف‌های این نیاز
              <span className="text-[10px] font-bold text-mist">({faNum(sorted.length)})</span>
            </h3>
            {selectedJobId != null && (
              <button type="button" onClick={() => onSelectJob(null)} className="text-[10px] font-black text-vio underline">
                نمایش همهٔ نتایج
              </button>
            )}
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {sorted.map((run) => (
              <DiscoveryRunCard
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
    <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-bold text-mist">
      <UserRound size={12} className="text-vio" aria-hidden />
      <span className="font-black text-navy-deep">الان روی نیاز:</span>
      {owners.map((o) => (
        <span key={o.id} className="rounded-full bg-growth/10 px-2 py-0.5 font-extrabold text-growth-deep">
          {o.name}
          {" "}
          <span className="font-bold text-mist">({faNum(o.leadCount)} سرنخ)</span>
        </span>
      ))}
    </div>
  );
}

function DiscoveryRunCard({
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
      <article
        className={`flex h-full flex-col rounded-2xl border transition ${picked ? "border-vio/45 bg-vio/8 ring-1 ring-vio/15" : "border-navy/8 bg-panel/40 hover:border-vio/25"}`}
      >
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={picked}
          className="flex min-h-[4.5rem] flex-1 flex-col gap-2 p-3 text-start"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip tone={st.tone} className="shrink-0! px-2! py-0! text-[9.5px]!">
              {live ? <Loader2 size={9} className="animate-spin motion-reduce:animate-none" /> : null}
              {st.label}
            </Chip>
            {run.analysisModeLabel ? (
              <span className="text-[10px] font-extrabold text-mist">{run.analysisModeLabel}</span>
            ) : null}
            {run.kind === "agent" ? <span className="text-[10px] font-bold text-vio">ایجنت</span> : null}
          </div>
          <p className="text-[12.5px] font-black leading-6 text-navy-deep">{runSummary(run)}</p>
        </button>
        <div className="flex items-end justify-between gap-2 border-t border-navy/6 px-3 py-2">
          <p className="min-w-0 text-[10px] font-bold leading-5 text-mist">
            {when}
            <span className="mx-1 text-navy/20">·</span>
            <span className="font-extrabold text-navy/80">{who}</span>
          </p>
          {showReport ? (
            <button
              type="button"
              onClick={() => onOpenReport(run.id)}
              className="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-black text-vio hover:bg-vio/10"
            >
              گزارش
            </button>
          ) : null}
        </div>
      </article>
    </li>
  );
}