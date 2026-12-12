import { useMemo } from "react";
import { Clock, History, Loader2, UserRound } from "lucide-react";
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

function fmtRunWhen(iso: string | null, fallback: string) {
  const d = parseJobInstant(iso);
  return d ? fmtPanelJalaliDateTime(d) : fallback;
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
  /** مشاهدهٔ مجدد گزارش کمبود / تکمیل */
  onOpenReport?: (jobId: number) => void;
}) {
  const hasHistory = history.length > 0;
  const hasOwners = activeOwners.length > 0;
  const sorted = useMemo(() => [...history].sort((a, b) => b.id - a.id), [history]);

  if (!hasHistory && !hasOwners) return null;

  return (
    <section
      dir="rtl"
      className="glass space-y-2.5 rounded-2xl border border-navy/6 px-3 py-2.5 sm:px-4 sm:py-3"
      aria-label="تاریخچه و پیگیری کشف"
    >
      {hasOwners && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-black text-navy-deep">
            <UserRound size={13} className="text-vio" aria-hidden />
            الان روی نیاز
          </span>
          <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {activeOwners.map((o) => (
              <li key={o.id}>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-growth/10 px-2.5 py-1 text-[10.5px] font-extrabold text-growth-deep ring-1 ring-growth/20">
                  <span className="font-black">{o.name}</span>
                  <Chip tone="growth">{faNum(o.leadCount)} سرنخ</Chip>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasHistory && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <HistoryHeading count={sorted.length} />
            <div className="flex items-center gap-2">
              {selectedJobId != null && (
                <button type="button" onClick={() => onSelectJob(null)} className="text-[10px] font-black text-vio underline">
                  نمایش همه
                </button>
              )}
              <span className="hidden text-[9.5px] font-bold text-mist sm:inline">
                برای فیلتر نتایج، روی اجرا بزنید
              </span>
            </div>
          </div>
          <ol className="flex flex-col gap-1.5">
            {sorted.map((run, i) => {
              const st = STATUS[run.status] ?? { label: run.status, tone: "mist" as const };
              const live = run.status === "running" || run.status === "queued" || run.status === "waiting_agent";
              const when = fmtRunWhen(run.startedAt, "—");
              const ended =
                run.finishedAt && run.finishedAt !== run.startedAt ? fmtRunWhen(run.finishedAt, "") : null;
              const picked = selectedJobId === run.id;
              const isLatest = i === 0;
              const runLabel = isLatest ? "آخرین اجرا" : `اجرای #${faNum(run.id)}`;
              const showReport =
                onOpenReport && (run.status === "done" || run.status === "failed" || run.status === "cancelled");

              return (
                <li key={run.id}>
                  <div
                    className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-2.5 py-1.5 text-[10.5px] font-bold transition sm:flex-nowrap sm:gap-x-3 sm:py-2 sm:pl-2 sm:pr-2.5 ${
                      picked
                        ? "border-vio/50 bg-vio/8 ring-1 ring-vio/15"
                        : "border-navy/8 bg-panel/40 hover:border-vio/30 hover:bg-vio/5"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectJob(picked ? null : run.id)}
                      aria-pressed={picked}
                      className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-start sm:flex-nowrap sm:gap-x-3"
                    >
                      <Chip tone={st.tone} className="shrink-0! px-2! py-0! text-[9.5px]!">
                        {live ? <Loader2 size={9} className="animate-spin motion-reduce:animate-none" /> : null}
                        {st.label}
                      </Chip>
                      <span className="inline-flex min-w-0 shrink-0 items-center gap-1 text-mist">
                        <Clock size={10} className="shrink-0 opacity-70" aria-hidden />
                        <span className="font-extrabold text-navy-deep">{runLabel}</span>
                        <span className="font-bold text-navy/85">{when}</span>
                        {ended ? <span className="hidden text-[9.5px] text-mist sm:inline">· پایان {ended}</span> : null}
                      </span>
                      <span className="hidden h-3 w-px shrink-0 bg-navy/10 sm:block" aria-hidden />
                      <span className="shrink-0 text-mist">
                        <span className="font-bold">کشف‌کننده:</span>{" "}
                        <span className="font-extrabold text-navy/90">{run.startedByName ?? "سیستم"}</span>
                        {run.kind === "agent" ? <span className="text-vio"> · ایجنت</span> : null}
                        {run.analysisModeLabel ? <span className="text-mist"> · {run.analysisModeLabel}</span> : null}
                      </span>
                      <span className="flex min-w-0 flex-wrap items-center gap-1 font-extrabold">
                        {run.resultCount > 0 && (
                          <span className="rounded-full bg-vio/10 px-2 py-px text-vio">{faNum(run.resultCount)} نتیجه</span>
                        )}
                        {run.pendingCount > 0 && (
                          <span className="rounded-full bg-surface px-2 py-px text-navy">{faNum(run.pendingCount)} در صف</span>
                        )}
                        {run.pipelineCount > 0 && (
                          <span className="rounded-full bg-growth/12 px-2 py-px text-growth-deep">
                            {faNum(run.pipelineCount)} پایپ‌لاین
                          </span>
                        )}
                        {run.resultCount === 0 && run.status === "done" && (
                          <span className="text-mist">بدون نتیجه</span>
                        )}
                      </span>
                    </button>
                    {showReport ? (
                      <button
                        type="button"
                        onClick={() => onOpenReport(run.id)}
                        className="shrink-0 rounded-full border border-navy/10 bg-surface/80 px-2 py-px text-[9px] font-black text-vio hover:bg-vio/10"
                      >
                        گزارش
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}

function HistoryHeading({ count }: { count: number }) {
  return (
    <div className="flex items-center gap-1.5 text-[11px] font-black text-navy-deep">
      <History size={13} className="text-vio" aria-hidden />
      اجراهای کشف
      <span className="text-[10px] font-bold text-mist">({faNum(count)} بار)</span>
    </div>
  );
}