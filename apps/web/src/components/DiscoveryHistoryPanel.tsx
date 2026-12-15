import { useMemo } from "react";
import { Loader2 } from "lucide-react";
import { faNum, type DiscoveryActiveOwner, type DiscoveryJobHistoryItem } from "@triboon/shared";
import { fmtPanelJalaliDateTime, parseJobInstant } from "./WebDiscoveryPanel";

const TONE = {
  growth: "text-growth",
  vio: "text-vio",
  gold: "text-gold-deep",
  rose: "text-rose",
  mist: "text-mist",
} as const;

const STATUS: Record<string, { label: string; tone: keyof typeof TONE }> = {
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
  if (!sorted.length && !activeOwners.length) return null;

  return (
    <div dir="rtl" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold text-mist" aria-label="کشف‌های این نیاز">
      {activeOwners.length > 0 && (
        <span className="min-w-0 truncate">
          روی نیاز {activeOwners.map((o) => `${o.name} · ${faNum(o.leadCount)} سرنخ`).join("، ")}
        </span>
      )}
      {activeOwners.length > 0 && sorted.length > 0 && <span className="text-navy/20" aria-hidden>·</span>}
      {selectedJobId != null && (
        <button type="button" onClick={() => onSelectJob(null)} className="font-extrabold text-vio hover:underline">همه</button>
      )}
      {sorted.map((run) => (
        <DiscoveryRunRow
          key={run.id}
          run={run}
          picked={selectedJobId === run.id}
          onSelect={() => onSelectJob(selectedJobId === run.id ? null : run.id)}
          onOpenReport={onOpenReport}
        />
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
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={picked}
        className={`inline-flex min-w-0 items-center gap-1 truncate text-start ${picked ? "text-vio" : "hover:text-navy"}`}
      >
        {live ? <Loader2 size={11} className="shrink-0 animate-spin text-vio motion-reduce:animate-none" /> : null}
        <span className={TONE[st.tone]}>{st.label}</span>
        <span className="text-navy/25">·</span>
        <span className="truncate text-navy-deep">
          {[run.analysisModeLabel, run.kind === "agent" ? "MCP" : null, runSummary(run)].filter(Boolean).join(" · ")}
        </span>
        <span className="hidden text-navy/25 sm:inline">·</span>
        <span className="hidden truncate sm:inline">{when} · {who}</span>
      </button>
      {showReport ? (
        <button
          type="button"
          onClick={() => onOpenReport(run.id)}
          className="shrink-0 font-extrabold text-vio hover:underline"
        >
          گزارش
        </button>
      ) : null}
    </span>
  );
}