import { useMemo, useState } from "react";
import { ListChecks, UserRound, Clock, ChevronLeft } from "lucide-react";
import {
  faNum,
  stageById,
  type DiscoveryPipelineLeadSummary,
  type DiscoverySupplierContextDto,
  type DiscoverySupplierHistorySummary,
} from "@triboon/shared";
import { Chip, Modal } from "./ui";
import { fmtPanelJalaliDateTime, parseJobInstant } from "./WebDiscoveryPanel";

const ACTION_LABEL = { call: "تماس", message: "پیام", note: "یادداشت" } as const;

function fmtAt(iso: string | null | undefined) {
  const d = parseJobInstant(iso ?? null);
  return d ? fmtPanelJalaliDateTime(d) : null;
}

function jobStatusLabel(status: string) {
  const map: Record<string, string> = {
    done: "تمام‌شده",
    running: "در حال اجرا",
    queued: "در صف",
    failed: "ناموفق",
    cancelled: "لغوشده",
    waiting_agent: "منتظر ایجنت",
  };
  return map[status] ?? status;
}

export function DiscoverySupplierInsights({
  domain,
  supplierId,
  context,
  onOpenLead,
  compact,
}: {
  domain: string | null;
  supplierId: string | null;
  context: DiscoverySupplierContextDto | undefined;
  onOpenLead: (leadId: string) => void;
  compact?: boolean;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = domain ? context?.historyByDomain[domain] : undefined;
  const pipeline = useMemo(() => {
    if (!supplierId || !context?.pipelineBySupplier[supplierId]?.length) return [];
    return context.pipelineBySupplier[supplierId];
  }, [supplierId, context]);

  const hasHistory = (history?.webDiscoveryCount ?? 0) > 0;
  const hasPipeline = pipeline.length > 0;

  if (!hasHistory && !hasPipeline) return null;

  return (
    <>
      <div className={`space-y-1.5 ${compact ? "" : "mt-2 rounded-xl border border-navy/8 bg-surface/40 p-2"}`}>
        {hasHistory && history && (
          compact && history.runs.length ? (
            <RunList title="اجراهای کشف" runs={[...history.runs].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))} />
          ) : <HistorySummaryRow history={history} onOpen={() => setHistoryOpen(true)} />
        )}
        {hasPipeline && (
          <ul className="space-y-1">
            {pipeline.map((lead) => (
              <li key={lead.leadId}>
                <PipelineLeadRow lead={lead} onOpen={() => onOpenLead(lead.leadId)} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {history && (
        <DiscoveryHistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} history={history} />
      )}
    </>
  );
}

function HistorySummaryRow({ history, onOpen }: { history: DiscoverySupplierHistorySummary; onOpen: () => void }) {
  const when = fmtAt(history.lastWebDiscoveryAt);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-mist">
      {when && (
        <span className="inline-flex items-center gap-1 text-navy/80">
          <Clock size={10} aria-hidden />
          {when}
        </span>
      )}
      {history.lastWebDiscoveryBy && (
        <span className="inline-flex items-center gap-1">
          <UserRound size={10} aria-hidden />
          {history.lastWebDiscoveryBy}
        </span>
      )}
      <button type="button" onClick={onOpen} className="ms-auto text-[10px] font-black text-vio underline">
        تاریخچه
      </button>
    </div>
  );
}

function PipelineLeadRow({ lead, onOpen }: { lead: DiscoveryPipelineLeadSummary; onOpen: () => void }) {
  const st = stageById(lead.stage);
  const last = lead.lastActionAt ? fmtAt(lead.lastActionAt) : null;
  const kind = lead.lastActionKind ? ACTION_LABEL[lead.lastActionKind] : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-start transition hover:border-vio/40 hover:bg-vio/5 ${
        lead.isCurrentRequest ? "border-growth/35 bg-growth/[0.06]" : "border-navy/10 bg-panel/60"
      }`}
    >
      <ListChecks size={13} className="mt-0.5 shrink-0 text-growth-deep" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <Chip tone="growth">پایپ‌لاین · {st.title}</Chip>
          {lead.isCurrentRequest ? <Chip tone="vio">همین نیاز</Chip> : <Chip tone="mist">{lead.requestTitle}</Chip>}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[9.5px] font-bold text-mist">
          {lead.ownerName && (
            <span>
              مسئول سرنخ: <span className="text-navy/85">{lead.ownerName}</span>
            </span>
          )}
          {last && kind && (
            <span>
              آخرین {kind}: {last}
              {lead.lastActionBy ? ` · ${lead.lastActionBy}` : ""}
            </span>
          )}
        </span>
      </span>
      <ChevronLeft size={14} className="shrink-0 text-mist" aria-hidden />
    </button>
  );
}

function DiscoveryHistoryModal({
  open,
  onClose,
  history,
}: {
  open: boolean;
  onClose: () => void;
  history: DiscoverySupplierHistorySummary;
}) {
  const thisNeed = history.runs.filter((r) => r.scope === "this_request");
  const other = history.runs.filter((r) => r.scope === "other_request");
  return (
    <Modal open={open} onClose={onClose}>
      <div className="max-h-[min(70vh,28rem)] space-y-4 overflow-y-auto p-5">
        <h3 className="text-[14px] font-black text-navy-deep">تاریخچهٔ کشف وب · {history.domain}</h3>
        <p className="text-[10.5px] font-bold leading-6 text-mist">
          فقط اجراهایی که این دامنه از جست‌وجوی وب آمده؛ پیشنهادهای داخلی CRM و سابقهٔ تماس در این فهرست نیست.
        </p>
        {thisNeed.length > 0 && <RunList title="همین نیاز" runs={thisNeed} />}
        {other.length > 0 && <RunList title="نیازهای دیگر" runs={other} />}
        {history.runs.length === 0 && (
          <p className="text-[11px] font-bold text-mist">هنوز در کشف وب ثبت نشده است.</p>
        )}
      </div>
    </Modal>
  );
}

function RunList({ title, runs }: { title: string; runs: import("@triboon/shared").DiscoverySupplierRunItem[] }) {
  return (
    <div>
      <h4 className="mb-2 text-[11px] font-black text-navy-deep">{title}</h4>
      <ol className="ms-1.5 space-y-3 border-s border-growth/30 ps-4">
        {runs.map((run) => (
          <li key={`${run.jobId}-${run.at}`} className="relative rounded-xl border border-navy/10 bg-surface/50 px-3 py-2.5">
            <span aria-hidden className="absolute -start-[22px] top-5 size-2.5 rounded-full bg-growth ring-4 ring-panel" />
            <p className="mb-1 text-sm font-black text-navy-deep">{run.startedByName ?? "سیستم"}
              <span className="ms-2 text-xs font-medium text-mist">{run.scope === "this_request" ? "همین نیاز" : "نیاز دیگر"}</span>
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-navy-deep">{fmtAt(run.at) ?? "—"}</span>
              <Chip tone="mist">{jobStatusLabel(run.jobStatus)}</Chip>
            </div>
            <p className="mt-1 text-[10px] font-bold text-mist">
              <span className="text-mist">اجرای #{faNum(run.jobId)}</span>
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}