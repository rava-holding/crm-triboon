import { retryParts, sectionIssue } from "../analysisFeedback";
import { useId, useState, type ReactNode } from "react";
import { BarChart3, Building2, ChevronDown, ExternalLink, FileText, Gauge, History, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Link } from "react-router";
import {
  BARTER_ELIGIBILITY_LABEL,
  DISCOVERY_ORIGIN_CARD_LABEL,
  isDiscoveryCrmCard,
  buildScoreTimeline,
  confidencePercentLabel,
  type CandidateEnrichmentState,
  type EnrichmentCompletionPlan,
  hasOffpageLinkEvidence, hasOffpageReviewCompleted, offpageExternalSeoSettled, manualSeoGrades, explainManualSeoGrade, explainManualSeoTotal, explainNeedFitScore, SEO_ANALYSIS_PARTS, enrichmentSectionsForSeoParts,
  faNum, formatPhone, type SupplierDetailDto,
  formatDiscoveryEngineFlagState,
  listUnverifiedOrWeakFindings,
  resolveNeedFitDisplay,
  resolveSalesOpportunityDisplay,
  resolveSeoHealthDisplay,
  shouldShowCrmTriboonPending,
  seoActivityStatusFromLegacy,
  offpageSalesBrief,
  offpageSeoUiState,
  type DiscoverySupplierContextDto,
  type ProfessionalSalesBrief,
  type SeoDiscoveryScores,
} from "@triboon/shared";
import { barterChipTone } from "../../lib/barter-chip-tone";
import { CrmTriboonPendingBanner } from "../CrmTriboonPendingBanner";
import { historicalBreakdown } from "../../lib/scoring";
import { sourceLabel } from "../../lib/scoring";
import { SiteFavicon } from "../SiteFavicon";
import { Chip, DetailModeToggle, HoverTip, ScoreRing } from "../ui";
import { criterionScorePercent } from "@triboon/shared";
import { ScoreExplain } from "../ScoreExplain";
import { ExternalReview, ExternalReviewRefreshButton, ExternalReviewReport } from "./ExternalReview";
import { CompanyProfile, StartResearch } from "../CompanyProfile";
import { SeoAnalysisPanel, BrokenLinkCheckPanel, OpenPageScorePanel } from "../SeoAnalysisPanel";
import { SeoDiscoveryScoreExplain } from "../SeoDiscoveryScoreExplain";
import { DiscoverySupplierInsights } from "../DiscoverySupplierInsights";
import { SourceLogo } from "../SourceLogos";
import { SupplierScoreTriplet } from "./SupplierScoreTriplet";
import { OpsHistoryChart } from "./OpsHistoryChart";
import { PARTS } from "../SeoAnalysisDialog";
import { SeoAnalysisButton } from "../SeoAnalysisButton";
import { ProfessionalSalesBriefPanel } from "../ProfessionalSalesBriefPanel";
import type { SeoBrokenLinkCheckField, SeoOpenPageScoreField, SeoAnalysisReport, SeoFacts, SeoPanelAiReview, SmartSalesRecommendation, BreakdownItem, SupplierDataSource, SupplierEvidenceReview, CompanyProfileDto, CandidateOrigin } from "@triboon/shared";

export type WebCandidateView = {
  id: number;
  name: string;
  domain: string;
  city: string | null;
  source: string;
  score: number;
  aiReason: string | null;
  breakdown: BreakdownItem[] | null;
  profile: CompanyProfileDto | null;
  dataSources?: SupplierDataSource[];
  evidenceReview?: SupplierEvidenceReview;
  seoSections?: CandidateEnrichmentState["sections"];
  seoFacts?: SeoFacts | null;
  seoNote?: string | null;
  seoAnalysis?: SeoAnalysisReport | null;
  seoAnalysisNote?: string | null;
  discoveryScores?: SeoDiscoveryScores | null;
  smartSalesRecommendation?: SmartSalesRecommendation | null;
  professionalSalesBrief?: ProfessionalSalesBrief | null;
  seoPanelAiReview?: SeoPanelAiReview | null;
  openPageScore?: SeoOpenPageScoreField | null;
  brokenLinkCheck?: SeoBrokenLinkCheckField | null;
  evidence?: string | null;
  foundBy?: { source: string; query: string; url?: string; title?: string; rank?: number }[];
  origin?: CandidateOrigin;
  existing?: boolean;
  agentLog?: { client: string | null; queries: string[]; sourcesVisited: string[]; steps: string[]; evidenceUrls: string[] } | null;
  supplierId?: string | null;
  leadId?: string | null;
  leadStage?: string | null;
};

export type InternalCandidateView = {
  supplierId: string | null;
  name: string;
  domain: string | null;
  score: number;
  scoreBreakdown?: BreakdownItem[] | null;
  products: string[];
  calls?: number;
  answered?: number;
  deals?: number;
};

type TabId = "summary" | "seo" | "history" | "scoring";

const TABS = [
  { id: "summary", label: "خلاصه", icon: FileText },
  { id: "seo", label: "تحلیل سئو", icon: Gauge },
  { id: "history", label: "سوابق", icon: History },
  { id: "scoring", label: "امتیازدهی", icon: BarChart3 },
] as const;

function CollapsibleBlock({
  title,
  hint,
  children,
  defaultOpen = false,
  quiet = false,
  tone = "default",
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  /** بدون کادر دوم؛ برای گزارشی که خودش داخل یک کارت است */
  quiet?: boolean;
  tone?: "default" | "warn" | "success";
}) {
  const ring =
    tone === "warn"
      ? "border-gold/20 bg-gold/[0.04]"
      : tone === "success"
        ? "border-growth/20 bg-growth/[0.04]"
        : "border-navy/10 bg-panel";
  return (
    <details className={quiet ? "group" : `group rounded-2xl border ${ring}`} open={defaultOpen}>
      <summary className={`flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden ${quiet ? "min-h-9 text-[12px] font-extrabold text-vio" : "min-h-12 px-4 py-3 text-[13px] font-black text-navy-deep"}`}>
        <span>{title}</span>
        {hint ? <span className="text-[11px] font-medium text-mist">{hint}</span> : null}
        <ChevronDown size={15} className="ms-auto shrink-0 text-mist transition-transform group-open:rotate-180" />
      </summary>
      <div className={quiet ? "pt-2" : "border-t border-navy/6 px-4 py-3"}>{children}</div>
    </details>
  );
}

