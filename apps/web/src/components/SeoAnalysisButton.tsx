import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { retryParts, sectionIssue, watchSeo, type Sections } from "./analysisFeedback";
import { Gauge, Loader2, RotateCw } from "lucide-react";
import { enrichmentSectionsForSeoParts, SEO_ANALYSIS_PARTS, type EnrichmentSectionId, type SeoAnalysisPart, type SeoFacts } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { Chip } from "./ui";
import { PARTS, SeoAnalysisDialog, type PlanDto, type RunDto } from "./SeoAnalysisDialog";

type StartResult = { jobId: number; skippedPaid: EnrichmentSectionId[]; reused?: boolean };
const terminal = (status?: string) => status === "done" || status === "failed" || status === "cancelled";

export function SeoAnalysisButton({
  requestId, candidateId, name, domain, analyzedAt, onViewStored, children, initialPart, externalDone, offpageScanBusy, compact, sections, seoFacts,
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
  offpageScanBusy?: boolean;
  /** دکمهٔ باریک برای ردیف کارت کشف */
  compact?: boolean;
  sections?: Sections;
  seoFacts?: SeoFacts | null;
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
      watchSeo(qc, toast, domain, requestId, candidateId, res.jobId);
      void qc.invalidateQueries({ queryKey: ["enrichment-boot", requestId, candidateId] });
      if (!open) toast(res.reused ? "تحلیل در صف است" : "تحلیل سئو شروع شد", "success");
    },
    onError: (e) => { toast(domain + " · " + (e instanceof ApiError ? e.message : "شروع تحلیل ناموفق بود"), "danger"); },
  });

  const cancel = useMutation({
    mutationFn: () => api(`${base}/enrichment/runs/${jobId}/cancel`, { method: "POST" }),
    onSettled: () => { void run.refetch(); },
  });

  const running = start.isPending || (jobId != null && !finished && !run.isError);
  const results = run.data?.checkpoint?.sectionResults ?? {};
  const problems = retryParts({ ...sections, ...(finished && status !== "cancelled" ? results : {}) }, seoFacts)
    .filter(part => (!initialPart || part === initialPart) && !(externalDone && part === "off_page"));
  const failed = status === "failed" || (status === "done" && Object.values(results).some(sectionIssue));
  const retry = !running && (start.isError || run.isError || plan.isError || (failed && !initialPart) || problems.length > 0);

  useEffect(() => {
    if (open && plan.isError) toast("دریافت برنامهٔ تحلیل " + domain + " ناموفق بود", "danger");
  }, [open, plan.isError, domain, toast]);

  const defaultParts = () => SEO_ANALYSIS_PARTS.filter((p) => {
    if (externalDone && p === "off_page") return false;
    if (offpageScanBusy && p === "off_page") return false;
    return true;
  });

  function configure() {
    if (initialPart) setPicked([initialPart]);
    else if (problems.length) setPicked(problems);
    else if (!failed && !start.isError) setPicked(defaultParts());
    start.reset();
    cancel.reset();
    setJobId(null);
  }

  const btnClass = compact
    ? `inline-flex min-h-7 max-w-full items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[10px] font-extrabold transition-colors focus-visible:ring-2 focus-visible:ring-vio ${retry ? "text-gold-deep hover:bg-gold/10" : "text-vio hover:bg-vio/10"}`
    : `inline-flex min-h-9 w-28 items-center justify-center gap-1 whitespace-nowrap rounded-lg text-xs font-black transition-colors focus-visible:ring-2 focus-visible:ring-vio ${retry ? "bg-gold/10 text-gold-deep hover:bg-gold/20" : "bg-vio/10 text-vio hover:bg-vio hover:text-ink"}`;
  const iconSz = compact ? 12 : 14;
  const chipCls = compact ? "!px-1.5 !py-px !text-[9px]" : "";

  const inner = (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={retry ? `تلاش مجدد برای ${initialPart ? PARTS[initialPart].title : "تحلیل سئو"} · ${domain}` : initialPart ? `تحلیل ${PARTS[initialPart].title}` : `تحلیل سئو برای ${name || domain}`}
        className={btnClass}
        onClick={() => { if (run.isError) void run.refetch(); else if (!running) configure(); setOpen(true); }}>
        {running && status === "running" ? <Loader2 size={iconSz} className="animate-spin motion-reduce:animate-none" /> : retry ? <RotateCw size={iconSz} /> : <Gauge size={iconSz} />}
        {running && status === "queued" ? "در انتظار" : retry ? "تلاش مجدد" : initialPart ? "تحلیل" : "تحلیل سئو"}
      </button>
      {initialPart ? null : running ? <Chip tone="vio" className={chipCls}>{status === "queued" ? "در صف" : "در حال اجرا"}</Chip>
        : run.isError ? <Chip tone="gold" className={chipCls}>خطای اتصال</Chip>
        : retry ? <Chip tone="rose" className={chipCls}>{status === "failed" || start.isError ? "ناموفق" : "ناقص"}</Chip>
        : children}
      {open && (
        <SeoAnalysisDialog
          externalDone={externalDone} offpageScanBusy={offpageScanBusy} name={name} domain={domain}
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
  if (!compact) return inner;
  return (
    <div onClick={(e) => e.stopPropagation()} className="flex min-w-0 max-w-full flex-col items-start gap-0.5">
      {inner}
    </div>
  );
}
