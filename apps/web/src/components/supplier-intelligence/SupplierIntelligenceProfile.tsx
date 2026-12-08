import { useId, useState } from "react";
import { ExternalLink, X } from "lucide-react";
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
  faNum,
  formatDiscoveryEngineFlagState,
  listPositiveProductEvidence,
  listUnverifiedOrWeakFindings,
  resolveFamilyMetricDisplay,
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
import { Chip, DetailModeToggle, HoverTip } from "../ui";
import { ScoreExplain } from "../ScoreExplain";
import { CompanyProfile, StartResearch } from "../CompanyProfile";
import { SeoAnalysisPanel, BrokenLinkCheckPanel, OpenPageScorePanel } from "../SeoAnalysisPanel";
import { SeoDiscoveryScoreExplain } from "../SeoDiscoveryScoreExplain";
import { SmartSalesPanel } from "../SmartSalesPanel";
import { DiscoverySupplierInsights } from "../DiscoverySupplierInsights";
import { SourceLogo } from "../SourceLogos";
import { SupplierMetricRing } from "./SupplierMetricRing";
import { OpsHistoryChart } from "./OpsHistoryChart";
import { CandidateEnrichmentPanel } from "./CandidateEnrichmentPanel";
import { ProfessionalSalesBriefPanel } from "../ProfessionalSalesBriefPanel";
import type { SeoBrokenLinkCheckField, SeoOpenPageScoreField, SeoAnalysisReport, SeoFacts, SmartSalesRecommendation, BreakdownItem, SupplierDataSource, SupplierEvidenceReview, CompanyProfileDto, CandidateOrigin } from "@triboon/shared";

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
  supplierId: string;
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