function ProfileSection({
  title,
  subtitle,
  children,
  tone = "default",
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  tone?: "default" | "warn" | "success";
}) {
  const ring =
    tone === "warn" ? "border-gold/20 bg-gold/[0.04]" : tone === "success" ? "border-growth/20 bg-growth/[0.04]" : "border-navy/10 bg-panel";
  return (
    <section className={`rounded-2xl border p-4 sm:p-5 ${ring}`}>
      <header className="mb-3">
        <h4 className="text-sm font-black text-navy-deep">{title}</h4>
        {subtitle ? <p className="mt-1 text-xs font-medium leading-5 text-mist">{subtitle}</p> : null}
      </header>
      {children}
    </section>
  );
}

export function SupplierIntelligenceProfile({
  kind,
  web,
  internal,
  legacyScore,
  initialTab = "summary",
  requestId,
  features,
  supplierContext,
  supplierId,
  domain,
  onOpenLead,
  onClose,
}: {
  kind: "web" | "internal";
  web?: WebCandidateView;
  internal?: InternalCandidateView;
  legacyScore: number;
  initialTab?: TabId;
  requestId?: number;
  features?: {
    seoInsightsPhase2?: boolean;
    seoInsightsPhase3?: boolean;
    openPageScoreEnabled?: boolean;
    brokenLinkCheckEnabled?: boolean;
    scoringEngineV3?: boolean;
  };
  supplierContext?: DiscoverySupplierContextDto;
  supplierId: string | null;
  domain: string | null;
  onOpenLead: (leadId: string | null) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<TabId>(initialTab);
  const tabListId = useId();
  const tabs = TABS.filter((t) => t.id !== "seo" || kind === "web");
  const seoGrades = manualSeoGrades(web?.seoAnalysis, web?.seoFacts, web?.seoSections);
  const seoTotal = seoGrades.total;
  const ds = web?.discoveryScores;
  const needFit = resolveNeedFitDisplay(ds, legacyScore);
  const needFitWhy = explainNeedFitScore(ds, needFit.score ?? legacyScore, web?.breakdown ?? null);
  const seoWhy = explainManualSeoTotal(web?.seoAnalysis, web?.seoFacts, web?.seoSections);
  const displayName = web?.name || internal?.name || domain || "تأمین‌کننده";
  const history = domain ? supplierContext?.historyByDomain[domain] : undefined;
  const matchedId = supplierId ?? history?.supplierId ?? null;
  const bd = web ? historicalBreakdown(web.breakdown) : historicalBreakdown(null, internal?.scoreBreakdown);
  const crmDiscovery = isDiscoveryCrmCard({
    kind: kind === "internal" ? "internal" : "web",
    origin: web?.origin,
    existingSupplier: web?.existing,
  });

  return (
    <>
      <header className="shrink-0 border-b border-navy/10 bg-panel px-3 pt-3 sm:px-6 sm:pt-5">
        <div className="flex items-center gap-2 sm:gap-4">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface sm:size-12">
            {domain ? <SiteFavicon domain={domain} size={30} /> : <Building2 size={24} />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="line-clamp-2 [overflow-wrap:anywhere] text-sm leading-6 font-black text-navy-deep sm:text-lg" title={displayName}>{displayName}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold text-vio">
              {domain && <a href={`https://${domain}`} target="_blank" rel="noopener noreferrer" dir="ltr"
                className="inline-flex min-w-0 items-center gap-1 hover:underline">
                <span className="truncate">{domain}</span><ExternalLink size={13} className="shrink-0" />
              </a>}
              {matchedId && <Link to={`/suppliers/${matchedId}`} className="hover:underline">صفحهٔ تأمین‌کننده</Link>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 border-e border-navy/10 pe-2 sm:pe-4">
            <span className="hidden text-xs font-bold text-mist sm:block">تطابق با نیاز</span>
            {needFit.showRing && needFit.score != null
              ? <HoverTip text={needFitWhy} side="top" arrow><span className="inline-flex cursor-help" aria-label={`تطابق با نیاز ${needFit.label}`}><ScoreRing size={44} stroke={4} score={needFit.score} /></span></HoverTip>
              : <span className="max-w-20 text-center text-xs font-bold text-mist">{needFit.label}</span>}
          </div>
          {seoTotal != null && <div className="flex shrink-0 items-center gap-1 text-xs font-bold text-mist">
            سئو <HoverTip text={seoWhy} side="top" arrow><span className="inline-flex cursor-help"><ScoreRing size={40} stroke={4} score={seoTotal} /></span></HoverTip>
          </div>}
          <DetailModeToggle />
          <button type="button" onClick={onClose} aria-label="بستن" className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-mist transition hover:text-navy">
            <X size={18} />
          </button>
        </div>
        <nav className="my-3 flex gap-1 rounded-2xl bg-surface p-1 sm:mt-5" role="tablist" aria-label="اطلاعات تأمین‌کننده">
          {tabs.map(({ id, label, icon: Icon }, index) => (
            <button type="button" key={id} role="tab" tabIndex={tab === id ? 0 : -1}
              aria-selected={tab === id} id={`${tabListId}-${id}`} aria-controls={`${tabListId}-panel`}
              onClick={() => setTab(id)}
              onKeyDown={(e) => {
                const next = e.key === "ArrowLeft" ? index + 1 : e.key === "ArrowRight" ? index - 1
                  : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
                if (next == null) return;
                e.preventDefault();
                const target = tabs[(next + tabs.length) % tabs.length].id;
                setTab(target);
                document.getElementById(`${tabListId}-${target}`)?.focus();
              }}
              className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border text-xs font-extrabold sm:text-sm ${tab === id ? "border-growth/30 bg-panel shadow-sm text-growth-deep" : "border-transparent text-mist hover:bg-surface/60"}`}>
              <Icon size={16} className="hidden sm:block" />{label}
            </button>
          ))}
        </nav>
      </header>

      <div key={tab} role="tabpanel" id={`${tabListId}-panel`} aria-labelledby={`${tabListId}-${tab}`} tabIndex={0}
        className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-ink-2 p-3 text-[13px] leading-6 [overflow-wrap:anywhere] focus-visible:outline-offset-[-3px] sm:p-5">
        {tab === "summary" && <SummaryTab kind={kind} web={web} internal={internal} bd={bd} requestId={requestId} crmDiscovery={crmDiscovery} />}
        {tab === "seo" && web && (
          <SeoTab web={web} requestId={requestId} />
        )}
        {tab === "history" && (
          <HistoryTab domain={domain} supplierId={matchedId} supplierContext={supplierContext} ds={ds} kind={kind} internal={internal} web={web} onOpenLead={onOpenLead} />
        )}
        {tab === "scoring" && (
          <>
            {ds && <ProfileStatusChips ds={ds} needFitUsesV3={needFit.usesV3NeedFit} legacyOperational={needFit.legacyOperationalScore} liveV3={features?.scoringEngineV3} />}
            <ScoringTab legacyScore={legacyScore} bd={bd} ds={ds} web={web} kind={kind} requestId={requestId} candidateId={web?.id} />
          </>
        )}
      </div>
    </>
  );
}

function InternalOverview({ item, showProfile }: { item: InternalCandidateView; showProfile: boolean }) {
  const { supplierId } = item;
  const supplier = useQuery({
    queryKey: ["suppliers", "detail", supplierId],
    queryFn: () => api<SupplierDetailDto>(`/suppliers/${supplierId}`),
    enabled: !!supplierId,
    retry: false,
  });
  const data = supplier.data;
  const products = item.products.length ? item.products : data?.products ?? [];
  const phones = data?.contacts?.filter((c) => c.phone) ?? [];
  return (
    <>
      {data?.doNotContact && <p className="font-bold text-rose-deep">برای این تأمین‌کننده «تماس نگیرید» ثبت شده است.</p>}
      {item.calls != null && (
        <dl className="grid grid-cols-3 gap-2 text-center">
          {[["تماس", item.calls], ["پاسخ", item.answered], ["توافق", item.deals]].map(([label, count]) => (
            <div key={label} className="rounded-2xl border border-navy/10 bg-panel py-3">
              <dt className="text-xs font-bold text-mist">{label}</dt>
              <dd className="mt-1 text-lg font-black">{count == null ? "—" : faNum(count)}</dd>
            </div>
          ))}
        </dl>
      )}
      <ProfileSection title="راه‌های ارتباطی">
        {!supplierId ? <p>این نتیجه هنوز به پروندهٔ تأمین‌کننده متصل نیست.</p>
          : supplier.isPending ? <p role="status">در حال دریافت اطلاعات تماس…</p>
          : supplier.isError ? <button type="button" className="font-bold underline" onClick={() => void supplier.refetch()}>دریافت دوبارهٔ اطلاعات تماس</button>
          : phones.length ? (
            <ul className="divide-y divide-navy/10">
              {phones.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{[c.name, c.role].filter(Boolean).join(" · ") || "تلفن"}</span>
                  <a className="font-extrabold text-vio hover:underline" dir="ltr" href={`tel:${c.phone}`}>{formatPhone(c.phone!)}</a>
                </li>
              ))}
            </ul>
          ) : <p className="text-mist">شماره‌ای در مخاطبان ثبت نشده است.</p>}
        {showProfile && data?.profile && <CollapsibleBlock title="معرفی و اطلاعات سایت"><CompanyProfile discovery profile={data.profile} /></CollapsibleBlock>}
      </ProfileSection>
      {products.length > 0 && (
        <ProfileSection title="محصولات و خدمات">
          <div className="flex flex-wrap gap-2">{products.map((p) => <Chip key={p} tone="navy">{p}</Chip>)}</div>
        </ProfileSection>
      )}
    </>
  );
}

function SummaryTab({
  kind,
  web,
  internal,
  bd,
  requestId,
  crmDiscovery,
}: {
  kind: "web" | "internal";
  web?: WebCandidateView;
  internal?: InternalCandidateView;
  bd: BreakdownItem[] | null;
  requestId?: number;
  crmDiscovery?: boolean;
}) {
  const bdForSummary = bd?.filter((b) => b.kind !== "seo_activity") ?? null;
  const weak = listUnverifiedOrWeakFindings(bdForSummary, kind === "web" ? web?.evidenceReview : undefined);

  return (
    <>
      {web && (
        <ProfileSection title="معرفی شرکت">
          {web.profile ? (
            <>
              <CompanyProfile discovery profile={web.profile} requestId={requestId} />
              {crmDiscovery && requestId ? (
                <div className="mt-2 border-t border-navy/8 pt-2">
                  <StartResearch domain={web.domain} name={web.name} requestId={requestId} compact again minimal />
                </div>
              ) : null}
            </>
          ) : (
            <StartResearch domain={web.domain} name={web.name} requestId={requestId} compact again={crmDiscovery} minimal={crmDiscovery} />
          )}
        </ProfileSection>
      )}
      {internal && !web && internal.domain && requestId && (
        <ProfileSection title="معرفی شرکت">
          <StartResearch domain={internal.domain} name={internal.name} requestId={requestId} compact again minimal />
        </ProfileSection>
      )}
      {internal && <InternalOverview item={internal} showProfile={!web} />}

      {web && (web.foundBy?.length || web.evidence) && (
        <ProfileSection title="چرا پیشنهاد شده؟" tone="success">
          <div className="space-y-2 text-xs leading-6">
            {(web.foundBy?.[0]?.title || web.evidence) && <p>عنوان نتیجه · {web.foundBy?.[0]?.title || web.evidence}</p>}
            {web.foundBy?.map((hit, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-panel px-2">جست‌وجو · {hit.query}</span>
                <span>{hit.source}{hit.rank ? " · رتبه " + faNum(hit.rank) : ""}</span>
                {hit.url && /^https?:\/\//i.test(hit.url) && (
                  <a className="font-bold text-vio hover:underline" target="_blank" rel="noopener noreferrer" href={hit.url}>مشاهدهٔ صفحه ↗</a>
                )}
              </div>
            ))}
          </div>
        </ProfileSection>
      )}

      {weak.length > 0 && (
        <CollapsibleBlock title="موارد نیازمند بررسی" tone="warn" hint={`${faNum(weak.length)} مورد`}>
          <ul className="space-y-2 text-[13px] font-medium leading-6 text-gold-deep">
            {weak.map((w) => (
              <li key={w} className="flex gap-2">
                <span aria-hidden>○</span>
                <span>{w}</span>
              </li>
            ))}
          </ul>
        </CollapsibleBlock>
      )}
      {kind === "web" && web?.evidenceReview?.documentedNotes?.length ? (
        <CollapsibleBlock title="یادداشت‌های اعتبارسنجی">
          <ul className="space-y-1.5 text-[13px] font-medium leading-6 text-navy/85">
            {web.evidenceReview.documentedNotes.map((n) => (
              <li key={n}>• {n}</li>
            ))}
          </ul>
        </CollapsibleBlock>
      ) : null}

      {kind === "web" && web?.professionalSalesBrief && (
        <CollapsibleBlock title="گزارش تخصصی فروش">
          <ProfessionalSalesBriefPanel brief={web.professionalSalesBrief} />
        </CollapsibleBlock>
      )}

      {kind === "web" && (() => {
        const sources = web?.dataSources?.filter((d) => d.present && d.id !== "seo_check") ?? [];
        return sources.length > 0 ? (
        <CollapsibleBlock title="منابع دادهٔ امتیاز" hint={`${faNum(sources.length)} مورد`}>
          <div className="flex flex-wrap gap-1.5">
            {sources.map((d) => (
              <Chip key={d.id} tone={d.id === "ai_scoring" ? "vio" : "mist"}>{d.label}</Chip>
            ))}
          </div>
        </CollapsibleBlock>
        ) : null;
      })()}
      {kind === "web" && web?.agentLog && (
        <details className="rounded-xl border border-navy/8 bg-surface/40 p-3 text-xs font-bold text-navy">
          <summary className="cursor-pointer font-black text-mist">لاگ ایجنت کشف (جزئیات فنی)</summary>
          <div className="mt-2 space-y-1">
            <div><b>ایجنت:</b> {web.agentLog.client ?? "—"}</div>
            <div><b>جست‌وجوها:</b> {web.agentLog.queries.join("، ")}</div>
            {web.agentLog.sourcesVisited.length > 0 && <div><b>منبع‌ها:</b> <span dir="ltr">{web.agentLog.sourcesVisited.join(" · ")}</span></div>}
          </div>
        </details>
      )}
      {kind === "web" && web?.origin && (
        <p className="text-xs font-bold text-mist">منبع کشف: {DISCOVERY_ORIGIN_CARD_LABEL[web.origin]}</p>
      )}
    </>
  );
}

function MetricBar({ label, value, max = 100, warning = false }: {
  label: string; value: number; max?: number; warning?: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex justify-between gap-3 text-xs font-bold text-navy-deep">
        <span>{label}</span><span className="shrink-0">{faNum(value)} از {faNum(max)}</span>
      </div>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-navy/10">
        <div className={warning ? "h-full rounded-full bg-gold" : "h-full rounded-full bg-growth"}
          style={{ width: Math.min(100, Math.max(0, value / max * 100)) + "%" }} />
      </div>
    </div>
  );
}

const OFFPAGE_TONE: Record<string, string> = {
  grey: "bg-surface text-mist",
  blue: "bg-sky/15 text-sky-deep",
  yellow: "bg-gold/15 text-gold-deep",
  "green-light": "bg-growth/12 text-growth-deep",
  "green-deep": "bg-growth text-white",
  orange: "bg-amber/15 text-amber-deep",
  red: "bg-rose/15 text-rose-deep",
};

export function SeoTab({ web, requestId }: { web: WebCandidateView; requestId?: number }) {
  const state = web.seoSections ?? {};
  const linksMeasured = hasOffpageReviewCompleted(web.seoFacts);
  const linksEvident = hasOffpageLinkEvidence(web.seoFacts);
  const grades = manualSeoGrades(web.seoAnalysis, web.seoFacts, state);
  const act = seoActivityStatusFromLegacy({ seo: web.seoFacts ?? undefined, seoNote: web.seoNote });
  const { referringHosts, reportageHosts, opr, ahrefsDr } = web.seoFacts ?? {};
  return (
    <div className="space-y-3">
      {SEO_ANALYSIS_PARTS.map((part) => {
        const { title, hint, icon: Icon } = PARTS[part];
        const external = part === "off_page" && (linksEvident || offpageExternalSeoSettled(web.seoFacts, state)) && !retryParts(state, web.seoFacts).includes(part);
        const offUi = part === "off_page" ? offpageSeoUiState(web.seoFacts, web.seoNote) : null;
        const opsTail = part === "off_page" && (!!web.openPageScore?.value || state.open_page_score?.status === "done");
        const results = external ? [{ status: "done" as const, error: undefined }]
          : enrichmentSectionsForSeoParts([part]).map((id) => state[id]);
        const completed = results.filter((r) => r?.status === "done" || (r?.status === "skipped" && r.fromCache)).length;
        const done = completed > 0 || (part === "off_page" && linksMeasured);
        const complete = done && completed === results.length && !results.some(sectionIssue);
        const failed = results.find(sectionIssue);
        return (
          <section key={part} aria-label={title} className="rounded-2xl border border-navy/10 bg-panel p-3.5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-growth/10 text-growth-deep"><Icon size={20} /></span>
              <div className="min-w-[8rem] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-black text-navy-deep">{title}</h4>
                  {grades[part] != null && (
                    <HoverTip text={explainManualSeoGrade(part, web.seoAnalysis, web.seoFacts)} side="top" arrow>
                      <span className="cursor-help text-xs font-black text-vio">امتیاز {faNum(grades[part]!)} از ۱۰۰</span>
                    </HoverTip>
                  )}
                  <span className={`rounded-full px-2 py-1 text-[11px] font-bold ${offUi ? (offUi.quality === "zero_verified" ? "bg-surface/80 text-navy-deep" : OFFPAGE_TONE[offUi.tone] ?? OFFPAGE_TONE.grey) : complete ? "bg-growth/10 text-growth-deep" : failed ? "bg-gold/10 text-gold-deep" : "bg-surface text-mist"}`}>
                    {offUi ? offUi.headline : complete ? "✓ تکمیل شد" : done ? "گزارش جزئی" : failed ? "ناموفق" : "بدون گزارش"}
                  </span>
                </div>
                <p className="text-xs font-medium leading-5 text-mist">{part === "off_page" && offUi ? (offUi.quality === "zero_verified" ? "جست‌وجو انجام شد؛ در منابع بررسی‌شده لینکی تأیید نشد." : offUi.headline) : external ? "بک‌لینک و رپورتاژ بررسی شد" : part === "off_page" && linksMeasured ? "بررسی offpage ثبت شد؛ شواهد لینک در دسترس نیست." : hint}</p>
              </div>
              {part === "off_page" && (web.seoFacts?.scan || linksMeasured || web.seoNote) && requestId ? (
                <ExternalReviewRefreshButton web={web} requestId={requestId} />
              ) : (
                requestId && !external && !(part === "off_page" && web.seoFacts?.scan) && (
                  <SeoAnalysisButton sections={state} seoFacts={web.seoFacts} initialPart={part} requestId={requestId} candidateId={web.id} name={web.name} domain={web.domain} />
                )
              )}
            </div>
            {failed && part !== "off_page" && <p className="mt-2 text-xs font-bold text-gold-deep">{failed.error || "تحلیل انجام نشد. دوباره تلاش کنید."}</p>}
            {part === "off_page" && (web.seoFacts?.scan || linksMeasured || web.seoNote) && (
              <ExternalReview web={web} />
            )}
            {done && (
              <div className="mt-3 space-y-3">
                {external && part !== "off_page" ? <div className="flex flex-wrap gap-3 text-xs font-bold text-navy">
                  <span>{faNum(referringHosts!)} دامنهٔ ارجاع‌دهنده</span>
                  <span>{faNum(reportageHosts!)} دامنهٔ رپورتاژ</span>
                </div> : part !== "off_page" ? <MetricBar label="بررسی‌های تکمیل‌شده" value={completed} max={results.length} /> : null}
                {part === "off_page" && (external || state.backlink_evidence?.status === "done") && <>
                  {opr != null && !web.seoFacts?.offpageProviders && <MetricBar label="Open PageRank" value={opr} max={10} />}
                  {ahrefsDr != null && !web.seoFacts?.offpageProviders && <MetricBar label="Ahrefs DR" value={ahrefsDr} />}
                </>}
              <CollapsibleBlock quiet title="مشاهدهٔ گزارش">
                {part === "on_page" && state.on_page_seo?.status === "done" && web.seoAnalysis &&
                  <SeoAnalysisPanel report={web.seoAnalysis} siteDomain={web.domain} part={part} />}
                {part === "technical" && <>
                  {state.technical_seo?.status === "done" && web.seoAnalysis && <SeoAnalysisPanel report={web.seoAnalysis} siteDomain={web.domain} part={part} />}
                  {state.broken_links?.status === "done" && <BrokenLinkCheckPanel field={web.brokenLinkCheck} autoOnly />}
                </>}
                {part === "off_page" && <>
                  {(web.seoFacts?.scan || external || state.backlink_evidence?.status === "done") && (
                    <div className="space-y-3">
                      <ExternalReviewReport web={web} />
                      {linksMeasured && !linksEvident && offUi?.quality === "zero_verified" && (
                        <p className="text-xs font-medium text-navy-deep">
                          امتیاز عددی نمایش داده نمی‌شود چون هیچ لینک یا رپورتاژی تأیید نشده است.
                        </p>
                      )}
                      {!web.seoFacts?.scan && <p>{seoActivityLabel(act)}</p>}
                      <BacklinkBlock web={web} />
                      {web.seoFacts?.coverage && (
                        <p className="text-xs text-mist">
                          {faNum(web.seoFacts.coverage.successful)} از {faNum(web.seoFacts.coverage.queries)} جست‌وجو موفق ·
                          {" "}{faNum(web.seoFacts.coverage.pages)} صفحه خوانده شد
                        </p>
                      )}
                      <OffpageReportExtras facts={web.seoFacts} domain={web.domain} brand={web.name} />
                      {opsTail && <OpsOffpageTail field={web.openPageScore} />}
                    </div>
                  )}
                  {opsTail && !(web.seoFacts?.scan || external || state.backlink_evidence?.status === "done") && (
                    <OpsOffpageTail field={web.openPageScore} />
                  )}
                </>}
              </CollapsibleBlock>
              </div>
            )}
            {opsTail && !done && (
              <div className="mt-3">
                <OpsOffpageTail field={web.openPageScore} />
              </div>
            )}
          </section>
        );
      })}
      {web.seoPanelAiReview ? (
        <ProfileSection title="مرور هوشمند" subtitle="بر اساس شواهد همین اجرا" tone="success">
          <p className="text-[13px] font-medium leading-6 text-navy-deep">{web.seoPanelAiReview.summary}</p>
          {web.seoPanelAiReview.onPage ? (
            <p className="mt-2 text-xs font-bold leading-5 text-navy/90"><span className="text-mist">On-page: </span>{web.seoPanelAiReview.onPage}</p>
          ) : null}
          {web.seoPanelAiReview.offPage ? (
            <p className="mt-1 text-xs font-bold leading-5 text-navy/90"><span className="text-mist">بک‌لینک/رپورتاژ: </span>{web.seoPanelAiReview.offPage}</p>
          ) : null}
          {web.seoPanelAiReview.needFitNote ? (
            <p className="mt-1 text-xs font-bold leading-5 text-navy/90"><span className="text-mist">تطابق نیاز: </span>{web.seoPanelAiReview.needFitNote}</p>
          ) : null}
          {web.seoPanelAiReview.cautions.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 ps-4 text-xs font-bold text-gold-deep">
              {web.seoPanelAiReview.cautions.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          ) : null}
        </ProfileSection>
      ) : null}
    </div>
  );
}

function OpsOffpageTail({ field }: { field?: WebCandidateView["openPageScore"] }) {
  const history = field?.value?.history;
  return (
    <div className="space-y-3 border-t border-navy/8 pt-3">
      <OpenPageScorePanel field={field} autoOnly />
      {history?.length ? <OpsHistoryChart history={history} /> : null}
    </div>
  );
}

function relTypeLabel(rel?: string) {
  const m: Record<string, string> = { followed: "دنبال‌شونده", nofollow: "nofollow", sponsored: "اسپانسرد", ugc: "UGC" };
  return rel ? m[rel] ?? rel : "نامشخص";
}

/** جزئیات گزارش off-page که در DB هست ولی در خلاصهٔ بالا جا نمی‌شود */
function OffpageReportExtras({ facts, domain, brand }: { facts?: SeoFacts | null; domain: string; brand?: string | null }) {
  if (!facts) return null;
  const brief = offpageSalesBrief({
    domain,
    brand,
    samples: facts.samples,
    inferredNotes: facts.seoEvidence?.inferredNotes,
  });
  const documented = (facts.samples?.length ?? 0) === 0 ? (facts.seoEvidence?.documentedNotes ?? []) : [];
  const hasBody = brief.summary.length > 0 || documented.length > 0;
  if (!hasBody) return null;
  return (
    <div className="space-y-3 border-t border-navy/8 pt-3">
      <p className="text-[12px] font-bold leading-6 text-navy-deep">{brief.summary}</p>
      {brief.mentions.length > 0 && (
        <div>
          <h5 className="text-[11px] font-extrabold text-navy-deep">معرفی بدون لینک تأییدشده</h5>
          <ul className="mt-2 space-y-1.5 text-[11px] font-bold leading-5 text-navy/85">
            {brief.mentions.map((m) => (
              <li key={`${m.host}:${m.title}`}>{m.host} — {m.title}</li>
            ))}
          </ul>
        </div>
      )}
      {brief.unread.length > 0 && (
        <p className="text-[11px] font-medium text-mist">{faNum(brief.unread.length)} صفحه خوانده نشد یا پاسخ خطا داد.</p>
      )}
      {documented.length > 0 && (
        <ul className="space-y-1.5 text-[11px] font-bold leading-5 text-navy/85">
          {documented.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      {brief.unrelated.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[11px] font-bold text-mist">نتایج نامرتبط جست‌وجو ({faNum(brief.unrelated.length)})</summary>
          <ul className="mt-2 space-y-1.5 text-[11px] font-medium leading-5 text-mist">
            {brief.unrelated.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function BacklinkBlock({ web, compact }: { web: WebCandidateView; compact?: boolean }) {
  const samples = web.seoFacts?.samples ?? [];
  return (
    <div dir="rtl" className="text-start text-[12.5px] font-medium leading-6 text-navy/90">
      {web.seoNote && !web.seoFacts && (
        <p className="mb-2 text-xs font-bold text-gold-deep">{web.seoNote}</p>
      )}
      {samples.length > 0 && (
        <ul className="space-y-2">
          {[...samples].sort((a, b) => Number(b.type === "reportage") - Number(a.type === "reportage")).map((s) => (
            <li key={`${s.host}:${s.url}`} className="rounded-xl bg-surface/70 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-extrabold text-navy-deep">{s.host}</span>
                <Chip tone={s.type === "reportage" ? "vio" : "mist"}>{s.type === "reportage" ? "رپورتاژ" : "لینک"}</Chip>
                {!compact && <Chip tone="mist">{relTypeLabel(s.rel)}</Chip>}
              </div>
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="mt-1 block truncate text-[11.5px] text-vio hover:underline" title={s.url}>
                {s.articleTitle?.trim() || (() => {
                  try {
                    const u = new URL(s.url);
                    return `${u.host}${decodeURIComponent(u.pathname).slice(0, 64)}`;
                  } catch { return s.url; }
                })()}
              </a>
              {!compact && (s.anchorText != null && s.anchorText !== "") && <p className="mt-1 text-[11.5px] leading-5 text-mist">لنگر: {s.anchorText}</p>}
              {!compact && s.publicationDate && <p className="text-[11px] leading-5 text-mist">انتشار: {s.publicationDate}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HistoryTab({
  domain,
  supplierId,
  supplierContext,
  ds,
  kind,
  internal,
  web,
  onOpenLead,
}: {
  domain: string | null;
  supplierId: string | null;
  supplierContext?: DiscoverySupplierContextDto;
  ds: SeoDiscoveryScores | null | undefined;
  kind: "web" | "internal";
  internal?: InternalCandidateView;
  web?: WebCandidateView;
  onOpenLead: (id: string | null) => void;
}) {
  const purchases = ds?.tribunePurchases;
  const crmPending = shouldShowCrmTriboonPending(purchases);

  return (
    <div className="space-y-3">
      <ProfileSection title="کشف و پایپ‌لاین">
        {(domain && supplierContext?.historyByDomain[domain]?.webDiscoveryCount) || (supplierId && supplierContext?.pipelineBySupplier[supplierId]?.length)
          ? <DiscoverySupplierInsights compact domain={domain} supplierId={supplierId} context={supplierContext} onOpenLead={onOpenLead} />
          : <p className="text-mist">سابقه‌ای برای نمایش در دسترس نیست.</p>}
      </ProfileSection>
      {kind === "internal" && internal?.calls != null && (
        <ProfileSection title="تماس داخلی">
          <p className="text-xs font-bold text-navy/85">
            {internal!.calls ? `${faNum(internal!.answered ?? 0)} از ${faNum(internal!.calls)} تماس پاسخ داده` : "بدون سابقهٔ تماس"}
            {internal!.deals ? ` · ${faNum(internal!.deals)} توافق` : ""}
          </p>
        </ProfileSection>
      )}
      <ProfileSection title="خرید از تریبون">
        {crmPending ? (
          <CrmTriboonPendingBanner />
        ) : purchases?.status === "none" ? (
          <p className="text-xs font-bold text-navy/85">بدون خرید ثبت‌شده از تریبون (تأییدشده از CRM).</p>
        ) : purchases?.status === "known" ? (
          <p className="text-xs font-bold text-navy/85">
            {faNum(purchases.purchaseCount ?? 0)} خرید
            {purchases.serviceTypes.length ? ` · ${purchases.serviceTypes.join("، ")}` : ""}
          </p>
        ) : (
          <p className="text-gold-deep">اطلاعات خرید از CRM در دسترس نیست.</p>
        )}
      </ProfileSection>
      {ds && (
        <ProfileSection title="تهاتر">
          <Chip tone={barterChipTone(ds.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[ds.barterEligibility]}</Chip>
          <p className="mt-2 text-[13px] font-medium leading-6 text-navy/75">{ds.barterReason}</p>
        </ProfileSection>
      )}
      {kind === "web" && (web?.foundBy?.length ?? 0) > 0 && (
        <CollapsibleBlock title="جست‌وجوی کشف" hint={`${faNum([...new Set(web!.foundBy!.map((f) => f.query))].length)} عبارت`}>
          <ul className="space-y-1.5 text-xs font-bold text-mist">
            {[...new Map(web!.foundBy!.map((f) => [f.query, f.source])).entries()].map(([q, src]) => (
              <li key={q} className="flex flex-wrap items-center gap-1.5">
                <Chip tone="mist">{q}</Chip>
                <span>از {sourceLabel(src)}</span>
              </li>
            ))}
          </ul>
        </CollapsibleBlock>
      )}
      {kind === "web" && web?.source && (
        <CollapsibleBlock title="کانال‌های کشف">
          <div className="flex flex-wrap gap-1">
            {web!.source.split("+").filter((src) => src !== "internal" && src !== "history").map((src) => (
              <span key={src} className="inline-flex items-center gap-1 rounded-md bg-surface/70 px-1.5 py-0.5 text-xs font-bold text-mist">
                <SourceLogo source={src === "serpapi" ? "google" : src} size={11} />
                {sourceLabel(src)}
              </span>
            ))}
          </div>
        </CollapsibleBlock>
      )}
    </div>
  );
}

function SalesEvidence({ scores }: { scores: SeoDiscoveryScores }) {
  const sales = scores.scoreFamilies?.salesOpportunity;
  if (!sales) return null;
  const score = sales.displayScore;
  const priority = score == null ? "اطلاعات ناکافی" : score >= 75 ? "بالا" : score >= 50 ? "متوسط" : "پایین";
  const evidence = sales.criteriaBreakdown.filter(row => row.state === "measured" && row.value != null);
  const ads = evidence.some(row => row.key === "advertising");
  const service = ads ? "رپورتاژ در رسانه‌های مکمل" : "بررسی فرصت انتشار محتوا";
  const blocked = scores.barterEligibility === "disallowed";
  return (
    <section className="space-y-3 rounded-2xl border border-vio/20 bg-vio/5 p-4 text-xs leading-6 text-navy">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-black text-navy-deep">اولویت پیگیری فروش · {blocked ? "تهاتر ممنوع" : priority}</h4>
        {score != null && <span className="font-bold text-vio">{confidencePercentLabel(sales.confidence, true)}</span>}
      </div>
      {!blocked && score != null && evidence.some(row => row.key === "commercial") && (
        <p>خدمت قابل بررسی · <b>{service}</b></p>
      )}
      {scores.barterEligibility === "manager_review" && <p>تهاتر نیاز به تأیید مدیر دارد.</p>}
      <details>
        <summary className="cursor-pointer font-bold text-vio">شواهد و دلیل امتیاز</summary>
        <ul className="mt-2 divide-y divide-navy/10 rounded-xl bg-panel px-3">
          {sales.criteriaBreakdown.map(row => (
            <li key={row.key} className="py-2">
              <div className="flex justify-between gap-2 font-bold">
                <span>{row.label}</span>
                <span>{row.state === "measured" && row.value != null ? faNum(row.value) + " از ۱۰۰" : "خارج از محاسبه"}</span>
              </div>
              <p className="text-mist">{row.note}</p>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function ScoringTab({
  legacyScore,
  bd,
  ds,
  web,
  kind,
  requestId,
  candidateId,
}: {
  legacyScore: number;
  bd: BreakdownItem[] | null;
  ds: SeoDiscoveryScores | null | undefined;
  web?: WebCandidateView;
  kind: "web" | "internal";
  requestId?: number;
  candidateId?: number;
}) {
  const needFit = resolveNeedFitDisplay(ds, legacyScore);
  const enrichQ = useQuery({
    queryKey: ["candidate-enrichment", requestId, candidateId],
    queryFn: () =>
      api<{ enrichment: CandidateEnrichmentState; plan: EnrichmentCompletionPlan }>(
        `/discovery/${requestId}/candidates/${candidateId}/enrichment`,
      ),
    enabled: !!(requestId && candidateId),
  });
  const criteria = (bd ?? []).flatMap((item) => {
    const value = criterionScorePercent(item);
    return item.skipped || value == null || item.mode !== "bonus" ? [] : [{ item, value }];
  }).sort((a, b) => b.value - a.value);
  const seoRequested = !web || !!web.seoAnalysis || Object.entries(web.seoSections ?? {}).some(([key, r]) =>
    r?.status === "done" && ["on_page_seo", "technical_seo", "open_page_score", "broken_links", "backlink_evidence"].includes(key));
  const timeline = buildScoreTimeline(ds ?? undefined, enrichQ.data?.enrichment);
  return (
    <>
      {timeline.length > 1 && (
        <ProfileSection title="تغییر امتیاز پس از بررسی" tone="warn">
          <ul className="space-y-2 text-[13px] font-medium leading-6 text-navy/85">
            {timeline.map((t) => (
              <li key={t.kind + (t.at ?? "")}>
                <span className="text-navy-deep">{t.label}</span>
                {t.at && <span className="text-mist"> · {t.at.slice(0, 10)}</span>}
                <span className="block text-xs text-mist">
                  سلامت سئو: {resolveSeoHealthDisplay(t.scores).label} · فرصت فروش: {resolveSalesOpportunityDisplay(t.scores).label}
                </span>
              </li>
            ))}
          </ul>
        </ProfileSection>
      )}
      <ProfileSection title="شاخص‌های امتیازدهی">
        <SupplierScoreTriplet seoRequested={seoRequested} legacyScore={legacyScore} discoveryScores={ds} seoPhase2={!!ds} size="drawer" seoNote={web?.seoNote} />
        {needFit.usesV3NeedFit && <p className="mt-2 text-xs text-mist">امتیاز عملیاتی {faNum(needFit.legacyOperationalScore)}</p>}
      </ProfileSection>

      {ds && <SalesEvidence scores={ds} />}
      {criteria.length > 0 && (
        <ProfileSection title="عملکرد در معیارها" subtitle="درصد تحقق هر معیار پیش از اعمال وزن">
          <div className="grid gap-3 sm:grid-cols-2">
            {criteria.map(({ item, value }) => (
              <div key={item.id} className="rounded-xl bg-surface p-3">
                <MetricBar label={item.label} value={value} warning={value < 50} />
                {item.note && <p className="mt-2 text-xs leading-5 text-mist">{item.note}</p>}
              </div>
            ))}
          </div>
        </ProfileSection>
      )}
      {bd?.length ? (
        <CollapsibleBlock title="ریز معیارهای امتیاز" hint={`${faNum(bd.length)} مورد`}>
          <ScoreExplain score={legacyScore} breakdown={bd} dataSources={kind === "web" ? web?.dataSources : undefined} seoNote={kind === "web" ? web?.seoNote : undefined} />
        </CollapsibleBlock>
      ) : null}

      {ds && (
        <CollapsibleBlock title="شاخص‌های پیشرفته سئو/فروش">
          <SeoDiscoveryScoreExplain scores={ds} legacyScore={legacyScore} />
          {ds.scoreFamilies?.scoringEngineVersion === "v3" && (
            <p className="mt-2 text-xs font-bold text-mist">
              موتور {ds.scoreFamilies.scoringEngineVersion} · اعتبار need fit: {confidencePercentLabel(ds.scoreFamilies.needFit.confidence, true)}
            </p>
          )}
          {enrichQ.data?.plan.sections.some((s) => s.id === "backlink_evidence" && s.completeness === "incomplete") && requestId && candidateId ? (
            <p className="mt-2 text-xs font-bold text-vio">
              بررسی بک‌لینک‌ها کامل نیست. در کارت تأمین‌کننده، تحلیل سئوی خارجی را انتخاب کنید.
            </p>
          ) : null}
        </CollapsibleBlock>
      )}

      {kind === "web" && web?.evidenceReview && (
        <ProfileSection title="قدرت شواهد">
          <p className="text-[13px] font-extrabold text-navy-deep">
            {web.evidenceReview.status === "strong"
              ? "شواهد قوی — می‌توان با اطمینان بیشتری پیش رفت"
              : web.evidenceReview.status === "partial"
                ? "شواهد جزئی — تماس یا تکمیل سئو توصیه می‌شود"
                : "نیازمند بررسی کارشناس — قبل از تعهد به مشتری"}
          </p>
        </ProfileSection>
      )}
    </>
  );
}

function ProfileStatusChips({
  ds,
  needFitUsesV3,
  legacyOperational,
  liveV3,
}: {
  ds: SeoDiscoveryScores;
  needFitUsesV3: boolean;
  legacyOperational: number;
  liveV3?: boolean;
}) {
  const conf = ds.scoreFamilies?.needFit?.confidence ?? ds.analysisConfidence;
  const eng = formatDiscoveryEngineFlagState(!!liveV3, ds.scoreFamilies?.scoringEngineVersion ?? null);
  return (
    <details className="mt-3 rounded-xl border border-navy/8 bg-surface/40 px-3 py-2 text-xs font-bold">
      <summary className="cursor-pointer list-none font-black text-mist [&::-webkit-details-marker]:hidden">
        اطمینان، تهاتر و نسخهٔ موتور امتیازدهی
      </summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <Chip tone="mist">{confidencePercentLabel(conf, !!ds.scoreFamilies)}</Chip>
        <Chip tone={barterChipTone(ds.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[ds.barterEligibility]}</Chip>
        <Chip tone="mist">{eng.snapshotLabel}</Chip>
        {eng.showMismatchHint && <Chip tone="gold">تفاوت تنظیم زنده و امتیازدهی کشف</Chip>}
        {needFitUsesV3 && (
          <HoverTip text="امتیاز عملیاتی legacy — جدا از سه خانوادهٔ اصلی">
            <span><Chip tone="mist">عملیاتی {faNum(legacyOperational)}</Chip></span>
          </HoverTip>
        )}
      </div>
    </details>
  );
}

function seoActivityLabel(s: string): string {
  const m: Record<string, string> = {
    never_queued: "هنوز بررسی نشده",
    queued: "در صف بررسی",
    budget_skipped: "به‌خاطر محدودیت زمان/بودجه انجام نشد",
    cancelled: "لغو شده",
    failed: "خطا در جست‌وجو",
    completed_no_evidence: "جست‌وجوی وب انجام شد؛ بک‌لینک/رپورتاژ در نتایج نبود",
    completed_with_evidence: "جست‌وجو انجام شد؛ نمونهٔ بک‌لینک یا رپورتاژ یافت شد",
  };
  return m[s] ?? s;
}
