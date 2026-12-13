import { useId, useState, type ReactNode } from "react";
import { BarChart3, Building2, ChevronDown, ExternalLink, FileText, Gauge, History, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Link } from "react-router";
import {
  BARTER_ELIGIBILITY_LABEL,
  DISCOVERY_ORIGIN_CARD_LABEL,
  buildScoreTimeline,
  buildStructuredRecommendationReason,
  confidencePercentLabel,
  type CandidateEnrichmentState,
  type EnrichmentCompletionPlan,
  deriveSeoInsightsStatus,
  faNum, formatPhone, type SupplierDetailDto,
  formatDiscoveryEngineFlagState,
  listPositiveProductEvidence,
  listUnverifiedOrWeakFindings,
  resolveNeedFitDisplay,
  resolveSalesOpportunityDisplay,
  resolveSeoHealthDisplay,
  shouldShowCrmTriboonPending,
  seoActivityStatusFromLegacy,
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
import { ScoreExplain } from "../ScoreExplain";
import { CompanyProfile, StartResearch } from "../CompanyProfile";
import { SeoAnalysisPanel, BrokenLinkCheckPanel, OpenPageScorePanel } from "../SeoAnalysisPanel";
import { SeoDiscoveryScoreExplain } from "../SeoDiscoveryScoreExplain";
import { SmartSalesPanel } from "../SmartSalesPanel";
import { DiscoverySupplierInsights } from "../DiscoverySupplierInsights";
import { SourceLogo } from "../SourceLogos";
import { SupplierScoreTriplet } from "./SupplierScoreTriplet";
import { OpsHistoryChart } from "./OpsHistoryChart";
import { CandidateEnrichmentPanel } from "./CandidateEnrichmentPanel";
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
  foundBy?: { source: string; query: string }[];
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
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details className="group rounded-2xl border border-navy/10 bg-panel" open={defaultOpen}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-3 text-[13px] font-black text-navy-deep [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        {hint ? <span className="text-xs font-medium text-mist">{hint}</span> : null}
        <ChevronDown size={17} className="ms-auto shrink-0 text-mist transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-navy/6 px-3 py-3">{children}</div>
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
  requestId,
  features,
  supplierContext,
  supplierId,
  domain,
  onOpenLead,
  opsRefreshing,
  brokenRefreshing,
  onClose,
}: {
  kind: "web" | "internal";
  web?: WebCandidateView;
  internal?: InternalCandidateView;
  legacyScore: number;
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
  opsRefreshing?: boolean;
  brokenRefreshing?: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<TabId>("summary");
  const tabListId = useId();
  const tabs = TABS.filter((t) => t.id !== "seo" || kind === "web");
  const ds = web?.discoveryScores;
  const needFit = resolveNeedFitDisplay(ds, legacyScore);
  const displayName = internal?.name || web?.name || domain || "تأمین‌کننده";
  const history = domain ? supplierContext?.historyByDomain[domain] : undefined;
  const matchedId = supplierId ?? history?.supplierId ?? null;
  const bd = web ? historicalBreakdown(web.breakdown) : historicalBreakdown(null, internal?.scoreBreakdown);

  return (
    <>
      <header className="shrink-0 border-b border-navy/10 bg-panel px-3 pt-3 sm:px-6 sm:pt-5">
        <div className="flex items-center gap-2 sm:gap-4">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface sm:size-12">
            {domain ? <SiteFavicon domain={domain} size={30} /> : <Building2 size={24} />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-black text-navy-deep sm:text-xl" title={displayName}>{displayName}</h2>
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
              ? <div aria-label={`تطابق با نیاز ${needFit.label}`}><ScoreRing size={44} stroke={4} score={needFit.score} /></div>
              : <span className="max-w-20 text-center text-xs font-bold text-mist">{needFit.label}</span>}
          </div>
          <DetailModeToggle />
          <button type="button" onClick={onClose} aria-label="بستن" className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-mist transition hover:text-navy">
            <X size={18} />
          </button>
        </div>
        <nav className="mt-3 flex gap-1 sm:mt-5" role="tablist" aria-label="اطلاعات تأمین‌کننده">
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
              className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-t-xl border-b-[3px] text-xs font-extrabold transition sm:text-sm ${tab === id ? "border-growth bg-growth/8 text-growth-deep" : "border-transparent text-mist hover:bg-surface/60"}`}>
              <Icon size={16} className="hidden sm:block" />{label}
            </button>
          ))}
        </nav>
      </header>

      <div key={tab} role="tabpanel" id={`${tabListId}-panel`} aria-labelledby={`${tabListId}-${tab}`} tabIndex={0}
        className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-ink-2 p-3 text-[13px] leading-6 [overflow-wrap:anywhere] focus-visible:outline-offset-[-3px] sm:p-5">
        {tab === "summary" && <SummaryTab kind={kind} web={web} internal={internal} bd={bd} features={features} requestId={requestId} />}
        {tab === "seo" && web && (
          <SeoTab web={web} features={features} requestId={requestId} opsRefreshing={opsRefreshing} brokenRefreshing={brokenRefreshing} />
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

function InternalOverview({ item }: { item: InternalCandidateView }) {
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
        {data?.profile && <CollapsibleBlock title="معرفی و اطلاعات سایت"><CompanyProfile discovery profile={data.profile} /></CollapsibleBlock>}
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
  features,
  requestId,
}: {
  kind: "web" | "internal";
  web?: WebCandidateView;
  internal?: InternalCandidateView;
  bd: BreakdownItem[] | null;
  features?: { seoInsightsPhase3?: boolean };
  requestId?: number;
}) {
  const reason = buildStructuredRecommendationReason(bd);
  const modelNote = web?.aiReason?.startsWith("رد") ? null : web?.aiReason;
  const evidence = listPositiveProductEvidence(bd);
  const weak = listUnverifiedOrWeakFindings(bd, kind === "web" ? web?.evidenceReview : undefined);

  return (
    <>
      {web && (
        <ProfileSection title="معرفی و راه‌های ارتباطی">
          {web.profile ? <CompanyProfile discovery profile={web.profile} requestId={requestId} /> : <StartResearch domain={web.domain} name={web.name} requestId={requestId} />}
        </ProfileSection>
      )}
      {internal && <InternalOverview item={internal} />}

      {kind === "web" && (web?.seoFacts || web?.seoNote) && (
        <ProfileSection title="بک‌لینک و رپورتاژ (همین کشف)" subtitle="بر اساس نتایج جست‌وجوی همین کشف">
          <p className="text-[13px] font-medium leading-6 text-navy-deep">
            {web.seoFacts
              ? `${faNum(web.seoFacts.referringHosts ?? 0)} دامنهٔ ارجاع · ${faNum(web.seoFacts.reportageHosts ?? 0)} رپورتاژ`
              : (web.seoNote ?? "بررسی انجام شد")}
          </p>
        </ProfileSection>
      )}

      {(reason || modelNote) && (
        <ProfileSection title="چرا پیشنهاد شده؟" tone="success">
          <p className="leading-7">{reason || modelNote}</p>
          {reason && modelNote && modelNote !== reason && (
            <CollapsibleBlock title="یادداشت مدل"><p className="leading-7">{modelNote}</p></CollapsibleBlock>
          )}
        </ProfileSection>
      )}

      {evidence.length > 0 && (
        <ProfileSection title="شواهد مثبت">
          <ul className="space-y-2 text-[13px] font-medium leading-6 text-navy/85">
            {evidence.map((e) => (
              <li key={e} className="flex gap-2">
                <span className="text-growth-deep" aria-hidden>✓</span>
                <span>{e}</span>
              </li>
            ))}
          </ul>
        </ProfileSection>
      )}

      {weak.length > 0 && (
        <ProfileSection title="موارد نیازمند بررسی" tone="warn">
          <ul className="space-y-2 text-[13px] font-medium leading-6 text-gold-deep">
            {weak.map((w) => (
              <li key={w} className="flex gap-2">
                <span aria-hidden>○</span>
                <span>{w}</span>
              </li>
            ))}
          </ul>
        </ProfileSection>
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
        <ProfessionalSalesBriefPanel brief={web.professionalSalesBrief} />
      )}

      {kind === "web" && web?.smartSalesRecommendation && features?.seoInsightsPhase3 && (
        <section>
          <h4 className="mb-2 text-xs font-black text-mist">اقدام پیشنهادی</h4>
          <SmartSalesPanel rec={web.smartSalesRecommendation} />
        </section>
      )}

      {kind === "web" && (web?.dataSources?.filter((d) => d.present).length ?? 0) > 0 && (
        <CollapsibleBlock title="منابع دادهٔ امتیاز" hint={`${faNum(web!.dataSources!.filter((d) => d.present).length)} مورد`}>
          <div className="flex flex-wrap gap-1.5">
            {web!.dataSources!.filter((d) => d.present).map((d) => (
              <Chip key={d.id} tone={d.id === "ai_scoring" ? "vio" : "mist"}>{d.label}</Chip>
            ))}
          </div>
        </CollapsibleBlock>
      )}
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

function SeoTab({
  web,
  features,
  requestId,
  opsRefreshing,
  brokenRefreshing,
}: {
  web: WebCandidateView;
  features?: { openPageScoreEnabled?: boolean; brokenLinkCheckEnabled?: boolean };
  requestId?: number;
  opsRefreshing?: boolean;
  brokenRefreshing?: boolean;
}) {
  const act = seoActivityStatusFromLegacy({ seo: web.seoFacts ?? undefined, seoNote: web.seoNote, seoActivityStatus: (web.seoFacts as { seoActivityStatus?: string })?.seoActivityStatus as never });
  const ins = deriveSeoInsightsStatus(web.seoAnalysis, web.seoAnalysisNote);
  const actLabel = seoActivityLabel(act);
  const insLabel = seoInsightsLabel(ins);
  const sampleN = web.seoFacts?.samples?.length ?? 0;
  const opsScore = web.openPageScore?.value?.aggregated.openpageScore;

  return (
  <div className="space-y-3">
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
      <dl className="grid gap-2 text-xs font-bold sm:grid-cols-2">
        <div className="rounded-xl border border-navy/8 bg-panel/50 px-3 py-2">
          <dt className="text-xs text-mist">بک‌لینک / رپورتاژ</dt>
          <dd className="mt-0.5 text-[13px] font-black text-navy-deep">{actLabel}</dd>
          {sampleN > 0 ? <dd className="mt-0.5 text-xs text-mist">{faNum(sampleN)} نمونهٔ تأییدشده در صفحه</dd> : null}
          {act === "completed_no_evidence" && web.seoFacts ? (
            <dd className="mt-0.5 text-xs text-mist">
              نتیجهٔ شمارش: {faNum(web.seoFacts.referringHosts ?? 0)} دامنه ارجاع · {faNum(web.seoFacts.reportageHosts ?? 0)} رپورتاژ
            </dd>
          ) : null}
          {act === "budget_skipped" ? <dd className="mt-0.5 text-xs text-gold-deep">در این اجرا به‌خاطر سقف زمان بررسی نشد — از بخش تحلیل سئو پیگیری کنید</dd> : null}
        </div>
        <div className="rounded-xl border border-navy/8 bg-panel/50 px-3 py-2">
          <dt className="text-xs text-mist">صفحهٔ اصلی (on-page)</dt>
          <dd className="mt-0.5 text-[13px] font-black text-navy-deep">{insLabel}</dd>
          {opsScore != null ? (
            <dd className="mt-0.5 text-xs text-mist">
              OPS: {faNum(opsScore)}/۱۰۰ — اعتبار دامنه در Common Crawl (پایین بودن یعنی ضعیف، نه خطای تحلیل)
            </dd>
          ) : null}
        </div>
      </dl>

      {requestId && web.id ? <CandidateEnrichmentPanel requestId={requestId} candidateId={web.id} /> : null}
      {(web.seoAnalysis || web.seoAnalysisNote) && (
        <CollapsibleBlock title="جزئیات گزارش HTML" hint="عنوان، متا، تکنیکال، گوگل">
          <SeoAnalysisPanel report={web.seoAnalysis} note={web.seoAnalysisNote} siteDomain={web.domain} compact />
        </CollapsibleBlock>
      )}

      {(features?.openPageScoreEnabled || features?.brokenLinkCheckEnabled) && (
        <CollapsibleBlock title="اعتبار دامنه و لینک‌های نمونه" hint="خودکار">
          <div className="space-y-4">
            {features?.openPageScoreEnabled && (
              <OpenPageScorePanel field={web.openPageScore} refreshing={!!opsRefreshing} disabled={!requestId} autoOnly />
            )}
            {features?.brokenLinkCheckEnabled && (
              <BrokenLinkCheckPanel field={web.brokenLinkCheck} refreshing={!!brokenRefreshing} disabled={!requestId} autoOnly />
            )}
            {web.openPageScore?.value?.history?.length ? (
              <OpsHistoryChart history={web.openPageScore.value.history} />
            ) : null}
          </div>
        </CollapsibleBlock>
      )}

      {(web.seoFacts?.samples?.length ?? 0) > 0 || web.seoNote ? (
        <CollapsibleBlock title="نمونه‌های بک‌لینک و رپورتاژ" hint={sampleN ? `${faNum(sampleN)} مورد` : undefined}>
          <BacklinkBlock web={web} compact />
        </CollapsibleBlock>
      ) : null}
    </div>
  );
}

function relTypeLabel(rel?: string) {
  const m: Record<string, string> = { followed: "دنبال‌شونده", nofollow: "nofollow", sponsored: "اسپانسرد", ugc: "UGC" };
  return rel ? m[rel] ?? rel : "نامشخص";
}

function BacklinkBlock({ web, compact }: { web: WebCandidateView; compact?: boolean }) {
  const samples = web.seoFacts?.samples ?? [];
  return (
    <div className="text-xs font-bold text-navy/90">
      {web.seoNote && !web.seoFacts && (
        <p className="mb-2 text-xs font-bold text-gold-deep">{web.seoNote.includes("موقتاً") ? web.seoNote : web.seoNote}</p>
      )}
      {samples.length > 0 && (
        <ul className="space-y-2">
          {samples.map((s) => (
            <li key={`${s.host}:${s.url}`} className="rounded-lg bg-panel/60 px-2.5 py-2 leading-5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-black text-navy-deep">{s.host}</span>
                <Chip tone={s.type === "reportage" ? "vio" : "mist"}>{s.type === "reportage" ? "رپورتاژ" : "لینک"}</Chip>
                {!compact && <Chip tone="mist">{relTypeLabel(s.rel)}</Chip>}
              </div>
              <a href={s.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="mt-1 block break-all text-xs text-vio hover:underline">{s.url}</a>
              {!compact && (s.anchorText != null && s.anchorText !== "") && <p className="mt-1 text-xs text-mist">لنگر: {s.anchorText}</p>}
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
  const timeline = buildScoreTimeline(ds ?? undefined, enrichQ.data?.enrichment);
  return (
    <>
      {timeline.length > 1 && (
        <ProfileSection title="تغییر امتیاز پس از تکمیل خودکار" tone="warn">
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
        <SupplierScoreTriplet legacyScore={legacyScore} discoveryScores={ds} seoPhase2={!!ds} size="drawer" seoNote={web?.seoNote} />
        {needFit.usesV3NeedFit && <p className="mt-2 text-xs text-mist">امتیاز عملیاتی {faNum(needFit.legacyOperationalScore)}</p>}
      </ProfileSection>

      {bd?.length ? (
        <CollapsibleBlock title="ریز معیارهای امتیاز" hint={`${faNum(bd.length)} مورد`} defaultOpen>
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

function seoInsightsLabel(s: string): string {
  const m: Record<string, string> = {
    never_queued: "هنوز تحلیل نشده",
    partial: "ناقص — بخشی از HTML/تکنیکال موجود است",
    failed: "تحلیل خطا داد",
    completed_no_evidence: "تحلیل HTML انجام شد؛ شاخص مستند محدود (نه «انجام نشده»)",
    completed_with_evidence: "تحلیل HTML با شواهد مستند کافی",
    budget_skipped: "به‌خاطر محدودیت کامل نشد",
    cancelled: "لغو شده",
    queued: "در صف",
  };
  return m[s] ?? s;
}