const TABS: { id: TabId; label: string }[] = [
  { id: "summary", label: "خلاصه" },
  { id: "seo", label: "تحلیل سئو" },
  { id: "history", label: "سوابق" },
  { id: "scoring", label: "امتیازدهی" },
];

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
  onRefreshOps,
  onRefreshBroken,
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
  onRefreshOps?: () => void;
  onRefreshBroken?: () => void;
  opsRefreshing?: boolean;
  brokenRefreshing?: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<TabId>("summary");
  const tabListId = useId();
  const ds = kind === "web" ? web?.discoveryScores : null;
  const needFit = resolveNeedFitDisplay(ds, legacyScore);
  const engVer = ds?.scoreFamilies?.scoringEngineVersion ?? null;
  const seoFam = resolveFamilyMetricDisplay(ds?.scoreFamilies?.seoHealth, ds?.seoHealthScore ?? null, ds?.seoHealthStatus ?? "unknown", engVer);
  const salesFam = resolveFamilyMetricDisplay(ds?.scoreFamilies?.salesOpportunity, ds?.salesOpportunityScore ?? null, ds?.salesOpportunityStatus ?? "unknown", engVer);
  const displayName = kind === "internal" ? internal!.name : web!.name !== web!.domain ? web!.name : web!.domain;

  const bd =
    kind === "web"
      ? historicalBreakdown(web?.breakdown)
      : historicalBreakdown(null, internal?.scoreBreakdown);

  return (
    <>
      <header className="border-b border-navy/8 p-4 sm:p-6">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[18px] font-black leading-7 text-navy-deep sm:text-[19px]">{displayName}</h3>
            {kind === "web" && (
              <>
                <p className="mt-1 truncate text-[12px] font-bold text-mist" dir="ltr">
                  {web!.domain}
                </p>
                <a href={`https://${web!.domain}`} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex min-h-9 items-center gap-1 rounded-full bg-surface/80 px-3 py-1.5 text-[11.5px] font-extrabold text-vio hover:bg-vio/10">
                  <ExternalLink size={12} /> مشاهده سایت
                </a>
              </>
            )}
            {kind === "internal" && internal?.domain && (
              <p className="mt-0.5 text-[11px] font-bold text-mist" dir="ltr">
                {internal.domain}
              </p>
            )}
            {kind === "internal" && (
              <Link to={`/suppliers/${internal!.supplierId}`} className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-vio hover:underline">
                <ExternalLink size={11} /> صفحهٔ تأمین‌کننده
              </Link>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-end gap-2 sm:gap-3">
            <SupplierMetricRing score={needFit.showRing ? needFit.score : null} fallbackLabel={needFit.label} size={56} stroke={4} caption="تطابق نیاز" />
            {features?.seoInsightsPhase2 && (
              <>
                <SupplierMetricRing score={seoFam.showRing ? seoFam.score : null} fallbackLabel={seoFam.label} size={48} stroke={3.5} caption="سلامت سئو" />
                <SupplierMetricRing score={salesFam.showRing ? salesFam.score : null} fallbackLabel={salesFam.label} size={48} stroke={3.5} caption="فرصت فروش" />
              </>
            )}
            <div className="flex flex-col items-end gap-1">
              <DetailModeToggle />
              <button type="button" onClick={onClose} aria-label="بستن" className="grid size-8 place-items-center rounded-full bg-surface text-mist hover:text-navy">
                <X size={15} />
              </button>
            </div>
          </div>
        </div>
        {ds && (
          <ProfileStatusChips
            ds={ds}
            needFitUsesV3={needFit.usesV3NeedFit}
            legacyOperational={needFit.legacyOperationalScore}
            liveV3={features?.scoringEngineV3}
          />
        )}
        <nav className="mt-4 flex gap-1.5 overflow-x-auto border-b border-navy/6 pb-px" role="tablist" aria-labelledby={tabListId}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              id={`${tabListId}-${t.id}`}
              aria-controls={`${tabListId}-panel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`shrink-0 rounded-t-lg px-3.5 py-2.5 text-[12px] font-extrabold transition ${tab === t.id ? "bg-panel text-navy-deep ring-1 ring-navy/10" : "text-mist hover:text-navy"}`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <div className="scroll-thin flex-1 overflow-y-auto p-4 sm:p-5">
        {tab === "summary" && (
          <div role="tabpanel" id={`${tabListId}-panel-summary`} aria-labelledby={`${tabListId}-summary`} className="space-y-4">
            <SummaryTab kind={kind} web={web} internal={internal} bd={bd} features={features} requestId={requestId} />
          </div>
        )}
        {tab === "seo" && kind === "web" && web && (
          <div role="tabpanel" id={`${tabListId}-panel-seo`} className="space-y-4">
            <SeoTab web={web} features={features} requestId={requestId} onRefreshOps={onRefreshOps} onRefreshBroken={onRefreshBroken} opsRefreshing={opsRefreshing} brokenRefreshing={brokenRefreshing} />
          </div>
        )}
        {tab === "seo" && kind === "internal" && <p className="text-[11px] font-bold text-mist">تحلیل سئو برای تأمین‌کنندگان داخلی در همین نما نیست.</p>}
        {tab === "history" && (
          <HistoryTab domain={domain} supplierId={supplierId} supplierContext={supplierContext} ds={ds} kind={kind} internal={internal} web={web} onOpenLead={onOpenLead} />
        )}
        {tab === "scoring" && (
          <div role="tabpanel" id={`${tabListId}-panel-scoring`} className="space-y-4">
            <ScoringTab legacyScore={legacyScore} bd={bd} ds={ds} web={web} kind={kind} requestId={requestId} candidateId={kind === "web" ? web?.id : undefined} />
          </div>
        )}
      </div>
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
  const evidence = listPositiveProductEvidence(bd);
  const weak = listUnverifiedOrWeakFindings(bd, kind === "web" ? web?.evidenceReview : undefined);

  return (
    <>
      <section className="rounded-2xl border border-navy/8 bg-surface/35 p-4">
        <h4 className="mb-3 text-[11.5px] font-black text-navy-deep">معرفی و تماس</h4>
        {kind === "web" ? (
          web?.profile ? <CompanyProfile profile={web.profile} requestId={requestId} /> : <StartResearch domain={web!.domain} name={web!.name} requestId={requestId} />
        ) : (
          <p className="text-[11.5px] font-bold text-navy">{internal!.name}</p>
        )}
      </section>

      {kind === "internal" && internal!.products.length > 0 && (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">محصولات و خدمات</h4>
          <div className="flex flex-wrap gap-1.5">{internal!.products.map((p) => <Chip key={p} tone="mist">{p}</Chip>)}</div>
        </section>
      )}

      <section className="rounded-2xl border border-navy/8 bg-panel/40 p-4">
        <h4 className="mb-2 text-[11.5px] font-black text-navy-deep">دلیل پیشنهاد (بر اساس ارزیابی ذخیره‌شده)</h4>
        {reason ? <p className="text-[12.5px] font-bold leading-7 text-navy/90">{reason}</p> : <p className="text-[11.5px] font-bold text-mist">خلاصهٔ ساختاریافته از معیارها موجود نیست — نه یادداشت مدل.</p>}
        {kind === "web" && web?.aiReason && !web.aiReason.startsWith("رد") && (
          <details className="mt-3 rounded-xl bg-surface/60 p-2.5 text-[10.5px] font-bold text-mist">
            <summary className="cursor-pointer font-black text-navy">یادداشت فنی مدل (مرجع داخلی)</summary>
            <p className="mt-2 leading-6">{web.aiReason}</p>
          </details>
        )}
      </section>

      {evidence.length > 0 && (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">شواهد تطابق محصول</h4>
          <ul className="list-disc space-y-1 ps-4 text-[11px] font-bold text-navy/85">{evidence.map((e) => <li key={e}>{e}</li>)}</ul>
        </section>
      )}

      {weak.length > 0 && (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">موارد تأییدنشده یا ناقص</h4>
          <ul className="list-disc space-y-1 ps-4 text-[11px] font-bold text-gold-deep">{weak.map((w) => <li key={w}>{w}</li>)}</ul>
        </section>
      )}
      {kind === "web" && web?.evidenceReview?.documentedNotes?.length ? (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">یادداشت‌های مستند اعتبارسنجی</h4>
          <ul className="list-disc space-y-1 ps-4 text-[11px] font-bold text-navy/85">
            {web.evidenceReview.documentedNotes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </section>
      ) : null}

      {kind === "internal" && (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">سابقه داخلی</h4>
          <p className="text-[11px] font-bold text-navy/85">
            {internal!.calls ? `${faNum(internal!.answered ?? 0)} از ${faNum(internal!.calls)} تماس پاسخ داده` : "بدون سابقهٔ تماس"}
            {internal!.deals ? ` · ${faNum(internal!.deals)} توافق` : ""}
          </p>
        </section>
      )}

      {kind === "web" && web?.professionalSalesBrief && (
        <ProfessionalSalesBriefPanel brief={web.professionalSalesBrief} />
      )}

      {kind === "web" && web?.smartSalesRecommendation && features?.seoInsightsPhase3 && (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">اقدام پیشنهادی</h4>
          <SmartSalesPanel rec={web.smartSalesRecommendation} />
        </section>
      )}

      {kind === "web" && (web?.dataSources?.filter((d) => d.present).length ?? 0) > 0 && (
        <section>
          <h4 className="mb-2 text-[11px] font-black text-mist">منابع داده در امتیازدهی</h4>
          <div className="flex flex-wrap gap-1.5">
            {web!.dataSources!.filter((d) => d.present).map((d) => (
              <Chip key={d.id} tone={d.id === "ai_scoring" ? "vio" : "mist"}>{d.label}</Chip>
            ))}
          </div>
        </section>
      )}
      {kind === "web" && web?.agentLog && (
        <details className="rounded-xl border border-navy/8 bg-surface/40 p-3 text-[10.5px] font-bold text-navy">
          <summary className="cursor-pointer font-black text-mist">لاگ ایجنت کشف (جزئیات فنی)</summary>
          <div className="mt-2 space-y-1">
            <div><b>ایجنت:</b> {web.agentLog.client ?? "—"}</div>
            <div><b>جست‌وجوها:</b> {web.agentLog.queries.join("، ")}</div>
            {web.agentLog.sourcesVisited.length > 0 && <div><b>منبع‌ها:</b> <span dir="ltr">{web.agentLog.sourcesVisited.join(" · ")}</span></div>}
          </div>
        </details>
      )}
      {kind === "web" && web?.origin && (
        <p className="text-[10.5px] font-bold text-mist">منبع کشف: {DISCOVERY_ORIGIN_CARD_LABEL[web.origin]}</p>
      )}
    </>
  );
}

function SeoTab({
  web,
  features,
  requestId,
  onRefreshOps,
  onRefreshBroken,
  opsRefreshing,
  brokenRefreshing,
}: {
  web: WebCandidateView;
  features?: { openPageScoreEnabled?: boolean; brokenLinkCheckEnabled?: boolean };
  requestId?: number;
  onRefreshOps?: () => void;
  onRefreshBroken?: () => void;
  opsRefreshing?: boolean;
  brokenRefreshing?: boolean;
}) {
  const act = seoActivityStatusFromLegacy({ seo: web.seoFacts ?? undefined, seoNote: web.seoNote, seoActivityStatus: (web.seoFacts as { seoActivityStatus?: string })?.seoActivityStatus as never });
  const ins = deriveSeoInsightsStatus(web.seoAnalysis, web.seoAnalysisNote);
  const actLabel = seoActivityLabel(act);
  const insLabel = seoInsightsLabel(ins);

  return (
    <>
      <section className="rounded-xl bg-surface/60 p-3">
        <h4 className="text-[10.5px] font-black text-mist">خلاصه وضعیت</h4>
        <dl className="mt-2 grid gap-2 text-[11px] font-bold sm:grid-cols-2">
          <div><dt className="text-mist">بک‌لینک / رپورتاژ</dt><dd>{actLabel}</dd></div>
          <div><dt className="text-mist">On-page و Technical</dt><dd>{insLabel}</dd></div>
        </dl>
      </section>

      {(web.seoAnalysis || web.seoAnalysisNote) && <SeoAnalysisPanel report={web.seoAnalysis} note={web.seoAnalysisNote} />}

      <BacklinkBlock web={web} />

      {features?.openPageScoreEnabled && (
        <section>
          <OpenPageScorePanel field={web.openPageScore} refreshing={!!opsRefreshing} disabled={!requestId} onRefresh={onRefreshOps ?? (() => {})} />
          {web.openPageScore?.value?.history?.length ? (
            <div className="mt-2">
              <h5 className="mb-2 text-[10.5px] font-black text-mist">تاریخچه دامنه‌های لینک‌دهنده (OPS)</h5>
              <OpsHistoryChart history={web.openPageScore.value.history} />
            </div>
          ) : null}
        </section>
      )}

      {features?.brokenLinkCheckEnabled && (
        <BrokenLinkCheckPanel field={web.brokenLinkCheck} refreshing={!!brokenRefreshing} disabled={!requestId} onRefresh={onRefreshBroken ?? (() => {})} />
      )}

      {requestId && web.id ? <CandidateEnrichmentPanel requestId={requestId} candidateId={web.id} /> : null}
    </>
  );
}

function relTypeLabel(rel?: string) {
  const m: Record<string, string> = { followed: "دنبال‌شونده", nofollow: "nofollow", sponsored: "اسپانسرد", ugc: "UGC" };
  return rel ? m[rel] ?? rel : "نامشخص";
}

function BacklinkBlock({ web }: { web: WebCandidateView }) {
  const samples = web.seoFacts?.samples ?? [];
  return (
    <section className="rounded-2xl border border-navy/8 bg-surface/35 p-4">
      <h4 className="text-[11.5px] font-black text-navy-deep">شواهد بک‌لینک و رپورتاژ</h4>
      <p className="mt-1 text-[10px] font-bold leading-5 text-mist">
        نمونه‌ها از جست‌وجوی وب و HTML لینک‌دهنده؛ با OPS (Common Crawl) اشتباه گرفته نشوند.
      </p>
      {web.seoNote && !web.seoFacts && (
        <p className="mt-2 text-[11px] font-bold text-gold-deep">{web.seoNote.includes("موقتاً") ? web.seoNote : `داده‌ای جمع نشده: ${web.seoNote}`}</p>
      )}
      {samples.length > 0 && (
        <ul className="mt-3 space-y-3">
          {samples.map((s) => (
            <li key={`${s.host}:${s.url}`} className="rounded-xl bg-panel/70 p-3 text-[11px] font-bold leading-5 text-navy/90">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-navy-deep">{s.host}</span>
                <Chip tone={s.type === "reportage" ? "vio" : "mist"}>{s.type === "reportage" ? "رپورتاژ" : "لینک"}</Chip>
                {s.activity && <Chip tone="sky">{s.activity === "reportage" ? "فعالیت: رپورتاژ" : "فعالیت: بک‌لینک"}</Chip>}
                <Chip tone="mist">{relTypeLabel(s.rel)}</Chip>
              </div>
              <div className="mt-2 space-y-1">
                <p><span className="text-mist">صفحه لینک‌دهنده: </span><a href={s.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="break-all text-vio hover:underline">{s.url}</a></p>
                {s.targetUrl && <p><span className="text-mist">مقصد: </span><span dir="ltr" className="break-all">{s.targetUrl}</span></p>}
                {(s.anchorText != null && s.anchorText !== "") && <p><span className="text-mist">متن لنگر: </span>{s.anchorText}</p>}
                {s.articleTitle && <p><span className="text-mist">عنوان مقاله: </span>{s.articleTitle}</p>}
                {s.publicationDate && <p><span className="text-mist">تاریخ انتشار: </span>{s.publicationDate}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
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
    <div className="space-y-4">
      <DiscoverySupplierInsights domain={domain} supplierId={supplierId} context={supplierContext} onOpenLead={onOpenLead} />
      {kind === "internal" && (
        <p className="text-[11px] font-bold text-navy/85">
          سابقه تماس و توافق از CRM داخلی همین پنل — {internal!.deals ? `${faNum(internal!.deals)} توافق` : "بدون توافق ثبت‌شده"}.
        </p>
      )}
      <section>
        <h4 className="mb-2 text-[10.5px] font-black text-mist">CRM اصلی تریبون و خرید خدمات</h4>
        {crmPending ? (
          <CrmTriboonPendingBanner />
        ) : purchases?.status === "none" ? (
          <p className="text-[11px] font-bold text-navy/85">بدون خرید ثبت‌شده از تریبون (تأییدشده از CRM).</p>
        ) : purchases?.status === "known" ? (
          <p className="text-[11px] font-bold text-navy/85">
            {faNum(purchases.purchaseCount ?? 0)} خرید
            {purchases.serviceTypes.length ? ` · ${purchases.serviceTypes.join("، ")}` : ""}
          </p>
        ) : (
          <p className="text-[11px] font-bold text-gold-deep">وضعیت خرید نامشخص — با قطع اتصال اشتباه گرفته نشود.</p>
        )}
      </section>
      {ds && (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">صلاحیت تهاتر</h4>
          <Chip tone={barterChipTone(ds.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[ds.barterEligibility]}</Chip>
          <p className="mt-1 text-[10.5px] font-bold text-navy/75">{ds.barterReason}</p>
        </section>
      )}
      {kind === "web" && (web?.foundBy?.length ?? 0) > 0 && (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">جست‌وجوهای یافتن</h4>
          <ul className="space-y-1 text-[10.5px] font-bold text-mist">
            {[...new Map(web!.foundBy!.map((f) => [f.query, f.source])).entries()].map(([q, src]) => (
              <li key={q}><Chip tone="mist">{q}</Chip> {sourceLabel(src)}</li>
            ))}
          </ul>
        </section>
      )}
      {kind === "web" && web?.source && (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">منابع کشف</h4>
          <div className="flex flex-wrap gap-1">
            {web!.source.split("+").filter((src) => src !== "internal" && src !== "history").map((src) => (
              <span key={src} className="inline-flex items-center gap-1 rounded-md bg-surface/70 px-1.5 py-0.5 text-[10px] font-bold text-mist">
                <SourceLogo source={src === "serpapi" ? "google" : src} size={11} />
                {sourceLabel(src)}
              </span>
            ))}
          </div>
        </section>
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
        <section className="rounded-xl border border-gold/25 bg-gold/[0.06] p-3">
          <h4 className="text-[10.5px] font-black text-gold-deep">تفاوت ارزیابی اولیه و پس از تکمیل</h4>
          <ul className="mt-2 space-y-2 text-[11px] font-bold text-navy/85">
            {timeline.map((t) => (
              <li key={t.kind + (t.at ?? "")}>
                <span className="text-navy-deep">{t.label}</span>
                {t.at && <span className="text-mist"> · {t.at.slice(0, 10)}</span>}
                {" · "}سئو: {resolveSeoHealthDisplay(t.scores).label}
                {" · "}فروش: {resolveSalesOpportunityDisplay(t.scores).label}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="rounded-xl bg-surface/60 p-3">
        <h4 className="text-[10.5px] font-black text-mist">سه خانواده امتیاز</h4>
        <dl className="mt-2 grid gap-2 sm:grid-cols-3 text-[11px] font-bold">
          <div>
            <dt className="text-mist">Need Fit</dt>
            <dd>{needFit.label}</dd>
            {needFit.usesV3NeedFit && (
              <dd className="text-[10px] font-normal text-mist">اولویت عملیاتی legacy: {faNum(needFit.legacyOperationalScore)}</dd>
            )}
          </div>
          <div>
            <dt className="text-mist">SEO Health</dt>
            <dd>{resolveFamilyMetricDisplay(ds?.scoreFamilies?.seoHealth, ds?.seoHealthScore ?? null, ds?.seoHealthStatus ?? "unknown", ds?.scoreFamilies?.scoringEngineVersion).label}</dd>
          </div>
          <div>
            <dt className="text-mist">Sales Opportunity</dt>
            <dd>{resolveFamilyMetricDisplay(ds?.scoreFamilies?.salesOpportunity, ds?.salesOpportunityScore ?? null, ds?.salesOpportunityStatus ?? "unknown", ds?.scoreFamilies?.scoringEngineVersion).label}</dd>
          </div>
        </dl>
      </section>

      {bd?.length ? (
        <section>
          <h4 className="mb-2 text-[11px] font-black text-navy-deep">معیارهای تطابق نیاز (legacy operational)</h4>
          <ScoreExplain score={legacyScore} breakdown={bd} dataSources={kind === "web" ? web?.dataSources : undefined} seoNote={kind === "web" ? web?.seoNote : undefined} />
          <p className="mt-2 text-[10px] font-bold text-mist">امتیاز حلقهٔ legacy همان امتیاز عملیاتی ذخیره‌شده برای مرتب‌سازی است؛ با Need Fit خالص v3 متفاوت است.</p>
        </section>
      ) : null}

      {ds && (
        <section>
          <h4 className="mb-2 text-[11px] font-black text-navy-deep">شاخص‌های فاز ۲/۳</h4>
          <SeoDiscoveryScoreExplain scores={ds} />
          {ds.scoreFamilies?.scoringEngineVersion === "v3" && (
            <details className="mt-3 rounded-lg bg-panel/80 p-2 text-[10px] font-bold text-mist">
              <summary className="cursor-pointer font-black text-navy">جزئیات فنی موتور</summary>
              <p className="mt-2">نسخه: {ds.scoreFamilies.scoringEngineVersion}</p>
              <p>زمان need fit: {ds.scoreFamilies.needFit.computedAt}</p>
              <p>اعتبار شواهد need fit: {confidencePercentLabel(ds.scoreFamilies.needFit.confidence, true)}</p>
            </details>
          )}
        </section>
      )}

      {kind === "web" && web?.evidenceReview && (
        <section>
          <h4 className="mb-2 text-[10.5px] font-black text-mist">اعتبار ارزیابی</h4>
          <p className="text-[11px] font-extrabold text-navy-deep">
            {web.evidenceReview.status === "strong" ? "شواهد قوی" : web.evidenceReview.status === "partial" ? "شواهد جزئی" : "نیازمند بررسی کارشناس"}
          </p>
        </section>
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
    <aside className="mt-3 flex flex-wrap gap-2 text-[10px] font-bold">
      <Chip tone="mist">{confidencePercentLabel(conf, !!ds.scoreFamilies)}</Chip>
      <Chip tone={barterChipTone(ds.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[ds.barterEligibility]}</Chip>
      <Chip tone="mist">{eng.snapshotLabel}</Chip>
      {eng.showMismatchHint && <Chip tone="gold">تفاوت تنظیم زنده و امتیازدهی کشف</Chip>}
      {needFitUsesV3 && (
        <HoverTip text="امتیاز عملیاتی ذخیره‌شده برای رتبه‌بندی در کشف">
          <span><Chip tone="mist">اولویت عملیاتی {faNum(legacyOperational)}</Chip></span>
        </HoverTip>
      )}
    </aside>
  );
}

function seoActivityLabel(s: string): string {
  const m: Record<string, string> = {
    never_queued: "بررسی‌نشده",
    queued: "در صف",
    budget_skipped: "ناقص (بودجه)",
    cancelled: "لغوشده",
    failed: "ناموفق",
    completed_no_evidence: "بررسی موفق بدون شواهد",
    completed_with_evidence: "بررسی موفق با شواهد",
  };
  return m[s] ?? s;
}

function seoInsightsLabel(s: string): string {
  const m: Record<string, string> = {
    never_queued: "بررسی‌نشده",
    partial: "ناقص",
    failed: "ناموفق",
    completed_no_evidence: "بدون شواهد مستند",
    completed_with_evidence: "با شواهد",
    budget_skipped: "ناقص",
    cancelled: "لغوشده",
    queued: "در صف",
  };
  return m[s] ?? s;
}