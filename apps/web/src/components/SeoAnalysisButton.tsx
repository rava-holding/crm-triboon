import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gauge, Loader2 } from "lucide-react";
import { enrichmentSectionsForSeoParts, SEO_ANALYSIS_PARTS, type EnrichmentSectionId, type SeoAnalysisPart } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { Chip } from "./ui";
import { PARTS, SeoAnalysisDialog, type PlanDto, type RunDto } from "./SeoAnalysisDialog";

type StartResult = { jobId: number; skippedPaid: EnrichmentSectionId[]; reused?: boolean };
const terminal = (status?: string) => status === "done" || status === "failed" || status === "cancelled";

export function SeoAnalysisButton({
  requestId, candidateId, name, domain, analyzedAt, onViewStored, children, initialPart, externalDone,
}: {
  requestId: number;
  candidateId: number;
  name: string;
  domain: string;
  analyzedAt?: string | null;
  onViewStored?: () => void;
  children?: ReactNode;
  initialPart?: SeoAnalysisPart;
  externalDone?: boolean;
}) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<SeoAnalysisPart[]>(initialPart ? [initialPart] : [...SEO_ANALYSIS_PARTS]);
  const [jobId, setJobId] = useState<number | null>(null);
  const base = `/discovery/${requestId}/candidates/${candidateId}`;
  const partsKey = picked.slice().sort().join(",");

  const boot = useQuery({
    queryKey: ["enrichment-boot", requestId, candidateId],
    queryFn: () => api<{ activeRunId: number | null; activeRuns?: { id: number; sections: EnrichmentSectionId[] }[] }>(`${base}/enrichment`),
    staleTime: 30_000,
  });
  const plan = useQuery({
    queryKey: ["seo-analysis-plan", requestId, candidateId, partsKey],
    queryFn: () => api<PlanDto>(`${base}/seo-analysis/plan?parts=${encodeURIComponent(partsKey)}`),
    enabled: open && !!partsKey && jobId == null,
    retry: 1,
  });

  // An analysis may have started in a different tab since the card was rendered.
  const activeId = boot.data?.activeRuns?.find(j =>
    enrichmentSectionsForSeoParts(initialPart ? [initialPart] : SEO_ANALYSIS_PARTS).some(s => j.sections.includes(s)))?.id;
  useEffect(() => {
    if (activeId && (jobId == null || (!open && activeId > jobId))) setJobId(activeId);
  }, [activeId, jobId, open]);

  const run = useQuery({
    queryKey: ["seo-analysis-run", requestId, candidateId, jobId],
    queryFn: () => api<RunDto>(`${base}/enrichment/runs/${jobId}`),
    enabled: jobId != null,
    refetchInterval: (q) => terminal(q.state.data?.status) || q.state.status === "error" ? false : 2000,
    retry: 1,
  });
  const status = run.data?.status;
  const finished = terminal(status);
  useEffect(() => {
    if (!finished) return;
    void qc.invalidateQueries({ queryKey: ["discovery", requestId] });
    void qc.invalidateQueries({ queryKey: ["enrichment-boot", requestId, candidateId] });
    void qc.invalidateQueries({ queryKey: ["candidate-enrichment", requestId, candidateId] });
    void qc.invalidateQueries({ queryKey: ["seo-analysis-plan", requestId, candidateId] });
  }, [finished, qc, requestId, candidateId]);

  const start = useMutation({
    mutationFn: () => api<StartResult>(`${base}/seo-analysis`, {
      method: "POST", body: { parts: picked, force: false },
    }),
    onSuccess: (res) => {
      setJobId(res.jobId);
      void qc.invalidateQueries({ queryKey: ["enrichment-boot", requestId, candidateId] });
      if (!open) toast(res.reused ? "تحلیل در صف است" : "تحلیل سئو شروع شد", "success");
    },
    onError: (e) => { if (!open) toast(e instanceof ApiError ? e.message : "شروع تحلیل ناموفق بود", "danger"); },
  });

  const cancel = useMutation({
    mutationFn: () => api(`${base}/enrichment/runs/${jobId}/cancel`, { method: "POST" }),
    onSettled: () => { void run.refetch(); },
  });

  const running = start.isPending || (jobId != null && !finished && !run.isError);
  const failed = status === "failed" || Object.values(run.data?.checkpoint?.sectionResults ?? {}).some((r) => r.status === "failed");

  function configure() {
    start.reset();
    cancel.reset();
    setJobId(null);
  }

  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={initialPart ? `تحلیل ${PARTS[initialPart].title}` : `تحلیل سئو برای ${name || domain}`}
        className="inline-flex min-h-9 w-28 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-vio/10 text-xs font-black text-vio transition-colors hover:bg-vio hover:text-ink"
        onClick={() => { if (finished) configure(); if (initialPart) setPicked([initialPart]); else if (externalDone) setPicked(["on_page", "technical"]); setOpen(true); }}>
        {running && status === "running" ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : <Gauge size={14} />}
        {running && status === "queued" ? "در انتظار" : initialPart ? "تحلیل" : "تحلیل سئو"}
      </button>
      {initialPart ? null : running ? <Chip tone="vio">{status === "queued" ? "در صف" : "در حال اجرا"}</Chip>
        : run.isError ? <Chip tone="gold">خطای اتصال</Chip>
        : failed ? <Chip tone="rose">{status === "done" ? "ناقص" : "ناموفق"}</Chip>
        : children}
      {open && (
        <SeoAnalysisDialog
          externalDone={externalDone} name={name} domain={domain}
          lastAt={plan.data?.analyzedAt ?? analyzedAt}
          picked={picked} onPick={(parts) => { start.reset(); setPicked(parts); }}
          plan={plan} start={start}
          run={jobId == null ? null : run} finished={finished} failed={failed} cancel={cancel}
          onConfigure={configure}
          onClose={() => setOpen(false)}
          onViewStored={onViewStored && (() => { setOpen(false); onViewStored(); })}
        />
      )}
    </>
  );
}
