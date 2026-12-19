import { pollOffpage, scanCards, type ScanFilter } from "./OffpageProgress";
import { discoverySourceRole, liveOffpageProgress, offpageScanEffectiveStatus, offpageSummary } from "@triboon/shared";
import { BatchDiscoveryActions } from "./BatchDiscoveryActions";
import { motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useNavigate, useSearchParams, Link } from "react-router";
import { BarChart3, ChevronDown, CircleAlert, Pencil, Bookmark, CalendarClock, Check, CheckCheck, Gauge, Globe, EyeOff, ListChecks, ListPlus, Loader2, Package, Radar, RefreshCw, Search, SlidersHorizontal, Undo2, Users, Wallet, X } from "lucide-react";
import { type DiscoveryMenuItem } from "./DiscoveryResultMenu";
import { UnpipelineModal } from "./UnpipelineModal";
import { PRIORITY_LABELS, stageById, isActivePipelineLead, faNum, requestInfoGap, requestDiscoveryHref, fmtShort, formatJalali, isoToJalali, aiCriteria, compareDiscoveryByRunRank, compareDiscoveryBySalesOpportunity, defaultScoringConfig, DISCOVERY_DEFAULT_QUERY_COUNT, DISCOVERY_MAX_QUERIES, DISCOVERY_RANK_LABELS, DISCOVERY_ORIGIN_FILTER_LABEL,
  DEFAULT_DISCOVERY_LIVE_GROUP_SCALES,
  DISCOVERY_ORIGIN_FILTER_HINT,
  breakdownSupportsLiveScoring,
  hasDiscoveryNeedEvidence,
  mergeDiscoveryRunIntoOverrides,
  squashKey,
  type DiscoveryActiveOwner,
  type DiscoveryAnalysisMode,
  type DiscoveryGoalId,
  type DiscoveryJobHistoryItem,
  type DiscoveryLandingDto,
  type DiscoveryLiveGroupScales,
  type DiscoveryRunFeedItem,
  type BarterOrg,
  type BreakdownItem,
  type CandidateOrigin,
  type JobCostDetail,
  type JobProgress,
  type CandidateDto,
  type CompanyProfileDto,
  type RequestDetailDto,
  type RequestItemDto,
  type ScoringOverrides,
  type SeoAnalysisReport,
  type SeoBrokenLinkCheckField,
  type SeoDiscoveryScores,
  type SeoFacts,
  type SeoOpenPageScoreField,
  type SmartSalesRecommendation,
  type SeoAnalysisPart,
  discoveryInlineStopSummary,
  discoveryStopNarrative,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { DISCOVERY_FEED_PREVIEW_RUNS } from "../lib/discovery-feed-preview";
import { useConfirm } from "./ConfirmDialog";
import { useApp } from "../lib/store";
import { NeedMoreInfo } from "./RequestExtras";
import { Chip, Combobox, PRIORITY_TONE, Drawer, EmptyHint, FormActions, HoverTip, ListSkeleton, Modal } from "./ui";
import { ScoringRunPanel, emptyOverrides, hasOverrides, useEffectiveConfig } from "./ScoringRunPanel";
import { PhraseEditor, type PhrasesCtl } from "./PhraseEditor";
import { RESULT_COUNT_DEFAULT, DiscoveryPlanModal, type BriefAnswerDto, type DiscoveryPlanDto, type ModelsPatch } from "./DiscoveryPlan";
import { sourceLabel } from "../lib/scoring";
import { readModelPrefs, writeModelPrefs, type ModelPrefs } from "../lib/modelPrefs";
import { syncQueryUsageToPhraseList } from "../lib/query-usage-display";
import { useCan, useMe } from "../lib/auth";
import { SerperCreditsPanel, type SerperUsageSummary } from "./SerperCreditsPanel";
import { DiscoveryStage, useDemoJob } from "./DiscoveryStage";
import { DiscoveryBulkSeoDialog, type BulkSeoTarget } from "./DiscoveryBulkSeoDialog";
import { bulkSeoAttentionHint } from "./analysisFeedback";
import {
  CompactResearchBanner,
  computePanelMetrics,
  DiscoverActionButton,
  DiscoveryKpiGrid,
  DiscoveryPanelDetails,
  DiscoveryRunStatus,
  QueryPhraseChips,
  fmtPanelJalaliDateTime,
  parseJobInstant,
  useJobElapsed,
} from "./WebDiscoveryPanel";
import { DiscoveryHistoryPanel } from "./DiscoveryHistoryPanel";
import { DiscoveryShortageModal } from "./DiscoveryShortageModal";
import { shouldAutoOpenShortageModal, type ShortageJobView } from "@triboon/shared";
import { SupplierIntelligenceProfile } from "./supplier-intelligence/SupplierIntelligenceProfile";
import { DiscoverySupplierCard } from "./DiscoverySupplierCard";
import { discoverySupplierRowHeaderClass } from "./discovery-supplier-row-grid";
import { computeDiscoveryLiveView, DiscoveryLiveScoringPanel, type LiveScoringCandidate } from "./DiscoveryLiveScoringPanel";

type WebCand = WebState["candidates"][number];
type AddedCand = WebState["added"][number];
type RejectedCand = WebState["rejected"][number];
type HiddenCand = NonNullable<WebState["hidden"]>[number];
type ListItem = { key: string; kind: "internal"; score: number; domain: string | null; c: CandidateDto; web?: WebCand } | { key: string; kind: "web"; score: number; domain: string | null; c: WebCand } | { key: string; kind: "added"; score: number; domain: string | null; c: AddedCand } | { key: string; kind: "rejected"; score: number; domain: string | null; c: RejectedCand } | { key: string; kind: "hidden"; score: number; domain: string | null; c: HiddenCand };

/** مرحلهٔ پایپ‌لاین فقط برای سرنخ باز (نه بایگانی، نه توافق/شکست) */
const webOf = (it: ListItem) => it.kind === "web" ? it.c : it.kind === "added" ? it.c.web : it.kind === "internal" ? it.web : undefined;
const pipelineStage = (it: ListItem): string | null => {
  const leadId = "leadId" in it.c ? it.c.leadId : null;
  const leadStage = "leadStage" in it.c ? it.c.leadStage : null;
  if (it.kind === "internal" || it.kind === "added" || it.kind === "hidden") {
    if (!isActivePipelineLead(leadId ?? null, leadStage ?? null)) return null;
    return stageById(leadStage!).title;
  }
  return null;
};
/** ردیف رد شده‌ای که با دکمهٔ «بازگردانی» به صف برمی‌گردد */
const isRejected = (it: ListItem) => it.kind === "rejected";
const isHiddenRow = (it: ListItem) => it.kind === "hidden";

/** کلیدهای hide/unhide برای API */
const hideKeyOf = (it: ListItem): string | null => {
  if (it.kind === "web") return `w:${it.c.id}`;
  if (it.kind === "rejected") return `r:${it.c.id}`;
  if (it.kind === "added") return `a:${it.c.id}`;
  if (it.kind === "internal") return `i:${it.c.supplierId}`;
  if (it.kind === "hidden") return it.c.hideKey ?? (it.c.domain ? `h:${it.c.domain}` : it.c.supplierId ? `h:supplier:${it.c.supplierId}` : null);
  return null;
};
const leadIdOf = (it: ListItem) => ("leadId" in it.c ? it.c.leadId ?? null : null);
const leadOwnerOf = (it: ListItem): string | null => {
  if (pipelineStage(it) == null) return null;
  if ("leadOwnerName" in it.c && it.c.leadOwnerName) return it.c.leadOwnerName;
  return null;
};
const supplierIdOf = (it: ListItem): string | null => {
  if (it.kind === "internal") return it.c.supplierId;
  if (it.kind === "added") return it.c.supplierId ?? null;
  return null;
};

type LeadBatchResult = { created: number; reactivated: number; fromDecide: number; skippedActive: number; skippedDnc: number };

/** پیام toast برای افزودن تکی/گروهی به پایپ‌لاین */
function formatPipelineAddToast(r: LeadBatchResult): { text: string; tone: "success" | "info" | "danger" } {
  const ok = r.created + r.reactivated + r.fromDecide;
  const parts: string[] = [];
  if (r.created) parts.push(`${faNum(r.created)} سرنخ جدید`);
  if (r.reactivated) parts.push(`${faNum(r.reactivated)} بازیابی شد`);
  if (r.fromDecide) parts.push(`${faNum(r.fromDecide)} از صف کشف`);
  const skip: string[] = [];
  if (r.skippedActive) skip.push(`${faNum(r.skippedActive)} از قبل فعال`);
  if (r.skippedDnc) skip.push(`${faNum(r.skippedDnc)} تماس نگیرید`);
  if (ok > 0) {
    let text = parts.join("؛ ");
    if (skip.length) text += ` (${skip.join("، ")})`;
    return { text, tone: "success" };
  }
  if (r.skippedDnc && !r.skippedActive) return { text: "به‌خاطر «تماس نگیرید» به پایپ‌لاین اضافه نشد", tone: "info" };
  if (r.skippedActive && !r.skippedDnc) return { text: "همهٔ موارد انتخاب‌شده از قبل در پایپ‌لاین فعال هستند", tone: "info" };
  if (skip.length) return { text: `موردی اضافه نشد (${skip.join("، ")})`, tone: "info" };
  return { text: "موردی اضافه نشد", tone: "info" };
}

function dedupeFeedByTitle(runs: DiscoveryRunFeedItem[]) {
  const seen = new Set<string>();
  const out: DiscoveryRunFeedItem[] = [];
  for (const run of runs) {
    const key = squashKey(run.title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(run);
  }
  return out;
}

/** همان الگوی ستون‌های «مدیریت نیازها» — بدون تیک و عملیات */
const DISCOVERY_FEED_COLS = "minmax(0,1fr) minmax(10.5rem,1.25fr) 4.75rem";

function DiscoveryFeedRow({ run, onOpen, dimmed }: { run: DiscoveryRunFeedItem; onOpen?: () => void; dimmed?: boolean }) {
  const d = parseJobInstant(run.at);
  const when = d ? fmtPanelJalaliDateTime(d) : "—";
  const who = run.startedByName ?? "سیستم";
  const rowCls = `group/row light-inset flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl p-3 text-start transition sm:px-4 md:grid md:[grid-template-columns:var(--cols)] ${onOpen ? "cursor-pointer hover:border-mint/30" : ""} ${dimmed ? "opacity-75" : ""}`;
  const inner = (
    <>
      <span className="min-w-[140px] flex-1 truncate text-[13px] font-extrabold text-navy-deep group-hover/row:underline md:min-w-0 md:flex-none">{run.title}</span>
      <time dateTime={run.at} className="hidden whitespace-nowrap text-[11px] font-bold tabular-nums text-mist md:block md:text-center">
        {when}
      </time>
      <span className="hidden truncate text-[11px] font-extrabold text-navy/85 md:block md:text-end">{who}</span>
      <p className="w-full text-[10.5px] font-bold leading-5 text-mist md:hidden">
        <time dateTime={run.at}>{when}</time>
        <span className="mx-1 text-navy/20" aria-hidden>·</span>
        <span className="font-extrabold text-navy/85">{who}</span>
      </p>
    </>
  );
  if (onOpen) {
    return (
      <button type="button" role="row" className={rowCls} onClick={() => onOpen()}>
        {inner}
      </button>
    );
  }
  return (
    <div role="row" className={rowCls}>
      {inner}
    </div>
  );
}

export default function Discovery({ lockedRequestId, stageDock = null, tools = null }: { lockedRequestId?: number; stageDock?: HTMLElement | null; tools?: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast, setOpenLead } = useApp();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [feedQ, setFeedQ] = useState("");
  // کلید هر ردیف: «i:<supplierId>» برای داخلی و «w:<candidateId>» برای نتیجهٔ وب
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const can = useCan();
  const canWork = can("pipeline.work");
  const [detail, setDetail] = useState<(ListItem & { initialTab?: "seo" }) | null>(null);
  const [originFilter, setOriginFilter] = useState<"all" | CandidateOrigin | "hidden">("all");
  const [jobFilter, setJobFilter] = useState<number | null>(null);
  const [historyReportJobId, setHistoryReportJobId] = useState<number | null>(null);
  const [sortMode, setSortMode] = useState<"default" | "sales_opportunity">("default");
  const [bulkSeoOpen, setBulkSeoOpen] = useState(false);

  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);

  // فقط نیازهای باز و در جریان کشف لازم دارند
  const requests = useQuery({ queryKey: ["requests", "picker", "active"], queryFn: () => api<RequestItemDto[]>("/requests?status=active&limit=500"), enabled: lockedRequestId == null });
  const urlRequestId = (() => { const p = params.get("request"); if (!p) return null; const n = Number(p); return n > 0 ? n : null; })();
  const explicitRequestId = lockedRequestId ?? urlRequestId;
  const prepareRequestId = useRef<number | null>(null);
  if (prepareRequestId.current == null && params.get("prepare") === "1" && explicitRequestId) prepareRequestId.current = explicitRequestId;
  useEffect(() => {
    if (params.get("prepare") !== "1") return;
    const next = new URLSearchParams(params);
    next.delete("prepare");
    setParams(next, { replace: true });
  }, [params, setParams]);
  const landing = useQuery({
    queryKey: ["discovery", "landing"],
    queryFn: () => api<DiscoveryLandingDto>("/discovery/landing"),
    enabled: explicitRequestId === null,
    staleTime: 0,
    refetchOnMount: "always",
    retry: 1,
  });
  const requestId = explicitRequestId ?? undefined;
  const showFeed = explicitRequestId === null;
  const showWorkspace = explicitRequestId !== null;
  const req = useQuery({ queryKey: ["requests", requestId], queryFn: () => api<RequestDetailDto>(`/requests/${requestId}`), enabled: !!requestId });
  // پروفایل امتیازدهی انتخاب‌شده (به یاد می‌ماند) و تغییرات فقط برای همین جست‌وجو
  const [profileId, setProfileIdState] = useState<number | null>(() => { try { return Number(localStorage.getItem("discovery.profile")) || null; } catch { return null; } });
  const setProfileId = (id: number) => { setProfileIdState(id); try { localStorage.setItem("discovery.profile", String(id)); } catch { /* ذخیره‌سازی در دسترس نیست */ } };
  const [overrides, setOverrides] = useState<ScoringOverrides>(emptyOverrides);
  const [livePanelOpen, setLivePanelOpen] = useState(false);
  const [liveScales, setLiveScales] = useState<DiscoveryLiveGroupScales>(() => ({ ...DEFAULT_DISCOVERY_LIVE_GROUP_SCALES }));
  const eff = useEffectiveConfig(profileId, overrides);
  const cands = useQuery({
    queryKey: ["requests", requestId, "candidates", debounced, eff.profile?.id, eff.profile?.version, JSON.stringify(overrides)],
    queryFn: () => api<CandidateDto[]>("/scoring/preview", { method: "POST", body: { requestId, config: eff.config, ...(debounced ? { q: debounced } : {}) } }),
    // نتیجهٔ قبلی فقط برای همان نیاز نگه داشته می‌شود؛ با تغییر نیاز، کارت‌های نیاز قبلی نمایش داده یا اضافه نمی‌شوند
    enabled: !!requestId && !!eff.config && originFilter !== "hidden",
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === requestId ? prev : undefined),
  });

  // صف نتایج «کشف از وب» همین‌جا خوانده می‌شود تا با تأمین‌کننده‌های داخلی در یک فهرست بیاید
  const [networkOnline, setNetworkOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  useEffect(() => {
    const up = () => {
      setNetworkOnline(true);
      if (requestId) void qc.invalidateQueries({ queryKey: ["discovery", requestId] });
    };
    const down = () => setNetworkOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, [requestId, qc]);
  const [scanFilter, setScanFilter] = useState<ScanFilter>(null);
  const lastFull = useRef(0);
  const web = useQuery({
    queryKey: ["discovery", requestId],
    queryFn: async () => {
      const prev = qc.getQueryData<WebState>(["discovery", requestId]);
      const rows = scanCards(prev);
      if (requestId && prev?.job?.status === "done" && Date.now() - lastFull.current < 30000
        && !qc.getQueryState(["discovery", requestId])?.isInvalidated
        && !rows.some(c => c.profile?.status === "pending") && offpageSummary(rows).pending.length) {
        return pollOffpage(requestId, prev);
      }
      const data = await api<WebState>(`/discovery/${requestId}`);
      lastFull.current = Date.now();
      return data;
    },
    enabled: !!requestId,
    refetchInterval: (query) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return false;
      const d = query.state.data;
      const fails = query.state.fetchFailureCount ?? 0;
      const backoff = 1 + Math.min(4, fails) * 0.35;
      if (d?.job?.status === "running" || d?.job?.status === "queued") return Math.round(1000 * backoff);
      if (scanCards(d).some((c) => {
        if (c.seoFacts?.authorityPending) return true;
        const s = offpageScanEffectiveStatus(c.seoFacts, c.seoSections) ?? c.seoFacts?.scan?.status;
        return s === "queued" || s === "running";
      })) return Math.round(3500 * backoff);
      if (d?.candidates.some((c) => c.profile?.status === "pending") || d?.added.some(c => c.web?.profile?.status === "pending")) return Math.round(2500 * backoff);
      if (d?.job?.status === "waiting_agent") return Math.round(5000 * backoff);
      return false;
    },
  });
  const lastReview = useRef<{ requestId: number; pending: number[] } | null>(null);
  useEffect(() => {
    if (!requestId || !web.data) return;
    const rows = scanCards(web.data);
    const summary = offpageSummary(rows);
    const prev = lastReview.current;
    lastReview.current = { requestId, pending: summary.pending };
    if (prev?.requestId !== requestId || !prev.pending.length) return;
    if (summary.pending.length) return;
    const observed = new Set(rows.filter(r => r.seoFacts?.scan).map(r => r.id));
    if (!prev.pending.every(id => observed.has(id))) return;
    if (summary.issues.length || summary.limited) toast(`${faNum(summary.processed)} سایت بررسی شد · ${faNum(summary.completed)} کامل · ${faNum(summary.limited)} با دادهٔ محدود · ${faNum(summary.issues.length)} نیازمند پیگیری`, "warning");
    else if (web.data.job?.status === "done") toast(`بررسی بک‌لینک و رپورتاژ ${faNum(summary.total)} سایت تکمیل شد.`, "success");
  }, [web.data, requestId, toast]);
  const scoredWeb = useMemo(() => [
    ...(web.data?.candidates ?? []),
    ...(web.data?.saved ?? []),
    ...(web.data?.added ?? []).flatMap(row => row.web ? [row.web] : []),
  ], [web.data?.candidates, web.data?.saved, web.data?.added]);
  const scoringPreviewCandidate = useMemo(() => {
    const cand = scoredWeb.find((c) => (c.breakdown?.filter((b) => !b.skipped && b.value != null).length ?? 0) >= 2);
    if (!cand) return null;
    return {
      name: cand.name,
      domain: cand.domain,
      source: cand.source,
      breakdown: cand.breakdown,
      seoAnalysis: cand.seoAnalysis,
      discoveryScores: cand.discoveryScores ?? null,
      seoFacts: cand.seoFacts,
    };
  }, [scoredWeb]);
  const liveScoringCandidates = useMemo((): LiveScoringCandidate[] => {
    return scoredWeb
      .filter((c) => breakdownSupportsLiveScoring(c.breakdown))
      .map((c) => ({
        id: c.id,
        name: c.name,
        domain: c.domain,
        source: c.source,
        breakdown: c.breakdown,
        seoAnalysis: c.seoAnalysis,
        discoveryScores: c.discoveryScores ?? null,
        seoFacts: c.seoFacts,
      }));
  }, [scoredWeb]);
  const liveView = useMemo(
    () => (livePanelOpen ? computeDiscoveryLiveView(eff.config, liveScoringCandidates, liveScales) : { scores: new Map(), reasons: new Map(), order: [] as number[] }),
    [livePanelOpen, eff.config, liveScoringCandidates, liveScales],
  );
  const liveRank = useMemo(() => {
    if (!livePanelOpen || !liveView.order.length) return null;
    return new Map(liveView.order.map((id, i) => [id, i]));
  }, [livePanelOpen, liveView.order]);
  const { items: allItems, displayCounts } = useMemo(() => {
    const have = new Set<string>();
    const needle = debounced.toLowerCase();
    const matchesSearch = (domain: string | null, name: string) => {
      if (!needle) return true;
      if (domain?.includes(needle)) return true;
      return name.toLowerCase().includes(needle);
    };
    const hiddenCount = web.data?.hidden?.length ?? 0;
    if (originFilter === "hidden") {
      const hiddenItems: ListItem[] = (web.data?.hidden ?? [])
        .filter((c) => matchesSearch(c.domain, c.name))
        .map((c) => ({
          key: c.hideKey ?? (c.domain ? `h:${c.domain}` : `h:supplier:${c.supplierId}`),
          kind: "hidden" as const,
          score: c.score,
          domain: c.domain,
          c,
        }));
      return {
        items: hiddenItems.sort((a, b) => b.score - a.score),
        displayCounts: { all: 0, thisRun: 0, priorRun: 0, internal: 0, hidden: hiddenCount },
      };
    }
    const hiddenSuppliers = new Set((web.data?.hidden ?? []).map((h) => h.supplierId).filter(Boolean) as string[]);
    const savedByDomain = new Map((web.data?.saved ?? []).map((c) => [c.domain, c]));
    // Removing stale CRM fallbacks must precede search and job filtering.
    const crmNames = new Map((cands.data ?? []).map(c => [c.domain, c.name]));
    const matchesWeb = (domain: string, name: string) =>
      matchesSearch(domain, name) || matchesSearch(domain, crmNames.get(domain) ?? "");
    const pending: ListItem[] = [];
    const pendingByDomain = new Map((web.data?.candidates ?? []).map(c => [c.domain, c]));
    for (const c of web.data?.candidates ?? []) {
      if (jobFilter != null && c.jobId !== jobFilter) continue;
      if (have.has(c.domain) || !matchesWeb(c.domain, c.name)) continue;
      if (!Object.keys(c.seoSections ?? {}).length && !hasDiscoveryNeedEvidence({ score: c.score, breakdown: c.breakdown, profile: c.profile, evidenceReview: c.evidenceReview })) continue;
      have.add(c.domain);
      pending.push({ key: `w:${c.id}`, kind: "web", score: c.score, domain: c.domain, c });
    }
    const addedWeb: ListItem[] = (web.data?.added ?? [])
      .filter(c => jobFilter == null || c.web?.jobId === jobFilter)
      .filter((c) => !have.has(c.domain) && matchesWeb(c.domain, c.name))
      .map((c) => {
        have.add(c.domain);
        const linked = c.web ?? savedByDomain.get(c.domain) ?? pendingByDomain.get(c.domain);
        return { key: `a:${c.id}`, kind: "added" as const, score: c.web?.score ?? c.score, domain: c.domain, c: { ...c, web: linked } };
      });
    const internalRows: ListItem[] = (cands.data ?? [])
      .filter((c) => jobFilter == null && !have.has(c.domain ?? "") && !hiddenSuppliers.has(c.supplierId) && matchesSearch(c.domain, c.name))
      .map((c) => {
        if (c.domain) have.add(c.domain);
        const parked = c.domain ? savedByDomain.get(c.domain) ?? pendingByDomain.get(c.domain) : undefined;
        if (c.domain) savedByDomain.delete(c.domain);
        return { key: `i:${c.supplierId}`, kind: "internal" as const, score: parked?.source === "internal+catalog" ? c.score : parked?.score ?? c.score, domain: c.domain, c, web: parked };
      });
    for (const c of savedByDomain.values()) {
      if (jobFilter != null && c.jobId !== jobFilter) continue;
      if (have.has(c.domain) || !matchesWeb(c.domain, c.name)) continue;
      have.add(c.domain);
      pending.push({ key: `w:${c.id}`, kind: "web", score: c.score, domain: c.domain, c });
    }
    const rejectedWeb: ListItem[] = (web.data?.rejected ?? [])
      .filter((c) => !have.has(c.domain) && matchesSearch(c.domain, c.name))
      .map((c) => ({ key: `r:${c.id}`, kind: "rejected" as const, score: c.score, domain: c.domain, c }));
    const countPending = (filter: "all" | CandidateOrigin) =>
      [...pending, ...addedWeb].filter(it => filter === "all" || webOf(it)?.origin === filter).length;
    const displayCounts = {
      all: countPending("all") + internalRows.length,
      thisRun: countPending("this_run_web"),
      priorRun: countPending("prior_run"),
      internal: countPending("internal") + internalRows.length,
      hidden: hiddenCount,
    };
    const phase2 = web.data?.features?.seoInsightsPhase2 === true;
    const matchOrigin = (o?: CandidateOrigin) => originFilter === "all" || o === originFilter;
    const visiblePending = pending.filter((it) => it.kind === "web" && matchOrigin(it.c.origin));
    const visibleInternal = originFilter === "all" || originFilter === "internal" ? internalRows : [];
    const listRankBy = sortMode === "sales_opportunity" ? "sales_opportunity" as const : "need_match" as const;
    const originOf = (it: ListItem) => (it.kind === "web" ? it.c.origin : it.kind === "internal" ? "internal" as const : undefined);
    const effectiveScore = (it: ListItem) => {
      const evidence = webOf(it);
      if (evidence && livePanelOpen) {
        const live = liveView.scores.get(evidence.id);
        if (live != null) return live;
      }
      return it.score;
    };
    const sourcePriority = (item: ListItem) => {
      if (item.kind !== "web") return 0;
      const role = discoverySourceRole(item.c.name, item.c.evidence);
      return role === "editorial" || role === "directory" ? 1 : 0;
    };
    const sortable = [...visiblePending, ...visibleInternal, ...addedWeb.filter(it => matchOrigin(webOf(it)?.origin))].sort((a, b) => {
      if (livePanelOpen && liveRank && sortMode === "default") {
        const ra = liveRank.get(webOf(a)?.id ?? -1);
        const rb = liveRank.get(webOf(b)?.id ?? -1);
        if (ra != null && rb != null && ra !== rb) return ra - rb;
        if (ra != null && rb == null) return -1;
        if (ra == null && rb != null) return 1;
      }
      const wrap = (it: ListItem) => ({
        kind: it.kind === "internal" ? "internal" as const : it.kind === "added" ? "added" as const : "web" as const,
        score: effectiveScore(it),
        origin: originOf(it),
        discoveryScores: webOf(it)?.discoveryScores ?? null,
      });
      if (sortMode === "sales_opportunity" && phase2) {
        const c = compareDiscoveryBySalesOpportunity(wrap(a), wrap(b));
        if (c !== 0) return c;
        const need = compareDiscoveryByRunRank(wrap(a), wrap(b), "need_match");
        if (need !== 0) return need;
        return effectiveScore(b) - effectiveScore(a);
      }
      if (sortMode === "default" && !livePanelOpen) {
        const priority = sourcePriority(a) - sourcePriority(b);
        if (priority) return priority;
        const c = compareDiscoveryByRunRank(wrap(a), wrap(b), listRankBy);
        if (c !== 0) return c;
      } else if (sortMode === "sales_opportunity") {
        const c = compareDiscoveryBySalesOpportunity(wrap(a), wrap(b));
        if (c !== 0) return c;
      }
      return effectiveScore(b) - effectiveScore(a);
    });
    const sortedRejected = [...rejectedWeb].sort((a, b) => effectiveScore(b) - effectiveScore(a));
    return { items: [...sortable, ...sortedRejected], displayCounts };
  }, [web.data?.job?.status, web.data?.candidates, web.data?.saved, web.data?.added, web.data?.rejected, web.data?.hidden, web.data?.features, web.data?.job?.extras, cands.data, debounced, originFilter, jobFilter, sortMode, eff.config?.discoveryRun, livePanelOpen, liveView.scores, liveRank]);

  // ردیف‌های اضافه‌شده به پایپ‌لاین قابل انتخاب نیستند
  const items = useMemo(() => {
    if (!scanFilter) return allItems;
    const ids = new Set(offpageSummary(scoredWeb)[scanFilter]);
    return allItems.filter(it => ids.has(webOf(it)?.id ?? -1));
  }, [allItems, scanFilter, scoredWeb]);
  useEffect(() => {
    if (scanFilter && web.data && !offpageSummary(scoredWeb)[scanFilter].length) setScanFilter(null);
  }, [scanFilter, scoredWeb, web.data]);
  const selectable = useMemo(() => {
    if (originFilter === "hidden") return items.filter(isHiddenRow);
    return items.filter((x) => !isHiddenRow(x) && pipelineStage(x) === null && !isRejected(x));
  }, [items, originFilter]);
  const bulkSeoTargets = useMemo((): BulkSeoTarget[] => {
    const pool = picked.size > 0 ? items.filter(it => picked.has(it.key)) : selectable;
    const out: BulkSeoTarget[] = [];
    for (const it of pool) {
      if (it.kind !== "web" && it.kind !== "internal") continue;
      const c = webOf(it);
      if (!c || c.id <= 0 || c.seoFacts?.authorityPending) continue;
      const hint = bulkSeoAttentionHint({ seoSections: c.seoSections, seoFacts: c.seoFacts });
      if (!hint) continue;
      out.push({ id: c.id, name: c.name, domain: c.domain ?? "", hint });
    }
    return out;
  }, [items, picked, selectable]);
  const bulkSeoScopeLabel = picked.size > 0 ? "سایت‌های انتخاب‌شده" : "همهٔ سایت‌های فهرست";
  const addedCount = originFilter === "hidden" ? 0 : items.filter((x) => pipelineStage(x) !== null).length;
  const rejectedCount = originFilter === "hidden" ? 0 : items.filter(isRejected).length;
  const hiddenCount = web.data?.hidden?.length ?? 0;

  // با تغییر نیاز، همه‌چیز مربوط به نیاز قبلی ریست می‌شود
  useEffect(() => {
    setPicked(new Set());
    setDetail(null);
    setQ("");
    setOverrides(emptyOverrides);
    setOriginFilter("all");
    setJobFilter(null);
    setScanFilter(null);
    setSortMode("default");
    setLiveScales({ ...DEFAULT_DISCOVERY_LIVE_GROUP_SCALES });
    setLivePanelOpen(false);
  }, [requestId]);
  const lastCompleted = useRef<string>("");
  const latestJob = web.data?.job;
  useEffect(() => {
    if (!requestId || latestJob?.status !== "done" || !displayCounts.all || web.isFetching) return;
    const token = requestId + "/" + latestJob.id;
    if (lastCompleted.current === token || params.has("candidate") || jobFilter || debounced || picked.size) return;
    lastCompleted.current = token;
    if (!displayCounts.thisRun && originFilter === "this_run_web") setOriginFilter("all");
    else if (displayCounts.thisRun && displayCounts.priorRun && originFilter === "all") setOriginFilter("this_run_web");
  }, [requestId, latestJob, web.isFetching, displayCounts, params, jobFilter, debounced, picked, originFilter]);

  useEffect(() => {
    const candidateId = Number(params.get("candidate"));
    if (!candidateId || !requestId || !web.data || web.isFetching) return;
    const c = web.data.added.find(row => row.web?.id === candidateId);
    if (c) {
      setDetail({ key: `a:${c.id}`, kind: "added", score: c.score, domain: c.domain, c });
      setQ(c.domain);
      setJobFilter(null);
      setOriginFilter("all");
    } else toast("کارت این تأمین‌کننده در نتایج قابل نمایش نیست", "info");
    const next = new URLSearchParams(params);
    next.delete("candidate");
    setParams(next, { replace: true });
  }, [params, requestId, web.data, web.isFetching, setParams, toast]);
  // انتخاب‌هایی که دیگر در فهرست دیده نمی‌شوند (جست‌وجو/حداقل امتیاز) از انتخاب خارج می‌شوند
  useEffect(() => {
    if (cands.isPlaceholderData || web.isPending) return;
    const visible = new Set(items.map((x) => x.key));
    setPicked((s) => (s.size && [...s].some((k) => !visible.has(k)) ? new Set([...s].filter((k) => visible.has(k))) : s));
  }, [items, cands.isPlaceholderData, web.isPending]);

  const bulkSeo = useMutation({
    mutationFn: (body: { parts: SeoAnalysisPart[]; retryOffpageFailed: boolean; candidateIds: number[] }) => {
      if (!requestId) throw new Error("نیاز مشخص نیست");
      return api<{ started: number; total: number }>(`/discovery/${requestId}/seo-analysis/batch`, {
        method: "POST",
        body: { candidateIds: body.candidateIds, parts: body.parts, retryOffpageFailed: body.retryOffpageFailed },
      });
    },
    onSuccess: (r) => {
      toast(`تحلیل سئو برای ${faNum(r.started)} از ${faNum(r.total)} سایت در صف قرار گرفت`, "success");
      void qc.invalidateQueries({ queryKey: ["discovery", requestId] });
      setBulkSeoOpen(false);
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "شروع تحلیل گروهی ناموفق بود", "danger"),
  });

  const confirm = useConfirm();
  const [unpipeLeadId, setUnpipeLeadId] = useState<string | null>(null);
  const done = () => { for (const k of ["requests", "leads", "dashboard", "discovery", "calls"]) qc.invalidateQueries({ queryKey: [k] }); };
  const askUnpipe = (leadId: string | null | undefined) => { if (leadId) setUnpipeLeadId(leadId); };
  // افزودن به پایپ‌لاین: pending وب → decide؛ داخلی و تأییدشدهٔ خارج‌شده → /requests/:id/leads (بازیابی با ensureActiveLead)
  const approve = useMutation({
    mutationFn: async (keys: string[]) => {
      const discovery = qc.getQueryData<WebState>(["discovery", requestId]);
      const addedById = new Map((discovery?.added ?? []).map((a) => [a.id, a]));
      const internal = keys.filter((k) => k.startsWith("i:")).map((k) => k.slice(2));
      const repipeline = keys.filter((k) => k.startsWith("a:")).map((k) => addedById.get(k.slice(2))?.supplierId).filter((x): x is string => !!x);
      const supplierIds = [...new Set([...internal, ...repipeline])];
      const webIds = keys.filter((k) => k.startsWith("w:")).map((k) => Number(k.slice(2)));
      const batch: LeadBatchResult = { created: 0, reactivated: 0, fromDecide: 0, skippedActive: 0, skippedDnc: 0 };
      if (supplierIds.length) {
        const r = await api<{ added: number; created?: number; reactivated: number; skippedActive?: number; skippedDnc?: number }>(`/requests/${requestId}/leads`, { method: "POST", body: { supplierIds } });
        batch.created += r.created ?? Math.max(0, r.added - r.reactivated);
        batch.reactivated += r.reactivated;
        batch.skippedActive += r.skippedActive ?? 0;
        batch.skippedDnc += r.skippedDnc ?? 0;
      }
      for (let i = 0; i < webIds.length; i += 100) {
        const r = await api<{ leadsCreated: number; skippedDnc?: number }>("/discovery/decide", { method: "POST", body: { ids: webIds.slice(i, i + 100), action: "approve" } });
        batch.fromDecide += r.leadsCreated;
        batch.skippedDnc += r.skippedDnc ?? 0;
      }
      return { batch, keys };
    },
    onSuccess: (r) => {
      done();
      setPicked((s) => new Set([...s].filter((k) => !r.keys.includes(k)))); setDetail(null);
      const msg = formatPipelineAddToast(r.batch);
      toast(msg.text, msg.tone);
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "افزودن انجام نشد", "danger"),
  });
  const reject = useMutation({
    mutationFn: async (ids: number[]) => { for (let i = 0; i < ids.length; i += 100) await api("/discovery/decide", { method: "POST", body: { ids: ids.slice(i, i + 100), action: "reject" } }); return ids; },
    onSuccess: (ids) => { done(); setPicked((s) => new Set([...s].filter((k) => !ids.includes(Number(k.slice(2)))))); setDetail(null); toast(`${faNum(ids.length)} مورد رد شد؛ ته فهرست با برچسب «ردشده» می‌ماند و می‌شود برشان گرداند`, "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const restore = useMutation({
    mutationFn: (ids: number[]) => api<{ restored: number }>("/discovery/restore", { method: "POST", body: { ids } }),
    onSuccess: (r) => { done(); toast(`${faNum(r.restored)} مورد به فهرست برگشت`, "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "بازگردانی نشد", "danger"),
  });
  const hideResults = useMutation({
    mutationFn: (keys: string[]) => api<{ hidden: number }>(`/discovery/${requestId}/hide`, { method: "POST", body: { keys } }),
    onSuccess: (r, keys) => {
      done();
      setPicked((s) => new Set([...s].filter((k) => !keys.includes(k))));
      setDetail(null);
      toast(r.hidden ? `${faNum(r.hidden)} مورد از نتایج کشف حذف شد؛ سرنخ و سوابق دست‌نخورده می‌مانند` : "قبلاً حذف شده بود", r.hidden ? "success" : "info");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "حذف از نتایج انجام نشد", "danger"),
  });
  const unhideResults = useMutation({
    mutationFn: (keys: string[]) => api<{ restored: number }>(`/discovery/${requestId}/unhide`, { method: "POST", body: { keys } }),
    onSuccess: (r, keys) => {
      done();
      setPicked((s) => new Set([...s].filter((k) => !keys.includes(k))));
      toast(r.restored ? `${faNum(r.restored)} مورد به نتایج برگشت` : "موردی بازگردانی نشد", r.restored ? "success" : "info");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "بازگردانی نشد", "danger"),
  });
  const askHideMany = async (rows: ListItem[]) => {
    const keys = rows.map(hideKeyOf).filter((k): k is string => !!k);
    if (!keys.length) return;
    const inPipe = rows.some((it) => pipelineStage(it) !== null);
    const title = keys.length === 1 ? "حذف از نتایج کشف؟" : `${faNum(keys.length)} مورد از نتایج حذف شود؟`;
  const message = inPipe
      ? "این تأمین‌کننده همچنان در پایپ‌لاین فعال می‌ماند؛ فقط از فهرست نتایج همین نیاز پنهان می‌شود و در کشف مجدد پیشنهاد نمی‌شود."
      : "از فهرست نتایج همین نیاز پنهان می‌شود؛ سرنخ، تأمین‌کننده و سوابق دست‌نخورده می‌مانند.";
    if (await confirm.yes({ title, message, confirmLabel: "حذف از نتایج", danger: true })) hideResults.mutate(keys);
  };
  const save = useMutation({
    mutationFn: async (ids: number[]) => { let n = 0; for (let i = 0; i < ids.length; i += 100) n += (await api<{ saved: number }>("/discovery/save", { method: "POST", body: { ids: ids.slice(i, i + 100) } })).saved; return { n, ids }; },
    onSuccess: ({ n, ids }) => { done(); qc.invalidateQueries({ queryKey: ["suppliers"] }); setPicked((s) => new Set([...s].filter((k) => !ids.includes(Number(k.slice(2)))))); setDetail(null); toast(n ? `${faNum(n)} فروشگاه به تأمین‌کننده‌ها اضافه شد؛ برای نیازهای دیگر هم پیشنهاد می‌شود` : "موردی ذخیره نشد", n ? "success" : "info"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
  });
  const askReject = async (ids: number[]) => {
    if (await confirm.yes({ title: `${faNum(ids.length)} فروشگاه رد شود؟`, message: "برای این نیاز دوباره پیشنهاد نمی‌شوند.", confirmLabel: "بله، رد شود", danger: true })) reject.mutate(ids);
  };
  const askRestoreReject = async (it: ListItem) => {
    if (it.kind !== "rejected") return;
    const label = it.c.name?.trim() || it.domain || "این تأمین‌کننده";
    if (!await confirm.yes({
      title: "بازگردانی از رد؟",
      message: (
        <>
          <p>
            <span className="font-extrabold text-navy-deep">{label}</span>
            {it.domain ? (
              <> · <bdi dir="ltr" className="text-vio">{it.domain}</bdi></>
            ) : null}
          </p>
          <p className="mt-2 text-mist">
            این مورد به‌عنوان عدم تناسب برای همین نیاز رد شده بود. با بازگردانی دوباره در فهرست پیشنهادها دیده می‌شود و می‌توانید جزئیات را ببینید یا به پایپ‌لاین اضافه کنید.
          </p>
        </>
      ),
      confirmLabel: "بازگردانی به فهرست",
    })) return;
    restore.mutate([it.c.id]);
  };
  const rescore = useMutation({
    mutationFn: () => api<{ rescored: number; hidden: number; profile: string }>(`/discovery/${requestId}/rescore`, { method: "POST", body: { profileId: eff.profile?.id ?? null, refreshAi: false, ...(hasOverrides(overrides) ? { overrides } : {}) } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["discovery", requestId] }); toast(`${faNum(r.rescored)} نتیجهٔ وب با «${r.profile}» دوباره امتیاز گرفت${r.hidden ? ` · ${faNum(r.hidden)} مورد زیر حد یا رد‌شده` : ""}`, "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "امتیازدهی دوباره انجام نشد", "danger"),
  });
  const askRescore = async () => {
    if (rescore.isPending) return;
    const cfg = eff.config ?? defaultScoringConfig();
    const hasAi = aiCriteria(cfg).length > 0;
    const hasSeo = cfg.criteria.some((c) => c.enabled && c.kind === "seo_activity");
    const pending = web.data?.candidates ?? [];
    const missingAi = hasAi ? pending.filter((c) => {
      const row = c.dataSources?.find((d) => d.id === "ai_scoring");
      return row ? !row.present : true;
    }).length : 0;
    const aiDataIncomplete = hasAi && pending.length > 0 && pending.some((c) => !c.dataSources?.length);
    const mayCharge = hasAi || hasSeo;
    const message = (
      <div className="space-y-2">
        <p>نتایج وب با پروفایل و تنظیم فعلی دوباره امتیازدهی می‌شوند؛ جست‌وجوی تازه در منبع‌های کشف (ترب، گوگل و …) انجام نمی‌شود.</p>
        {hasAi && (
          <p>
            پروفایل فعلی معیار <b>هوشمند</b> دارد؛ برای کاندیدهایی که هنوز پاسخ مدل ندارند از <b>اعتبار هوش مصنوعی</b> مصرف می‌شود یا ممکن است مصرف شود.
            {missingAi > 0 ? <> بر اساس دادهٔ فعلی: <b>{faNum(missingAi)}</b> مورد بدون پاسخ مدل.</> : pending.length ? " هنوز هیچ کاندیدی مشخص بدون پاسخ مدل گزارش نشده؛ با این حال احتمال مصرف را در نظر بگیرید." : null}
            {aiDataIncomplete ? " برای بعضی نتایج وضعیت پاسخ مدل کامل نیست؛ ممکن است فراخوانی مدل انجام شود." : null}
          </p>
        )}
        {hasSeo && (
          <p>
            معیار <b>بک‌لینک/رپورتاژ</b> فقط برای کاندیدهای <b>بدون نتیجهٔ ذخیره‌شده</b> دوباره بررسی می‌شود (پس از تأیید شما). کشف تازه برای همان فروشگاه در همین نیاز، وقتی در صف است، خودکار تکمیل نمی‌کند — ممکن است از <b>اعتبار جست‌وجو</b> مصرف شود.
          </p>
        )}
        {mayCharge && (
          <p className="rounded-lg bg-gold/12 px-2.5 py-2 text-[11.5px] leading-6 text-gold-deep">
            این عملیات ممکن است از اعتبار هوش مصنوعی{hasAi && hasSeo ? " و سرویس جست‌وجو" : hasSeo ? " سرویس جست‌وجو" : ""} استفاده کند؛ برآورد دلاری جداگانه در دسترس نیست.
          </p>
        )}
        {!mayCharge && (
          <p>در پروفایل فعلی معیار هوشمند و سئو فعال نیست؛ معمولاً هزینهٔ جداگانهٔ هوش مصنوعی یا جست‌وجو ندارید (فقط امتیاز با دادهٔ موجود).</p>
        )}
      </div>
    );
    if (await confirm.yes({ title: "امتیازدهی دوباره تأمین‌کنندگان", message, confirmLabel: "تأیید و امتیازدهی دوباره" })) rescore.mutate();
  };

  // «در پایپ‌لاین» → صفحهٔ پایپ‌لاین همین نیاز و کارت همان تأمین‌کننده باز می‌شود
  const openLeadDetail = (leadId: string | null | undefined) => { if (leadId) setOpenLead(leadId); };
  const openInPipeline = (leadId: string | null | undefined) => { navigate(`/pipeline?request=${requestId}`); if (leadId) setOpenLead(leadId); };
  const toggle = (key: string) => setPicked((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  // Keep the open profile in sync with research, SEO and scoring updates.
  const previousWeb = detail && webOf(detail);
  const currentWeb = previousWeb
    ? scoredWeb.find(c => c.id === previousWeb.id) ?? previousWeb
    : detail?.domain ? scoredWeb.find(c => c.domain === detail.domain) : undefined;
  const r = req.data;
  const canManageResults = !!r?.canEdit;

  const needOptions = useMemo(() => {
    const base = [...(requests.data ?? []), ...(r && !requests.data?.some((x) => x.id === r.id) ? [r] : [])];
    base.sort((a, b) => {
      const ad = a.discovery?.discoveryCompleted || a.discovery?.discoveryRunning ? 1 : 0;
      const bd = b.discovery?.discoveryCompleted || b.discovery?.discoveryRunning ? 1 : 0;
      if (bd !== ad) return bd - ad;
      return a.title.localeCompare(b.title, "fa");
    });
    return base.map((x) => ({ value: String(x.id), label: x.title }));
  }, [requests.data, r]);

  if (lockedRequestId == null && requests.isPending) {
    return (
      <motion.div className="flex justify-center py-16" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <Loader2 size={28} className="animate-spin text-mist" aria-label="در حال بارگذاری" />
      </motion.div>
    );
  }

  if (lockedRequestId == null && requests.data?.length === 0) {
    return (
      <div className="space-y-3 text-center">
        <EmptyHint icon={<Radar size={22} />} text="نیاز باز یا در جریانی برای کشف نیست؛ اول یک نیاز ثبت کنید." />
        <Link to="/request#new" className="btn-triboon px-5 py-2.5 text-[12.5px]">ثبت نیاز جدید</Link>
      </div>
    );
  }

  if (showFeed) {
    const pick = (v: string) => { const n = Number(v); if (n > 0) navigate(requestDiscoveryHref(n)); };
    const forcePreview = import.meta.env.DEV && params.get("feedDemo") === "1";
    const previewFeed =
      forcePreview
      || (import.meta.env.DEV && (landing.isError || (!landing.isPending && !landing.isError && (landing.data?.runs?.length ?? 0) === 0)));
    const runs = dedupeFeedByTitle(previewFeed ? DISCOVERY_FEED_PREVIEW_RUNS : (landing.data?.runs ?? []));
    const qNorm = feedQ.trim().toLowerCase();
    const filteredRuns = qNorm
      ? runs.filter((run) => {
          const hay = `${run.title} ${run.startedByName ?? ""}`.toLowerCase();
          return hay.includes(qNorm);
        })
      : runs;
    return (
      <motion.section
        className="glass w-full rounded-3xl p-4 sm:p-6"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        aria-labelledby="discovery-feed-title"
      >
        <header className="flex flex-wrap items-center gap-3">
          <h2 id="discovery-feed-title" className="flex items-center gap-2 text-[16px] font-black text-navy-deep">
            <Radar size={17} className="text-vio" aria-hidden />
            کشف تأمین‌کننده
            {runs.length > 0 && <span className="text-[12px] font-bold text-mist">({faNum(filteredRuns.length)})</span>}
          </h2>
        </header>

        <div className="relative mt-4 min-w-[200px]">
          <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist" aria-hidden />
          <input
            value={feedQ}
            onChange={(e) => setFeedQ(e.target.value)}
            placeholder="جست‌وجوی عنوان نیاز یا نام کشف‌کننده"
            aria-label="جستجو در کشف‌ها"
            className="field w-full rounded-full! py-2.5! pr-10! text-[12.5px]"
          />
        </div>

        <div className={`mt-4 space-y-2 transition-opacity ${landing.isFetching ? "opacity-70" : ""}`}>
          {landing.isPending && !previewFeed ? (
            <ListSkeleton rows={6} />
          ) : (
            <>
              {previewFeed && (
                <p className="text-[11px] font-bold text-gold-deep">
                  نمایش نمونه (دادهٔ آزمایشی — برای دادهٔ واقعی API را درست کنید یا <span className="text-mist">feedDemo=0</span>)
                </p>
              )}
              {filteredRuns.length > 0 ? (
                <div
                  className="group/tbl space-y-2"
                  role="table"
                  style={{ "--cols": DISCOVERY_FEED_COLS } as React.CSSProperties}
                >
                  <div
                    className="hidden items-center gap-x-3 px-3 text-[10.5px] font-black text-mist sm:px-4 md:grid md:[grid-template-columns:var(--cols)]"
                    role="row"
                  >
                    <span role="columnheader">نام نیاز</span>
                    <span role="columnheader" className="text-center">تاریخ</span>
                    <span role="columnheader" className="text-end">کشف‌کننده</span>
                  </div>
                  {filteredRuns.map((run) => (
                    <DiscoveryFeedRow
                      key={run.jobId}
                      run={run}
                      onOpen={() => (run.requestId > 0 ? pick(String(run.requestId)) : undefined)}
                      dimmed={previewFeed && run.requestId <= 0}
                    />
                  ))}
                </div>
              ) : runs.length === 0 ? (
                <div className="space-y-3 py-6 text-center text-[12px] font-bold leading-7 text-mist">
                  هنوز اجرای کشفی ثبت نشده.
                  {" "}
                  <Link to="/request" className="text-vio hover:underline">نیاز</Link>
                  {" "}
                  باز کنید و «شروع کشف» بزنید، یا
                  {" "}
                  <Link to="/request#new" className="text-vio hover:underline">نیاز جدید</Link>
                  {" "}
                  ثبت کنید.
                </div>
              ) : (
                <EmptyHint icon={<Radar size={20} />} text="با این جستجو کشفی پیدا نشد." />
              )}
            </>
          )}
        </div>
      </motion.section>
    );
  }

  return (
    <div className="space-y-4">
      <section className="glass rounded-2xl px-3 py-1.5 sm:px-3.5">
        <div className={`flex items-center gap-1.5 ${tools ? "flex-nowrap" : "flex-wrap sm:gap-2.5"}`}>
          {tools}
          {(() => {
            const pick = (v: string) => { const n = Number(v); if (n > 0) navigate(requestDiscoveryHref(n)); };
            const fixed = lockedRequestId != null || (!!params.get("request") && !!r);
            return (
              <>
                {lockedRequestId != null ? null : fixed ? (
                  <div className="flex min-w-0 items-center gap-2">
                    <Link to="/request" className="shrink-0 text-[10px] font-black text-vio hover:underline">فهرست نیازها</Link>
                    <h2 className="min-w-0 truncate text-[15px] font-black text-navy-deep sm:text-[15.5px]">{r!.title}</h2>
                  </div>
                ) : (
                  <div className="min-w-[220px] max-w-xs flex-1">
                    <Combobox value={String(requestId ?? "")} ariaLabel="نیاز" placeholder="انتخاب نیاز" onChange={pick} options={needOptions} />
                  </div>
                )}
                {showWorkspace && (
                  <div className={`ms-auto flex items-center gap-1.5 ${tools ? "min-w-0" : "w-full sm:w-auto"}`}>
                    <div className={`relative min-w-0 ${tools ? "w-44 sm:w-56" : "flex-1 sm:w-64 sm:flex-none"}`}>
                      <Search size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-mist/60" />
                      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در نتایج (نام یا دامنه)…" aria-label="جست‌وجو در نتایج" className="field rounded-full! py-1.5! pr-9! text-[11.5px]" />
                    </div>
                    {liveScoringCandidates.length === 0 && (
                      <ScoringRunPanel profileId={profileId} onProfile={setProfileId} overrides={overrides} onOverrides={setOverrides} requestTitle={r?.title} previewCandidate={scoringPreviewCandidate} scoringEngineV3={web.data?.features?.scoringEngineV3} />
                    )}
                  </div>
                )}
              </>
            );
          })()}
        </div>
        {showWorkspace && lockedRequestId == null && r && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-navy/6 pt-2 text-[10.5px] font-bold text-mist">
            {r.organization && <Chip tone="navy">{r.organization}</Chip>}
            {r.products.filter((p) => p.name !== r.title).map((p) => <Chip key={p.id} tone="mist">{p.name}</Chip>)}
            {r.category && <Chip tone="sky">{r.category}</Chip>}
            {r.priority && r.priority !== "medium" && <Chip tone={PRIORITY_TONE[r.priority]}>اولویت {PRIORITY_LABELS[r.priority]}</Chip>}
            {r.quantity && <span className="inline-flex items-center gap-1.5"><Package size={13} />{r.quantity}</span>}
            {r.estimatedValue ? <span className="inline-flex items-center gap-1.5"><Wallet size={13} />{fmtShort(r.estimatedValue)}</span> : null}
            {r.dueDate && <span className="inline-flex items-center gap-1.5"><CalendarClock size={13} />تحویل تا {faNum(formatJalali(isoToJalali(r.dueDate)))}</span>}
            {r.leads.total > 0 && <span className="inline-flex items-center gap-1.5"><Users size={13} />{faNum(r.leads.total)} سرنخ ({faNum(r.leads.active)} فعال{r.leads.won > 0 && `، ${faNum(r.leads.won)} توافق`})</span>}
          </div>
        )}
      </section>

      {showWorkspace && req.data && !req.data.products.length && !req.data.categoryId && !requestInfoGap(req.data).low && (
        <p className="text-[11px] font-bold leading-6 text-mist"><b className="block text-gold-deep">این نیاز محصول ندارد؛ پیشنهادها فقط از روی سابقهٔ تماس و توافق‌اند و ممکن است بی‌ربط باشند. برای نتیجهٔ دقیق‌تر محصول را مشخص کنید یا جست‌وجو کنید.</b></p>
      )}

      {showWorkspace && req.data?.archivedAt && <p className="rounded-xl bg-surface px-3 py-2 text-[11.5px] font-bold text-mist">این نیاز آرشیو شده است؛ برای کشف و افزودن سرنخ ابتدا از آرشیو درش بیاورید.</p>}
      {showWorkspace && req.data && !req.data.archivedAt && <NeedMoreInfo r={req.data} />}

      {showWorkspace && requestId && (
        <>
          {!networkOnline && (
            <p role="status" className="rounded-2xl border border-gold/30 bg-gold/10 px-4 py-2.5 text-[11px] font-bold leading-6 text-gold-deep">
              اتصال اینترنت قطع است؛ آخرین وضعیت کشف روی صفحه باقی می‌ماند. با وصل شدن دوباره، به‌روزرسانی ادامه می‌یابد.
            </p>
          )}
          <WebDiscovery
            key={requestId}
            requestId={requestId}
            stageDock={stageDock}
            autoPrepare={prepareRequestId.current === requestId}
            profileId={eff.profile?.id ?? null}
            overrides={overrides}
            q={web}
            jobHistory={web.data?.jobHistory ?? []}
            activeOwners={web.data?.activeOwners ?? []}
            selectedJobId={jobFilter}
            onSelectJob={setJobFilter}
            onOpenReport={setHistoryReportJobId}
            historyReportJobId={historyReportJobId}
            onHistoryReportConsumed={() => setHistoryReportJobId(null)}
            onScrollToResults={() => document.getElementById("discovery-results")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          />
        </>
      )}

      {/* فهرست واحد: تأمین‌کنندهٔ داخلی و نتیجهٔ کشف از وب با یک کارت و یک دکمهٔ «افزودن به پایپ‌لاین» */}
      <div id="discovery-results" className="scroll-mt-24" />
      {scanFilter && <button className="rounded-full bg-vio/10 px-3 py-1 text-xs font-bold text-vio" onClick={() => setScanFilter(null)}>
        {scanFilter === "pending" ? "در انتظار تکمیل" : "نیازمند بررسی"} · {faNum(items.length)} مورد × حذف فیلتر
      </button>}
      {showWorkspace && ((web.isPending && !items.length) ? <ListSkeleton rows={4} /> : items.length === 0 && !web.data ? (
        <EmptyHint icon={<Radar size={22} />} text={debounced ? "با این جست‌وجو چیزی پیدا نشد." : "هنوز کشفی انجام نشده؛ «شروع کشف» را بزنید تا تأمین‌کننده‌های قبلی و فروشگاه‌های وب پیشنهاد شوند."} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] font-extrabold text-mist">
            <HoverTip text={picked.size === selectable.length ? "لغو انتخاب همه" : "انتخاب همه"}>
              <button type="button" aria-label="انتخاب همه" onClick={() => setPicked(picked.size === selectable.length ? new Set() : new Set(selectable.map((x) => x.key)))} className="grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:text-navy"><CheckCheck size={15} /></button>
            </HoverTip>
            <span>
              {originFilter === "hidden"
                ? `${faNum(items.length)} حذف‌شده از نتایج`
                : `${faNum(items.length)} پیشنهاد${jobFilter != null ? ` (اجرای #${faNum(jobFilter)})` : ""}${addedCount > 0 ? ` · ${faNum(addedCount)} در پایپ‌لاین` : ""}${rejectedCount > 0 ? ` · ${faNum(rejectedCount)} ردشده` : ""}${hiddenCount > 0 ? ` · ${faNum(hiddenCount)} پنهان` : ""}`}
            </span>
            {web.data && (
              <span className="flex flex-wrap gap-1">
                {originFilter !== "hidden" && (["all", "this_run_web", "prior_run", "internal"] as const).map((k) => {
                  const btn = (
                    <button key={k} type="button" onClick={() => setOriginFilter(k === "all" ? "all" : k)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-black transition ${originFilter === k || (k === "all" && originFilter === "all") ? "bg-vio text-ink" : "bg-surface text-mist hover:text-navy"}`}>
                      {k === "all" ? `همه (${faNum(displayCounts.all)})` : `${DISCOVERY_ORIGIN_FILTER_LABEL[k]} (${faNum(k === "this_run_web" ? displayCounts.thisRun : k === "prior_run" ? displayCounts.priorRun : displayCounts.internal)})`}
                    </button>
                  );
                  return k === "internal" ? (
                    <HoverTip key={k} text={DISCOVERY_ORIGIN_FILTER_HINT.internal} side="top" arrow>
                      {btn}
                    </HoverTip>
                  ) : btn;
                })}
                {(hiddenCount > 0 || originFilter === "hidden") && (
                  <button type="button" onClick={() => setOriginFilter(originFilter === "hidden" ? "all" : "hidden")}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-black transition ${originFilter === "hidden" ? "bg-vio text-ink" : "bg-surface text-mist hover:text-navy"}`}>
                    حذف‌شده‌ها ({faNum(hiddenCount)})
                  </button>
                )}
                {(eff.config?.discoveryRun?.goalLabel || web.data.job?.extras?.discoveryRun?.goalLabel) && (
                  <span className="rounded-full bg-mint/15 px-2 py-0.5 text-[10px] font-black text-mint-deep" title={DISCOVERY_RANK_LABELS[(eff.config?.discoveryRun?.rankBy ?? web.data.job?.extras?.discoveryRun?.rankBy) as keyof typeof DISCOVERY_RANK_LABELS] ?? ""}>
                    {eff.config?.discoveryRun?.goalLabel ?? web.data.job?.extras?.discoveryRun?.goalLabel}
                  </span>
                )}
                {web.data.features?.seoInsightsPhase2 && originFilter !== "hidden" && (
                  <button type="button" onClick={() => setSortMode(sortMode === "sales_opportunity" ? "default" : "sales_opportunity")}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-black transition ${sortMode === "sales_opportunity" ? "bg-vio text-ink" : "bg-surface text-mist hover:text-navy"}`}>
                    {sortMode === "sales_opportunity" ? "فرصت فروش" : "تطابق نیاز"}
                  </button>
                )}
              </span>
            )}
            {((web.data?.candidates.length ?? 0) > 0 || liveScoringCandidates.length > 0) && (
              <span className="ms-auto inline-flex shrink-0 items-center gap-2">
                {(web.data?.candidates.length ?? 0) > 0 && (
                  <button
                    type="button"
                    aria-label="تحلیل سئوی گروهی برای سایت‌های فهرست"
                    title="تحلیل سئوی گروهی — خارجی، داخلی یا تکنیکال برای همهٔ سطرهای نمایان"
                    onClick={() => setBulkSeoOpen(true)}
                    disabled={!bulkSeoTargets.length || bulkSeo.isPending}
                    className="inline-flex h-8 max-w-[11rem] items-center gap-1.5 rounded-full bg-vio/12 px-2.5 text-[10px] font-black text-vio transition hover:bg-vio/20 disabled:opacity-40 sm:max-w-none sm:px-3 sm:text-[11px]"
                  >
                    <Gauge size={14} className="shrink-0" aria-hidden />
                    <span className="truncate">تحلیل گروهی سئو</span>
                  </button>
                )}
                <span className="inline-flex items-center gap-1">
                  {liveScoringCandidates.length > 0 && (
                    <HoverTip text="معیارهای امتیاز (زنده)">
                      <button
                        type="button"
                        aria-label="معیارهای امتیاز"
                        aria-pressed={livePanelOpen}
                        onClick={() => setLivePanelOpen((o) => !o)}
                        className={`grid size-8 place-items-center rounded-full transition ${livePanelOpen ? "bg-vio text-ink" : "bg-surface text-mist hover:bg-vio hover:text-ink"}`}
                      >
                        <SlidersHorizontal size={14} />
                      </button>
                    </HoverTip>
                  )}
                  {(web.data?.candidates.length ?? 0) > 0 && (
                    <HoverTip text="امتیازدهی دوباره">
                      <button type="button" aria-label="امتیازدهی دوباره" onClick={() => void askRescore()} disabled={rescore.isPending} className="grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:text-navy disabled:opacity-50"><RefreshCw size={14} className={rescore.isPending ? "animate-spin" : ""} /></button>
                    </HoverTip>
                  )}
                </span>
              </span>
            )}
            {rescore.isPending && (
              <span className="text-[11px] font-extrabold text-vio" aria-live="polite">در حال امتیازدهی دوباره؛ ممکن است تا یک دقیقه طول بکشد…</span>
            )}
          </div>
          {items.length === 0 ? (
            <EmptyHint
              icon={originFilter === "hidden" ? <EyeOff size={22} /> : <Radar size={22} />}
              text={
                originFilter === "hidden"
                  ? debounced
                    ? "با این جست‌وجو در حذف‌شده‌ها چیزی پیدا نشد."
                    : "موردی در فهرست حذف‌شده‌ها نیست."
                  : debounced
                    ? "با این جست‌وجو چیزی پیدا نشد."
                    : "با این فیلتر پیشنهادی برای نمایش نیست."
              }
            />
          ) : (
          <div className="grid grid-cols-1 items-start gap-x-3 gap-y-0 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div className="@container col-start-1 row-start-1 min-w-0">
            <div className={`${discoverySupplierRowHeaderClass} @3xl:mb-2`} dir="rtl" aria-hidden>
              <span />
              <span>تأمین‌کننده</span>
              <span className="text-center">تطابق</span>
              <span>تماس و سابقه</span>
              <span>وضعیت</span>
              <span className="text-center">سئو</span>
              <span />
            </div>
            </div>
            <div className="@container col-start-1 row-start-2 flex min-w-0 flex-col gap-2">
            {items.map((it) => {
              const on = picked.has(it.key);
              const inPipe = pipelineStage(it);
              const evidence = webOf(it);
              const freshRun = it.kind === "web" && it.c.origin === "this_run_web" && inPipe === null;
              const menuItems: DiscoveryMenuItem[] = isHiddenRow(it) ? [
                { key: "unhide", label: "بازگردانی به نتایج", icon: <Undo2 size={15} />, onSelect: () => unhideResults.mutate([hideKeyOf(it)!]) },
              ] : [
                ...(inPipe !== null ? [
                  { key: "open-pipe", label: "جزئیات سرنخ در پایپ‌لاین", icon: <ListChecks size={15} />, onSelect: () => openLeadDetail(leadIdOf(it)) },
                  { key: "goto-pipe", label: "رفتن به صفحهٔ پایپ‌لاین", icon: <ListChecks size={15} />, onSelect: () => openInPipeline(leadIdOf(it)) },
                  ...(canWork ? [{ key: "unpipe", label: evidence ? "بازگرداندن به کشف" : "خروج از پایپ‌لاین", icon: <Undo2 size={15} />, onSelect: () => askUnpipe(leadIdOf(it)) }] : []),
                ] : it.kind !== "rejected" ? [
                  { key: "detail", label: "جزئیات و امتیاز", icon: <BarChart3 size={15} />, onSelect: () => setDetail(it) },
                ] : []),
                ...(isRejected(it) ? [{ key: "restore-reject", label: "بازگردانی از رد (عدم تناسب)", icon: <Undo2 size={15} />, onSelect: () => void askRestoreReject(it) }] : []),
                ...(canManageResults ? [{ key: "hide", label: "حذف از نتایج کشف", icon: <EyeOff size={15} />, danger: true, onSelect: () => void askHideMany([it]) }] : []),
              ];
              const openResultCard = () => {
                if (it.kind === "rejected" || it.kind === "hidden") return;
                if (inPipe !== null && !webOf(it)) openLeadDetail(leadIdOf(it));
                else setDetail(it);
              };
              return (
                <DiscoverySupplierCard
                  key={it.key}
                  item={it}
                  history={it.domain ? web.data?.supplierContext?.historyByDomain[it.domain] : undefined}
                  contact={it.domain ? web.data?.contactsByDomain?.[it.domain] : undefined}
                  selected={on}
                  freshRun={freshRun}
                  pipelineLabel={inPipe}
                  leadOwner={leadOwnerOf(it)}
                  requestId={requestId ?? null}
                  menuItems={menuItems}
                  onToggleSelect={() => toggle(it.key)}
                  onOpen={openResultCard}
                  onViewSeo={() => setDetail({ ...it, initialTab: "seo" })}
                  onRestoreReject={isRejected(it) ? () => void askRestoreReject(it) : undefined}
                  liveScore={evidence && livePanelOpen ? liveView.scores.get(evidence.id) ?? null : undefined}
                />
              );
            })}
            </div>
            {livePanelOpen && (
              <div className="col-start-1 row-start-3 mt-3 lg:col-start-2 lg:row-start-2 lg:mt-0 lg:self-start">
                <DiscoveryLiveScoringPanel open={livePanelOpen} onOpenChange={setLivePanelOpen} scales={liveScales} onScalesChange={setLiveScales} />
              </div>
            )}
          </div>
          )}
        </>
      ))}

      {showWorkspace && requestId && (
        <DiscoveryBulkSeoDialog
          open={bulkSeoOpen}
          targets={bulkSeoTargets}
          scopeLabel={bulkSeoScopeLabel}
          busy={bulkSeo.isPending}
          onClose={() => !bulkSeo.isPending && setBulkSeoOpen(false)}
          onSubmit={(parts, retryOffpageFailed, candidateIds) => bulkSeo.mutate({ parts, retryOffpageFailed, candidateIds })}
        />
      )}

      {showWorkspace && picked.size > 0 && (
        <div className="sticky bottom-24 z-30 flex flex-wrap justify-center gap-2 lg:bottom-6">
          {originFilter === "hidden" ? (
            <button type="button" onClick={() => unhideResults.mutate([...picked].map((k) => k))} disabled={unhideResults.isPending} className="btn-triboon px-6 py-3 text-[13px] shadow-xl">
              <Undo2 size={16} /> بازگردانی {faNum(picked.size)} مورد
            </button>
          ) : (
            <>
          {requestId && <BatchDiscoveryActions requestId={requestId} rows={items.flatMap(it =>
            picked.has(it.key) && it.kind === "web" ? [it.c] : [])} />}
          <button onClick={() => approve.mutate([...picked])} disabled={approve.isPending || reject.isPending} className="btn-triboon px-6 py-3 text-[13px] shadow-xl">
            <ListPlus size={16} /> افزودن {faNum(picked.size)} مورد به پایپ‌لاین
          </button>
          {canManageResults && (
            <HoverTip text="حذف از نتایج کشف (بدون دست زدن به پایپ‌لاین)">
              <button type="button" aria-label="حذف از نتایج" onClick={() => void askHideMany(items.filter((x) => picked.has(x.key)))} disabled={hideResults.isPending} className="grid size-12 place-items-center rounded-full bg-panel text-mist shadow-xl ring-1 ring-navy/10 transition hover:text-rose-deep disabled:opacity-50"><EyeOff size={16} /></button>
            </HoverTip>
          )}
          {[...picked].some((k) => k.startsWith("w:")) && (
            <HoverTip text="ذخیره برای بعد: بدون سرنخ به تأمین‌کننده‌ها می‌رود و برای نیازهای دیگر هم پیشنهاد می‌شود">
              <button type="button" aria-label="ذخیره برای بعد" onClick={() => save.mutate([...picked].filter((k) => k.startsWith("w:")).map((k) => Number(k.slice(2))))} disabled={approve.isPending || reject.isPending || save.isPending} className="grid size-12 place-items-center rounded-full bg-panel text-mist shadow-xl ring-1 ring-navy/10 transition hover:text-mint-deep"><Bookmark size={16} /></button>
            </HoverTip>
          )}
          {[...picked].some((k) => k.startsWith("w:")) && (
            <HoverTip text="رد نتایج وبِ انتخاب‌شده">
              <button type="button" aria-label="رد" onClick={() => void askReject([...picked].filter((k) => k.startsWith("w:")).map((k) => Number(k.slice(2))))} disabled={approve.isPending || reject.isPending} className="grid size-12 place-items-center rounded-full bg-panel text-mist shadow-xl ring-1 ring-navy/10 transition hover:text-rose-soft"><X size={16} /></button>
            </HoverTip>
          )}
            </>
          )}
        </div>
      )}

      <Drawer open={!!detail} onClose={() => setDetail(null)} profile>
        {detail && (detail.kind === "web" || detail.kind === "internal" || detail.kind === "added") && (
          <>
            <SupplierIntelligenceProfile
              key={detail.key}
              initialTab={currentWeb && detail.initialTab}
              kind={currentWeb ? "web" : "internal"}
              legacyScore={currentWeb?.score ?? detail.score}
              requestId={requestId}
              features={web.data?.features}
              supplierContext={web.data?.supplierContext}
              supplierId={supplierIdOf(detail)}
              domain={detail.domain ?? (detail.kind === "web" ? detail.c.domain : null)}
              onOpenLead={openLeadDetail}
              onClose={() => setDetail(null)}
              web={currentWeb ? { ...currentWeb, dataSources: currentWeb.dataSources as import("@triboon/shared").SupplierDataSource[] | undefined } : undefined}
              internal={detail.kind === "internal" ? detail.c : detail.kind === "added" ? { ...detail.c, products: [] } : undefined}
            />
            <footer className="shrink-0 border-t border-navy/10 bg-panel px-4 py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:flex sm:items-center sm:justify-between sm:gap-4 sm:px-6 sm:py-4">
              <div className="sm:order-last">
              {detail.kind === "added" && !detail.c.supplierId ? null : pipelineStage(detail) === null ? (
                <button onClick={() => approve.mutate([detail.key])} disabled={approve.isPending || save.isPending || reject.isPending} className="btn-triboon dark:hover:bg-rose-700! min-h-11 w-full justify-center px-5 py-3 text-[13px]">
                  <ListPlus size={15} /> افزودن به پایپ‌لاین
                </button>
              ) : (
                <button type="button" onClick={() => { setDetail(null); openLeadDetail(leadIdOf(detail)); }} className="btn-triboon dark:hover:bg-rose-700! min-h-11 w-full justify-center gap-2 px-5 py-3 text-[12.5px]"><ListChecks size={16} /> جزئیات سرنخ در پایپ‌لاین</button>
              )}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 sm:mt-0 sm:gap-5">
                {canWork && pipelineStage(detail) && currentWeb ? (
                  <button type="button" onClick={() => { setDetail(null); askUnpipe(leadIdOf(detail)); }}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-growth/30 bg-growth/10 px-4 text-xs font-extrabold text-growth-deep hover:bg-growth/20 sm:w-auto">
                    <Undo2 size={15} /> بازگرداندن به کشف
                  </button>
                ) : <HoverTip text="پایپ‌لاین همین نیاز را باز می‌کند؛ تأمین‌کننده‌هایی که اضافه کرده‌اید آنجا پیگیری می‌شوند." align="start">
                  <button onClick={() => navigate(`/pipeline?request=${requestId}`)} className="text-[11px] font-extrabold text-mist hover:text-navy">رفتن به پایپ‌لاین</button>
                </HoverTip>}
                {detail.kind === "web" && (
                  <span className="flex items-center gap-3">
                    <HoverTip text="بدون ایجاد سرنخ یا شروع تحقیق، به فهرست تأمین‌کننده‌ها اضافه می‌شود و از صف این نیاز بیرون می‌رود." align="end">
                      <button onClick={() => save.mutate([detail.c.id])} disabled={save.isPending || approve.isPending || reject.isPending} className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-vio/5 px-2 text-xs font-bold text-vio hover:underline"><Bookmark size={14} /> ذخیره برای بعد</button>
                    </HoverTip>
                    <HoverTip text="نامناسب بودن این فروشگاه برای همین نیاز ثبت می‌شود؛ از صف بیرون می‌رود و در کشف‌های بعدیِ همین نیاز دوباره پیشنهاد نمی‌شود." align="end">
                      <button onClick={() => void askReject([detail.c.id])} disabled={save.isPending || approve.isPending || reject.isPending} className="min-h-10 rounded-xl bg-rose-soft/10 px-2 text-xs font-bold text-rose-deep hover:underline">رد این فروشگاه</button>
                    </HoverTip>
                  </span>
                )}
              </div>
            </footer>
          </>
        )}
      </Drawer>
      <UnpipelineModal
        leadId={unpipeLeadId}
        open={!!unpipeLeadId}
        onClose={() => setUnpipeLeadId(null)}
        onDone={(target) => {
          setUnpipeLeadId(null);
          done();
          if (target) navigate(requestDiscoveryHref(target.requestId, { candidate: target.candidateId }));
          toast(target ? "به کشف برگشت و سوابق حفظ شد" : "از پایپ‌لاین خارج شد و سوابق حفظ شد", "success");
        }}
      />
    </div>
  );
}

/* ---------- کشف از وب (ترب و ...) با صف تأیید ---------- */
interface AgentLog { client: string | null; queries: string[]; sourcesVisited: string[]; steps: string[]; evidenceUrls: string[]; reason: string | null }
export interface WebState {
  features?: { seoInsightsPhase2?: boolean; seoInsightsPhase3?: boolean; scoringEngineV3?: boolean; openPageScoreEnabled?: boolean; brokenLinkCheckEnabled?: boolean };
  mode: "builtin" | "agent";
  defaultQueryModel: string | null;
  searchQueries: string[];
  effectiveQueries: string[];
  jobHistory?: DiscoveryJobHistoryItem[];
  activeOwners?: DiscoveryActiveOwner[];
  jobsById?: Record<number, { startedAt: string; finishedAt: string | null; startedByName: string | null; status: string }>;
  quotaQueued?: number;
  groupCounts?: { thisRun: number; priorRun: number; internal: number; allPending: number; hidden?: number };
  hidden?: { domain: string | null; name: string; city: string | null; score: number; candidateId: number | null; supplierId: string | null; leadId: string | null; leadStage: string | null; candidateStatus: string | null; addedId: string | null; hiddenAt: string; hideKey: string }[];
  internals?: { name: string; domain: string; city: string | null }[];
  job: {
    id: number; kind: string; status: "queued" | "running" | "done" | "failed" | "waiting_agent" | "cancelled"; query: string; log: string[]; aiScored: boolean; profileName: string | null;
    estimate: { usdTypical?: number } | null; costUsd: number | null; cost?: JobCostDetail | null; runs?: { source: string; ms?: number | null; found: number; error: string | null }[];
    planned?: string[]; progress?: JobProgress | null; partialRun?: boolean; partialReason?: string | null;
    startedAt: string; finishedAt: string | null; startedByName?: string | null;
    extras?: { extraQueries?: string[]; fetchSites?: boolean; discoveryRun?: { goal?: DiscoveryGoalId; goalLabel?: string; rankBy?: string } | null } | null;
  } | null;
  rejected: { id: number; name: string; domain: string; city: string | null; score: number }[];
  /** نتیجه‌هایی که «ذخیره برای بعد» شده‌اند؛ تحقیق و تحلیل سئو روی همین رکورد مانده است. */
  saved?: WebState["candidates"];
  added: { web?: WebCand; id: string; name: string; domain: string; city: string | null; score: number; supplierId: string | null; leadId: string | null; leadStage: string | null; leadOwnerName?: string | null }[];
  supplierContext?: import("@triboon/shared").DiscoverySupplierContextDto;
  contactsByDomain?: Record<string, Pick<CompanyProfileDto, "phones" | "phoneSources" | "emails">>;
  candidates: {
    id: number; jobId: number; origin?: CandidateOrigin; runAt?: string | null; runByName?: string | null;
    name: string; domain: string; city: string | null; source: string; evidence: string | null; score: number; aiReason: string | null; agentLog: AgentLog | null;
    existing: boolean; barterWith: BarterOrg[]; breakdown: BreakdownItem[] | null; profile: CompanyProfileDto | null;
    foundBy?: { source: string; query: string }[]; dataSources?: { id: string; label: string; present: boolean }[];
    evidenceReview?: { status: "strong" | "partial" | "needs_review"; documentedNotes: string[]; inferredNotes: string[] };
    seoSections?: import("@triboon/shared").CandidateEnrichmentState["sections"];
    seoFacts?: SeoFacts | null; seoNote?: string | null;
    seoAnalysis?: SeoAnalysisReport | null; seoAnalysisNote?: string | null;
    discoveryScores?: SeoDiscoveryScores | null;
    smartSalesRecommendation?: SmartSalesRecommendation | null;
    professionalSalesBrief?: import("@triboon/shared").ProfessionalSalesBrief | null;
    openPageScore?: SeoOpenPageScoreField | null;
    brokenLinkCheck?: SeoBrokenLinkCheckField | null;
  }[];
}

/** وضعیت زندهٔ هر منبع: در حال اجرا، موفق (با تعداد یافته‌ها) یا خطا؛ جایگزین خواندن لاگ متنی. */
function SourceChips({ job }: { job: NonNullable<WebState["job"]> }) {
  const runs = new Map((job.runs ?? []).map((r) => [r.source, r]));
  const keys = [...new Set([...(job.planned ?? []), ...runs.keys()])];
  if (!keys.length) return null;
  const active = job.status === "queued" || job.status === "running";
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="وضعیت منبع‌ها" aria-live="polite">
      {keys.map((k) => {
        const r = runs.get(k);
        const state = r ? (r.error ? "fail" : "ok") : active ? "run" : "skip";
        const tone = state === "ok" ? "border-growth/30 bg-growth/10 text-growth-deep" : state === "fail" ? "border-rose-soft/30 bg-rose-soft/10 text-rose-deep" : state === "run" ? "border-vio/30 bg-vio/10 text-vio" : "border-navy/12 text-mist";
        return (
          <li key={k} title={r?.error ?? undefined} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${tone}`}>
            {state === "ok" ? <Check size={12} /> : state === "fail" ? <X size={12} /> : state === "run" ? <Loader2 size={12} className="animate-spin" /> : null}
            <span dir="auto">{sourceLabel(k)}</span>
            {state === "ok" && <span className="font-black">{faNum(r!.found)}</span>}
          </li>
        );
      })}
    </ul>
  );
}

const failReason = (e: string) =>
  /403|۴۰۳/.test(e) ? "از این سرور مسدود است (محدودیت منطقه)" : /401|کلید/.test(e) ? "کلید نامعتبر است" : /402|اعتبار/.test(e) ? "اعتبار حساب تمام شده" : /مهلت/.test(e) ? "مهلت تمام شد" : /بدون وب‌سرچ/.test(e) ? "وب‌سرچ نکرد" : e.slice(0, 90);

/** کشف با مهلت تمام‌شده: کاندید آماده ذخیره شده ولی همهٔ مراحل تمام نشده‌اند. */
function PartialRunNotice({ job }: { job: NonNullable<WebState["job"]> }) {
  if (job.status !== "done" || !job.partialRun) return null;
  return (
    <motion.div role="status" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="space-y-1 rounded-2xl border-2 border-gold/35 bg-gold/12 px-4 py-3">
      <p className="flex items-center gap-2 text-[12.5px] font-black text-gold-deep">
        <CircleAlert size={15} className="shrink-0" aria-hidden />
        کشف ناقص — به‌خاطر محدودیت زمان (۸ دقیقه) همهٔ مراحل تمام نشد
      </p>
      <p className="text-[11.5px] font-bold leading-6 text-navy">
        فقط نتایج آمادهٔ این مرحله در صف تأیید ذخیره شدند. این را با کشف کامل اشتباه نگیرید؛ برای ادامهٔ جست‌وجو «کشف دوباره» بزنید.
      </p>
    </motion.div>
  );
}

/** پایان کشف با خطا یا بی‌نتیجه: علت به زبان ساده و دکمهٔ رفع، به‌جای دفن‌شدن در لاگ. */
function FailureCard({ job, onFix, onEditPhrases }: { job: NonNullable<WebState["job"]>; onFix: () => void; onEditPhrases: () => void }) {
  if (job.status !== "done" && job.status !== "failed") return null;
  const runs = job.runs ?? [];
  const failed = runs.filter((r) => r.error);
  const found = runs.reduce((n, r) => n + r.found, 0);
  const outcome = job.progress?.outcome;
  const inlineSummary = discoveryInlineStopSummary(job);
  if (!inlineSummary && !failed.length && (found > 0 || !runs.length)) return null;
  const reason = (r: typeof failed[number]) => {
    const label = /timeout|timed out|مهلت/i.test(r.error ?? "") ? "پاسخ منبع در زمان مجاز دریافت نشد" : failReason(r.error!);
    return label + (r.ms ? " · " + faNum(Math.ceil(r.ms / 1000)) + " ثانیه" : "");
  };
  if (job.status === "done" && outcome && outcome.requested > 0 && outcome.saved >= outcome.requested) {
    return failed.length ? <details className="rounded-xl bg-gold/10 px-4 py-2 text-xs leading-6 text-gold-deep">
      <summary className="cursor-pointer">هر {faNum(outcome.saved)} سایت ذخیره شد. برخی منابع جست‌وجو پاسخ کامل ندادند.</summary>
      {failed.map(r => <p key={r.source}>{sourceLabel(r.source)} · {reason(r)}</p>)}
    </details> : null;
  }
  if (job.status === "done" && inlineSummary) {
    const narrative = discoveryStopNarrative(job);
    return <details className="rounded-xl bg-gold/10 px-4 py-2 text-xs leading-6 text-gold-deep">
      <summary className="cursor-pointer font-extrabold">{inlineSummary}</summary>
      <p>{narrative.detail}</p>
      {outcome?.stopCode === "search_credit" && (
        <p>سقف اعتبار جست‌وجوی وب را در تنظیمات → کشف بررسی کنید یا پس از شارژ Serper دوباره تکمیل کنید.</p>
      )}
      {narrative.hint && <p>{narrative.hint}</p>}
      <p>نتایج ذخیره‌شده در دسترس‌اند.</p>
      {failed.length > 0 && (
        <div className="mt-1 space-y-0.5 border-t border-gold/25 pt-2">
          <p className="font-extrabold">برخی منابع جست‌وجو هم پاسخ کامل ندادند:</p>
          {failed.map((r) => <p key={r.source}>{sourceLabel(r.source)} · {reason(r)}</p>)}
        </div>
      )}
    </details>;
  }
  const aiFailed = failed.some((r) => r.source.startsWith("ai:"));
  const all = failed.length === runs.length;
  return (
    <div role="alert" className="space-y-2 rounded-2xl border border-rose-soft/25 bg-rose-soft/8 px-4 py-3">
      <p className="flex items-center gap-2 text-[12.5px] font-black text-rose-deep"><CircleAlert size={15} className="shrink-0" />
        {!failed.length ? "هیچ تأمین‌کننده‌ای پیدا نشد" : all ? "کشف نتیجه‌ای نداشت؛ همهٔ منبع‌های جست‌وجو خطا دادند" : "بعضی منبع‌ها خطا دادند"}</p>
      {failed.length > 0 ? (
        <ul className="space-y-1 text-[11.5px] font-bold leading-5 text-navy">
          {failed.map((r) => <li key={r.source}>• <b>{sourceLabel(r.source)}</b>: {reason(r)}</li>)}
        </ul>
      ) : <p className="text-[11.5px] font-bold leading-5 text-navy">منبع‌ها جواب دادند ولی تأمین‌کننده‌ای نیاوردند؛ عبارت‌های جست‌وجو را دقیق‌تر یا متنوع‌تر کنید.</p>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {aiFailed && <button type="button" onClick={onFix} className="btn-triboon px-4 py-2 text-[12px]">انتخاب مدل دیگر و اجرای دوباره</button>}
        {!failed.length && <button type="button" onClick={onEditPhrases} className="btn-triboon px-4 py-2 text-[12px]"><Pencil size={13} /> ویرایش عبارت‌ها</button>}
      </div>
    </div>
  );
}

/** لاگ کشف به‌صورت یک خط خلاصه (نتیجه + شمار هشدارها)؛ جزئیات با کلیک باز می‌شود تا صفحه شلوغ نشود. */
function JobLog({ log }: { log: string[] }) {
  const [open, setOpen] = useState(false);
  const warn = (l: string) => /خطا|۴۰۳|403|در دسترس نیست|مهلت|ناموفق|رد شد|تمام شده/.test(l);
  const warnings = log.filter(warn).length;
  const summary = [...log].reverse().find((l) => /فروشگاه تازه/.test(l)) ?? log[log.length - 1];
  return (
    <div className="rounded-xl bg-surface/40 px-3 py-2 text-[10.5px] font-bold text-mist">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 text-start">
        <span className="min-w-0 flex-1 truncate">{summary}</span>
        {warnings > 0 && <span className="shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-[9.5px] font-extrabold text-gold-deep">{faNum(warnings)} هشدار</span>}
        <span className="shrink-0 text-navy">{open ? "بستن" : `جزئیات (${faNum(log.length)})`}</span>
        <ChevronDown size={12} className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <ul className="mt-2 space-y-1 border-t border-navy/8 pt-2">{log.map((l, i) => <li key={i} className={warn(l) ? "text-gold-deep" : ""}>• {l}</li>)}</ul>}
    </div>
  );
}

function shortageDismissKey(requestId: number) {
  return `triboon.discovery.shortageDismissed.${requestId}`;
}

function readShortageDismissed(requestId: number): Set<number> {
  try {
    const raw = sessionStorage.getItem(shortageDismissKey(requestId));
    return new Set(JSON.parse(raw ?? "[]") as number[]);
  } catch {
    return new Set();
  }
}

function markShortageDismissed(requestId: number, jobId: number) {
  const s = readShortageDismissed(requestId);
  s.add(jobId);
  sessionStorage.setItem(shortageDismissKey(requestId), JSON.stringify([...s]));
}

function WebDiscovery({
  requestId,
  stageDock = null,
  autoPrepare = false,
  profileId,
  overrides,
  q,
  jobHistory = [],
  activeOwners = [],
  selectedJobId = null,
  onSelectJob,
  onOpenReport,
  historyReportJobId,
  onHistoryReportConsumed,
  onScrollToResults,
}: {
  requestId: number;
  stageDock?: HTMLElement | null;
  autoPrepare?: boolean;
  profileId: number | null;
  overrides: ScoringOverrides;
  q: UseQueryResult<WebState>;
  jobHistory?: WebState["jobHistory"];
  activeOwners?: WebState["activeOwners"];
  selectedJobId?: number | null;
  onSelectJob?: (jobId: number | null) => void;
  onOpenReport?: (jobId: number) => void;
  historyReportJobId: number | null;
  onHistoryReportConsumed: () => void;
  onScrollToResults: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [queryText, setQueryText] = useState("");
  const [vague, setVague] = useState<string | null>(null);
  /** دلیل مبهم‌بودن نیاز از آخرین پیشنهاد ("" = بدون دلیل، null = مبهم نیست) */
  const [vagueReason, setVagueReason] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  /** از کارت خطا: مودال هزینه مستقیم روی بخش مدل‌ها باز می‌شود */
  const [fixModels, setFixModels] = useState(false);
  const savedQueries = (q.data?.searchQueries ?? []).join("\n");
  useEffect(() => { setQueryText(savedQueries); setVague(null); }, [requestId, savedQueries]);
  const [plan, setPlan] = useState<DiscoveryPlanDto | null>(null);
  const queryTextRef = useRef(queryText);
  queryTextRef.current = queryText;
  // مدل‌هایی که کاربر در کارت هزینه برای خودش انتخاب کرده از دفعهٔ بعد پیش‌فرض خودش است (ذخیره‌شده در مرورگر، به‌ازای کاربر)
  const me = useMe();
  const [prefs, setPrefsState] = useState<ModelPrefs>(() => readModelPrefs(me.id));
  const setPrefs = (p: ModelPrefs) => { setPrefsState(p); writeModelPrefs(me.id, p); };
  const queryModel = prefs.query ?? null;
  const runModels = { ...(prefs.scoring ? { scoring: prefs.scoring } : {}), ...(prefs.profile ? { profile: prefs.profile } : {}) };
  const modelsBody = (m: { scoring?: string; profile?: string } = runModels) => (m.scoring || m.profile ? { models: m } : {});
  /** تعداد نتیجهٔ همین اجرا (مودال هزینه)؛ ذخیره نمی‌شود و هر بار به ۱۰ برمی‌گردد */
  const [resultCount, setResultCount] = useState(RESULT_COUNT_DEFAULT);
  /** کشف جدید فقط «کشف هوشمند» است. */
  const [analysisMode, setAnalysisMode] = useState<DiscoveryAnalysisMode>("smart");
  const [shortageJob, setShortageJob] = useState<ShortageJobView | null>(null);
  const [shortageOpen, setShortageOpen] = useState(false);
  const [continueFromJobId, setContinueFromJobId] = useState<number | null>(null);
  /** تعداد نتیجه و حالت کشف فقط برای یک اجرا است — با عوض شدن نیاز به ۱۰ / سریع برمی‌گردد */
  useEffect(() => {
    setResultCount(RESULT_COUNT_DEFAULT);
    setAnalysisMode("smart");
    setPlan(null);
    setFixModels(false);
    setContinueFromJobId(null);
  }, [requestId]);
  const liveQuota = q.data?.quotaQueued ?? null;
  const prevJobStatus = useRef<string | null>(null);
  /** مدل‌های جست‌وجوی ذخیرهٔ کاربر، مگر در همین اجرا چیز دیگری در «سفارشی‌سازی» انتخاب شده باشد */
  const withSearch = (ov: ScoringOverrides, search = prefs.search, webResults = prefs.webResults): ScoringOverrides => {
    let out = ov;
    if (search?.length && !out.sources?.aiModels) out = { ...out, sources: { ...(out.sources ?? {}), ai: true, aiModels: search } };
    if (webResults && out.sources?.webResults == null) out = { ...out, sources: { ...(out.sources ?? {}), webResults } };
    return out;
  };
  const withMode = (ov: ScoringOverrides, mode: DiscoveryAnalysisMode = analysisMode): ScoringOverrides => {
    const merged = mergeDiscoveryRunIntoOverrides(ov, { analysisMode: mode });
    const run = merged.discoveryRun ? { ...merged.discoveryRun, analysisMode: mode } : { analysisMode: mode };
    const { analysisExecution, ...rest } = run;
    void analysisExecution;
    return { ...merged, discoveryRun: rest };
  };
  const planBody = (o: { overrides?: ScoringOverrides; query?: string | null; models?: { scoring?: string; profile?: string }; search?: string[]; webResults?: number; resultCount?: number; analysisMode?: DiscoveryAnalysisMode } = {}) => {
    const mode = o.analysisMode ?? analysisMode;
    const ov = { ...withSearch(withMode(o.overrides ?? overrides, mode), o.search, o.webResults), maxResults: o.resultCount ?? resultCount }, qm = o.query === undefined ? queryModel : o.query;
    return { profileId, ...(qm ? { queryModel: qm } : {}), ...modelsBody(o.models), overrides: ov };
  };
  /** عبارت‌های تغییرکرده اول ذخیره می‌شوند تا همین اجرا و اجراهای بعد با آن‌ها باشد */
  const saveQueries = async () => { if (queryText.trim() !== savedQueries) await api(`/discovery/${requestId}/queries`, { method: "PUT", body: { queries: queryText.split("\n") } }); };
  const start = useMutation({
    mutationFn: async (o: { force: boolean; acceptedUsd?: number | null; queries?: string[] }) => {
      if (agentMode) await saveQueries();
      const confirmedQueries = o.queries ?? queryText.split("\n").map(q => q.trim()).filter(Boolean);
      return api("/discovery/start", {
        method: "POST",
        body: {
          requestId,
          profileId,
          force: o.force,
          ...(!agentMode && confirmedQueries.length ? { confirmedQueries } : {}),
          ...(queryModel ? { queryModel } : {}),
          ...modelsBody(),
          ...(o.acceptedUsd != null ? { acceptedUsd: o.acceptedUsd } : {}),
          ...(continueFromJobId ? { continueFromJobId } : {}),
          overrides: continueFromJobId ? undefined : { ...withSearch(withMode(overrides)), maxResults: resultCount },
        },
      });
    },
    onSuccess: () => {
      setVague(null);
      setPlan(null);
      setFixModels(false);
      setContinueFromJobId(null);
      setShortageOpen(false);
      setResultCount(RESULT_COUNT_DEFAULT);
      setAnalysisMode("smart");
      return qc.invalidateQueries({ queryKey: ["discovery", requestId] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.body?.alreadyRunning) {
        setPlan(null);
        setShortageOpen(false);
        setContinueFromJobId(null);
        setVague(null);
        toast(e.message, "info");
        void qc.invalidateQueries({ queryKey: ["discovery", requestId] });
        return;
      }
      // بین دیدن برآورد و شروع، هزینه خیلی بالا رفته: برآورد تازه را دوباره نشان می‌دهیم
      if (e instanceof ApiError && e.body?.needsConfirm && plan) { setPlan({ ...plan, vague: false, questions: [], needsConfirm: true, estimate: e.body.estimate as DiscoveryPlanDto["estimate"] }); toast("هزینهٔ احتمالی تغییر کرده؛ دوباره تأیید کنید", "info"); return; }
      setPlan(null);
      if (e instanceof ApiError && e.body?.needsDetail) { setVague(e.message); return; }
      toast(e instanceof ApiError ? e.message : "شروع نشد", "danger");
    },
  });
  /** هر «شروع کشف» تازه: عبارت‌ها دوباره به پیش‌فرض (۷) — نه لیست ویرایش‌شدهٔ اجرای قبل */
  const resetPhrasesForFreshDiscovery = async () => {
    phraseAiGen.current += 1;
    let queries: string[] = [];
    try {
      const suggested = await api<{ queries: string[] }>(`/discovery/${requestId}/suggest-queries`, {
        method: "POST",
        body: { mode: "replace", ...(queryModel ? { model: queryModel } : {}) },
      });
      queries = suggested.queries.slice(0, DISCOVERY_DEFAULT_QUERY_COUNT);
    } catch {
      queries = [];
    }
    if (queries.length) {
      const saved = await api<{ searchQueries: string[] }>(`/discovery/${requestId}/queries`, { method: "PUT", body: { queries } });
      setQueryText(saved.searchQueries.join("\n"));
      return;
    }
    await api(`/discovery/${requestId}/queries`, { method: "PUT", body: { queries: [] } });
    setQueryText("");
  };

  /** پیش از کشف: اگر نیاز مبهم است سوال می‌پرسد و اگر هزینه دارد برآورد دلاری نشان می‌دهد؛ وگرنه مستقیم شروع می‌شود. */
  const prepare = useMutation({
    mutationFn: async () => {
      setContinueFromJobId(null);
      setResultCount(RESULT_COUNT_DEFAULT);
      setAnalysisMode("smart");
      await resetPhrasesForFreshDiscovery();
      return api<DiscoveryPlanDto>(`/discovery/${requestId}/plan`, { method: "POST", body: planBody({ resultCount: RESULT_COUNT_DEFAULT, analysisMode: "smart" }) });
    },
    onSuccess: (p) => {
      if (p.queries?.length) setQueryText(p.queries.join("\n"));
      setQueryUsage(p.queryUsage ?? null);
      void qc.invalidateQueries({ queryKey: ["discovery", requestId] });
      if (p.querySource === "ai" && p.models?.query) setUsedModel(p.models.query);
      else setUsedModel(null);
      if (!p.vague && !p.needsConfirm) start.mutate({ force: false, queries: p.queries });
      else {
        setPlan(p);
        setLastAiErrorDetail(p.querySource === "ai" ? null : (p.queryReasonDetail ?? null));
      }
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "آماده‌سازی کشف ناموفق بود", "danger"),
  });
  /** پر کردن تدریجی مخزن هنگام باز بودن مودال؛ UI منتظر پاسخ نمی‌ماند. timeout حلقه را قطع می‌کند. */
  const planOpen = plan != null;
  useEffect(() => {
    if (!planOpen) return;
    let cancelled = false;
    const maxSteps = 8;
    const pause = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
    (async () => {
      for (let step = 0; step < maxSteps && !cancelled; step++) {
        const existing = queryTextRef.current.split("\n").map((l) => l.trim()).filter(Boolean);
        try {
          const w = await api<{ complete: boolean; running?: boolean; batchHalted?: boolean; poolSize: number; target: number }>(
            `/discovery/${requestId}/phrase-pool/warm`,
            { method: "POST", body: { existing, ...(queryModel ? { model: queryModel } : {}) } },
          );
          if (cancelled || w.complete || w.batchHalted) break;
          await pause(w.running ? 900 : 500);
        } catch {
          break;
        }
      }
    })();
    return () => { cancelled = true; };
  }, [planOpen, requestId, queryModel]);
  /** جواب سوال‌ها روی نیاز ذخیره می‌شود و برنامهٔ تازه (با عبارت‌ها و برآورد تازه) برمی‌گردد. */
  /** تغییر مدل هر مرحله در مودال هزینه: وضعیت نگه داشته می‌شود و برآورد تازه برمی‌گردد. */
  const pricingRequest = useRef(0);
  useEffect(() => { if (!plan) pricingRequest.current++; }, [plan, requestId]);
  const changeModels = async (patch: ModelsPatch) => {
    const request = ++pricingRequest.current;
    // انتخاب کاربر برای دفعه‌های بعد هم می‌ماند؛ null یعنی بازگشت همان مرحله به پیش‌فرض سیستم و reset یعنی همه
    const next: ModelPrefs = patch.reset ? {} : { ...prefs };
    for (const k of ["query", "scoring", "profile"] as const) if (patch[k] !== undefined) { if (patch[k]) next[k] = patch[k]!; else delete next[k]; }
    if (patch.search) { if (patch.search.length) next.search = patch.search; else delete next.search; }
    if (patch.webResults !== undefined) { if (patch.webResults) next.webResults = patch.webResults; else delete next.webResults; }
    // تعداد نتیجه فقط برای همین اجراست و در ترجیحات ذخیره نمی‌شود
    const count = patch.resultCount ?? resultCount;
    const models = { ...(next.scoring ? { scoring: next.scoring } : {}), ...(next.profile ? { profile: next.profile } : {}) };
    const updated = await api<DiscoveryPlanDto>(`/discovery/${requestId}/plan`, {
      method: "POST",
      body: {
        ...planBody({ query: next.query ?? null, models, search: next.search ?? [], webResults: next.webResults ?? 0, resultCount: count }),
        reestimateOnly: true,
        ...(continueFromJobId ? { continueFromJobId } : {}),
      },
    });
    if (request !== pricingRequest.current) throw new Error("این برآورد دیگر فعال نیست.");
    setPrefs(next);
    setResultCount(updated.resultCount ?? count);
    setPlan(updated);
    return updated;
  };
  const saveBrief = async (answers: BriefAnswerDto[]) => {
    await api(`/discovery/${requestId}/brief`, { method: "PUT", body: { answers, ...(queryModel ? { queryModel } : {}) } });
    await qc.invalidateQueries({ queryKey: ["discovery", requestId] });
    const next = await api<DiscoveryPlanDto>(`/discovery/${requestId}/plan`, { method: "POST", body: { ...planBody(), ...(continueFromJobId ? { continueFromJobId } : {}) } });
    if (next.queries?.length) setQueryText(next.queries.join("\n"));
    setPlan(next);
    return next;
  };
  const freezePhraseAi = () => { phraseAiGen.current++; };
  const bumpQueryUsage = (queries: string[]) => {
    setQueryUsage((u) => syncQueryUsageToPhraseList(queries, u ?? plan?.queryUsage ?? null));
  };
  /** مرحلهٔ عبارت‌ها در مودال: ذخیره و برآورد دوباره (عبارت‌ها روی ساخت عبارت و هزینه اثر دارند). */
  const savePhrasesAndReplan = async () => {
    freezePhraseAi();
    await saveQueries();
    const normalized = queryText.trim();
    const fromPlan = (plan?.queries ?? []).join("\n").trim();
    if (plan && normalized === fromPlan) return plan;
    await qc.invalidateQueries({ queryKey: ["discovery", requestId] });
    const next = await api<DiscoveryPlanDto>(`/discovery/${requestId}/plan`, { method: "POST", body: { ...planBody(), ...(continueFromJobId ? { continueFromJobId } : {}) } });
    if (next.queries?.length) setQueryText(next.queries.join("\n"));
    setQueryUsage(next.queryUsage ?? null);
    setPlan(next);
    return next;
  };
  const savePhrasesOnly = useMutation({
    mutationFn: saveQueries,
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["discovery", requestId] }); setEditOpen(false); toast("عبارت‌های جست‌وجو ذخیره شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
  });
  // مدل ساخت عبارت‌ها (ویرایشگر عبارت‌ها): همان انتخاب ذخیرهٔ کاربر؛ خالی = تنظیمات سیستم
  const setQueryModel = (m: string | null) => { const n = { ...prefs }; if (m) n.query = m; else delete n.query; setPrefs(n); };
  const [usedModel, setUsedModel] = useState<string | null>(null);
  const [lastAiErrorDetail, setLastAiErrorDetail] = useState<string | null>(null);
  const phraseAiGen = useRef(0);
  type SuggestOut = { queries: string[]; specific: boolean; reason: string | null; reasonDetail?: string | null; source?: string; model?: string; added?: string[] };
  const callSuggest = (mode: "replace" | "complement" | "append_one", existing?: string[]) => api<SuggestOut>(`/discovery/${requestId}/suggest-queries`, {
    method: "POST",
    body: {
      ...(queryModel ? { model: queryModel } : {}), mode, nonce: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      existing: mode === "complement" || mode === "append_one" ? (existing ?? queryText.split("\n").map((l) => l.trim()).filter(Boolean)) : undefined,
    },
  });
  const [suggestMode, setSuggestMode] = useState<"replace" | "complement" | null>(null);
  const suggest = useMutation({
    mutationFn: ({ mode, baseline }: { mode: "replace" | "complement"; baseline?: string }) => {
      setSuggestMode(mode);
      const existing = mode === "complement"
        ? (baseline ?? queryText).split("\n").map((l) => l.trim()).filter(Boolean)
        : undefined;
      return callSuggest(mode, existing);
    },
    onSuccess: (r, { mode, baseline }) => {
      setSuggestMode(null);
      setUsedModel(r.source === "ai" ? r.model ?? null : null);
      if (mode === "replace") {
        setQueryText(r.queries.join("\n"));
        setLastAiErrorDetail(r.reasonDetail ?? r.reason ?? null);
        bumpQueryUsage(r.queries);
        toast("فهرست عبارت‌ها با پیشنهاد مدل جایگزین شد", "info");
      } else if (r.added?.length) {
        let merged: string[] | null = null;
        let applied = false;
        setQueryText((cur) => {
          const localKey = cur.split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
          if (baseline != null && localKey !== baseline) return cur;
          applied = true;
          const existing = cur.split("\n").map((l) => l.trim()).filter(Boolean);
          const next = [...existing];
          for (const a of r.added ?? []) {
            const t = a.trim();
            if (!t || next.some((x) => squashKey(x) === squashKey(t))) continue;
            next.push(t);
          }
          merged = next.slice(0, DISCOVERY_MAX_QUERIES);
          return merged.join("\n");
        });
        if (applied && merged) {
          bumpQueryUsage(merged);
          setLastAiErrorDetail(null);
          toast(`${r.added.length} عبارت تکمیلی اضافه شد`, "success");
        } else if (!applied) {
          toast("فهرست در همین مدت ویرایش شد؛ تکمیل اعمال نشد", "info");
        }
      } else {
        setLastAiErrorDetail(r.reasonDetail ?? r.reason ?? null);
        toast(r.reason ?? "تکمیل فهرست انجام نشد", "info");
      }
      setVagueReason(r.specific ? null : r.reason ?? "");
    },
    onError: (e) => { setSuggestMode(null); toast(e instanceof ApiError ? e.message : "پیشنهاد ساخته نشد", "danger"); },
  });
  const [queryUsage, setQueryUsage] = useState<PhrasesCtl["queryUsage"]>(null);
  const job = q.data?.job;
  const shortageLiveQuota = shortageJob && job && shortageJob.id === job.id ? liveQuota : null;
  // فقط توسعه: ?demo=1 یک کشف ساختگی را برای دیدن انیمیشن نشان می‌دهد
  const demoJob = useDemoJob(import.meta.env.DEV && new URLSearchParams(window.location.search).get("demo") === "1");
  const stageJobBase = demoJob ?? job;
  const queued = stageJobBase?.status === "queued";
  const running = stageJobBase?.status === "running" || queued;
  const waiting = !demoJob && job?.status === "waiting_agent";
  const agentMode = q.data?.mode === "agent";
  const cancelTask = useMutation({
    mutationFn: () => api(job!.status === "running" || job!.status === "queued" ? `/discovery/jobs/${job!.id}/cancel` : `/discovery/tasks/${job!.id}/cancel`, { method: "POST", body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["discovery", requestId] }),
    onError: (e) => toast(e instanceof ApiError ? e.message : "لغو نشد", "danger"),
  });

  const phraseLines = useMemo(() => queryText.split("\n").map((l) => l.trim()).filter(Boolean), [queryText]);
  const displayQueryUsage = useMemo(
    () => syncQueryUsageToPhraseList(phraseLines, plan?.queryUsage ?? queryUsage),
    [phraseLines, plan?.queryUsage, queryUsage],
  );
  const phrases: PhrasesCtl = {
    text: queryText, setText: setQueryText, model: queryModel, defaultModel: q.data?.defaultQueryModel ?? null, setModel: setQueryModel,
    suggestReplace: () => { freezePhraseAi(); suggest.mutate({ mode: "replace" }); },
    suggestComplement: () => {
      const baseline = queryText.split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
      suggest.mutate({ mode: "complement", baseline });
    },
    suggestAppendOne: async (existing) => {
      const gen = phraseAiGen.current;
      try {
        const r = await callSuggest("append_one", existing);
        if (gen !== phraseAiGen.current) return { phrase: null, reason: "درخواست لغو شد" };
        if (r.added?.[0]?.trim()) {
          if (r.source === "ai" && r.model) setUsedModel(r.model);
          setLastAiErrorDetail(null);
          return { phrase: r.added[0].trim() };
        }
        setLastAiErrorDetail(r.reasonDetail ?? null);
        return {
          phrase: null,
          reason: r.reason ?? "ساخت عبارت با AI الان انجام نشد؛ دوباره تلاش کنید یا دستی بنویسید.",
          reasonDetail: r.reasonDetail ?? undefined,
        };
      } catch (e) {
        if (gen !== phraseAiGen.current) return { phrase: null, reason: "درخواست لغو شد" };
        let msg = e instanceof ApiError ? e.message : "خطای شبکه";
        if (e instanceof ApiError && (e.body as { code?: string } | undefined)?.code === "ai_secret_decrypt") {
          msg = "کلید هوش مصنوعی با سرور هم‌خوان نیست؛ در تنظیمات › هوش مصنوعی کلید را دوباره ذخیره کنید.";
        }
        setLastAiErrorDetail(msg);
        return { phrase: null, reason: msg, reasonDetail: msg };
      }
    },
    suggestingReplace: suggest.isPending && suggestMode === "replace",
    complementBusy: suggest.isPending && suggestMode === "complement",
    lastAiErrorDetail: lastAiErrorDetail,
    usedModel, vagueReason, queryUsage: displayQueryUsage,
  };

  const offpageForPanel = useMemo(() => {
    if (!q.data) return null;
    const jid = selectedJobId ?? q.data.job?.id;
    return offpageSummary(scanCards(q.data), jid ?? undefined);
  }, [q.data, selectedJobId]);
  const offpageFollowUp = !running && !queued && !demoJob && (offpageForPanel?.pending.length ?? 0) > 0;
  const stageJob = useMemo(() => {
    if (!stageJobBase || !q.data || stageJobBase.status !== "done") return stageJobBase;
    const jid = stageJobBase.id;
    if (jid == null || !offpageForPanel?.total) return stageJobBase;
    const progress = liveOffpageProgress(stageJobBase.progress, scanCards(q.data), jid);
    return progress ? { ...stageJobBase, progress } : stageJobBase;
  }, [stageJobBase, q.data, offpageForPanel?.pending.length]);
  const metricsJob = stageJob ?? job;
  const elapsedLive = running || queued || offpageFollowUp;
  const elapsedFinishedAt = offpageFollowUp ? null : metricsJob?.finishedAt ?? null;
  const elapsedMs = useJobElapsed(metricsJob?.startedAt, elapsedFinishedAt, elapsedLive);
  const durationSub = offpageFollowUp && offpageForPanel
    ? `بک‌لینک ${faNum(offpageForPanel.processed)}/${faNum(offpageForPanel.total)}`
    : null;
  const panelMetrics = useMemo(
    () => computePanelMetrics(metricsJob ?? undefined, elapsedMs, liveQuota, durationSub),
    [metricsJob, elapsedMs, liveQuota, durationSub],
  );
  const openShortage = (view: ShortageJobView) => { setShortageJob(view); setShortageOpen(true); };
  const closeShortage = () => {
    if (shortageJob?.id) markShortageDismissed(requestId, shortageJob.id);
    setShortageOpen(false);
  };

  useEffect(() => {
    const j = job;
  if (!j) { prevJobStatus.current = null; return; }
    const wasLive = prevJobStatus.current === "running" || prevJobStatus.current === "queued";
    const nowDone = j.status === "done" || j.status === "failed" || j.status === "cancelled";
    if (wasLive && nowDone && shouldAutoOpenShortageModal(j, readShortageDismissed(requestId), liveQuota)) {
      openShortage(j);
      markShortageDismissed(requestId, j.id);
    }
    prevJobStatus.current = j.status;
  }, [job?.id, job?.status, job?.finishedAt, requestId, liveQuota]);

  useEffect(() => {
    if (historyReportJobId == null) return;
    void (async () => {
      try {
        const r = await api<{ job: ShortageJobView }>(`/discovery/jobs/${historyReportJobId}/report`);
        openShortage(r.job);
        setContinueFromJobId(historyReportJobId);
      } catch (e) {
        toast(e instanceof ApiError ? e.message : "گزارش در دسترس نیست", "danger");
      } finally {
        onHistoryReportConsumed();
      }
    })();
  }, [historyReportJobId]);

  const fillGapPrepare = useMutation({
    mutationFn: async (basisJobId: number) => {
      setContinueFromJobId(basisJobId);
      return api<DiscoveryPlanDto>(`/discovery/${requestId}/plan`, { method: "POST", body: { ...planBody(), continueFromJobId: basisJobId } });
    },
    onSuccess: (p) => {
      if (p.analysisMode) setAnalysisMode(p.analysisMode);
      if (p.queries?.length) setQueryText(p.queries.join("\n"));
      setQueryUsage((p as { queryUsage?: PhrasesCtl["queryUsage"] }).queryUsage ?? null);
      setShortageOpen(false);
      if (!p.vague && !p.needsConfirm) start.mutate({ force: false, queries: p.queries });
      else setPlan(p);
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "آماده‌سازی تکمیل کسری ناموفق بود", "danger"),
  });
  const hideDiscoverBtn = !!(running && (job?.progress || demoJob));
  const showStage = !!(demoJob || job?.progress);
  const onDiscover = () => (agentMode ? start.mutate({ force: false }) : prepare.mutate());
  const canViewSerper = useCan()("settings.view");
  const serperUsage = useQuery({
    queryKey: ["search-usage"],
    queryFn: () => api<SerperUsageSummary>("/integrations/search/usage"),
    enabled: canViewSerper,
    staleTime: 60_000,
  });
  const autoOnce = useRef(false);
  useEffect(() => {
    if (!autoPrepare || autoOnce.current || q.isPending) return;
    if (q.data?.mode === "agent") return;
    if (q.data?.job?.status === "running" || q.data?.job?.status === "queued") return;
    autoOnce.current = true;
    prepare.mutate();
  }, [autoPrepare, q.isPending, q.data?.mode, q.data?.job?.status]);
  return (
    <section className="glass space-y-2.5 rounded-3xl p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-2 sm:gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-vio/10 text-vio"><Globe size={16} /></span>
        <div className="min-w-0 flex-1 basis-[10rem]">
          <h3 className="text-[14px] font-black text-navy-deep">کشف از وب</h3>
          {(jobHistory?.length ?? 0) === 0 && (activeOwners?.length ?? 0) === 0 && (
            <p className="text-[10.5px] font-bold leading-5 text-mist">تأمین‌کنندگان آنلاین مرتبط با این نیاز از منبع‌های فعال پیدا و برای تأیید شما در صف گذاشته می‌شوند.</p>
          )}
        </div>
        <DiscoveryRunStatus job={metricsJob ?? job} live={running || !!demoJob} waiting={waiting} offpageFollowUp={offpageFollowUp} />
        {!hideDiscoverBtn && (
          <DiscoverActionButton agentMode={agentMode} job={job} waiting={waiting} running={running} queued={queued} preparePending={prepare.isPending} startPending={start.isPending} onAction={onDiscover} />
        )}
        {(waiting || (running && !job?.progress && !demoJob)) && (
          <button type="button" onClick={() => cancelTask.mutate()} disabled={cancelTask.isPending} className="shrink-0 px-2 py-1.5 text-[11px] font-black text-rose-deep">{waiting ? "لغو وظیفه" : "لغو"}</button>
        )}
      </header>
      {canViewSerper && serperUsage.data && serperUsage.data.provider !== "none" && (
        <SerperCreditsPanel data={serperUsage.data} compact />
      )}
      <DiscoveryHistoryPanel
        history={jobHistory ?? []}
        activeOwners={activeOwners ?? []}
        selectedJobId={selectedJobId ?? null}
        onSelectJob={onSelectJob ?? (() => {})}
        onOpenReport={onOpenReport}
      />

      {queued && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-vio/20 bg-vio/5 px-3 py-2 text-xs font-bold leading-6 text-navy-deep">
          <CalendarClock className="shrink-0 text-vio" size={17} />
          درخواست در صف ثبت شده و با آزاد شدن ظرفیت خودکار شروع می‌شود. می‌توانید این صفحه را ببندید.
        </p>
      )}
      <DiscoveryKpiGrid metrics={panelMetrics} />
      <QueryPhraseChips queries={q.data?.effectiveQueries ?? []} onEdit={() => setEditOpen(true)} />

      {vague && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-gold/12 px-3 py-2 text-[11.5px] font-bold text-gold-deep">
          <span className="min-w-0 flex-1">{vague}. عبارت دقیق بنویسید.</span>
          <button type="button" onClick={() => start.mutate({ force: true })} disabled={start.isPending} className="font-black underline">اجرا با همین عبارت</button>
        </div>
      )}

      {agentMode && (waiting || !job) && (
        <p className="rounded-2xl bg-vio/8 px-4 py-3 text-[11.5px] font-bold leading-6 text-navy">
          حالت «ایجنت کاربر» فعال است: بعد از زدن دکمه، در Claude/ChatGPT/Gemini خودتان (که به MCP وصل است) بگویید «وظایف کشف باز را انجام بده» یا پرامپت <b dir="ltr">discover_suppliers</b> را اجرا کنید. نتیجه و شرح روش کار همین‌جا در صف تأیید می‌آید.
        </p>
      )}
      {showStage && stageJob && (
        <DiscoveryStage job={stageJob} metricsInParent dock={stageDock} collapseWhenOffpageBackground={offpageFollowUp}
          onCancel={demoJob ? undefined : () => cancelTask.mutate()} cancelling={cancelTask.isPending} />
      )}
      {job && <PartialRunNotice job={job} />}
      <CompactResearchBanner candidates={q.data?.candidates ?? []} />
      {job && job.log.length > 0 && !running && (
        <FailureCard job={job} onFix={() => { setFixModels(true); prepare.mutate(); }} onEditPhrases={() => setEditOpen(true)} />
      )}
      {job && (
        <DiscoveryPanelDetails
          job={job}
          running={running}
          sourceChips={!job.progress && job.log.length > 0 ? <SourceChips job={job} /> : null}
          logContent={job.log.length > 0 && !running ? <JobLog log={job.log} /> : null}
        />
      )}
      <DiscoveryShortageModal
        open={shortageOpen && !!shortageJob}
        job={shortageJob && { ...shortageJob, progress: liveOffpageProgress(shortageJob.progress, scanCards(q.data), shortageJob.id) }}
        onClose={closeShortage}
        liveQueuedTotal={shortageLiveQuota}
        continuationFromPrior={continueFromJobId != null && shortageJob?.id === continueFromJobId}
        agentMode={agentMode}
        running={running || queued}
        continuePending={fillGapPrepare.isPending || start.isPending || prepare.isPending}
        onViewResults={() => { closeShortage(); onScrollToResults(); }}
        onContinueFill={shortageJob ? () => fillGapPrepare.mutate(shortageJob.id) : undefined}
      />
      <DiscoveryPlanModal plan={plan} focusModels={fixModels} starting={start.isPending} phrases={phrases} onSavePhrases={savePhrasesAndReplan} onClose={() => { if (!start.isPending) { phraseAiGen.current++; setPlan(null); setFixModels(false); setContinueFromJobId(null); setResultCount(RESULT_COUNT_DEFAULT); setAnalysisMode("smart"); } }} onSubmitAnswers={saveBrief} onChangeModels={changeModels} onStart={({ acceptedUsd, force }) => start.mutate({ force, acceptedUsd })} />

      <Modal open={editOpen} onClose={() => setEditOpen(false)} label="ویرایش عبارت‌های جست‌وجو">
        <div className="space-y-4">
          <h3 className="pe-10 text-[15px] font-black leading-7 text-navy-deep">ویرایش عبارت‌های جست‌وجو</h3>
          <PhraseEditor ctl={phrases} autoFocus />
          <FormActions>
            <button type="button" onClick={() => setEditOpen(false)} className="btn-ghost px-4 py-2 text-[12px]">بستن</button>
            <button type="button" onClick={() => savePhrasesOnly.mutate()} disabled={savePhrasesOnly.isPending || suggest.isPending} className="btn-triboon ms-auto px-5 py-2 text-[12px] disabled:opacity-60">{savePhrasesOnly.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
          </FormActions>
        </div>
      </Modal>
    </section>
  );
}
