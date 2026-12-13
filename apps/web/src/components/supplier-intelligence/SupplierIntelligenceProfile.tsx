import { useId, useState, type ReactNode } from "react";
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

const TABS: { id: TabId; label: string; guide: string }[] = [
  { id: "summary", label: "خلاصه", guide: "تماس، دلیل پیشنهاد، شواهد قوی و موارد باز برای بررسی." },
  { id: "seo", label: "تحلیل سئو", guide: "وضعیت کلی؛ جزئیات در کشوها — تکمیل ناقص‌ها خودکار است." },
  { id: "history", label: "سوابق", guide: "پایپ‌لاین، خرید از تریبون، تهاتر و منبع کشف." },
  { id: "scoring", label: "امتیازدهی", guide: "معنی سه عدد بالا و جزئیات معیارها." },
];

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
    <details className="group rounded-xl border border-navy/8 bg-surface/35" open={defaultOpen}>
      <summary className="cursor-pointer list-none px-3 py-2.5 text-[11px] font-black text-navy-deep [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        {hint ? <span className="ms-2 text-[10px] font-bold text-mist">{hint}</span> : null}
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
    tone === "warn" ? "border-gold/20 bg-gold/[0.04]" : tone === "success" ? "border-growth/20 bg-growth/[0.04]" : "border-navy/8 bg-surface/35";
  return (
    <section className={`rounded-2xl border p-4 ${ring}`}>
      <header className="mb-3">
        <h4 className="text-[12px] font-black text-navy-deep">{title}</h4>
        {subtitle ? <p className="mt-1 text-[10px] font-bold leading-5 text-mist">{subtitle}</p> : null}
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
  const ds = kind === "web" ? web?.discoveryScores : null;
  const needFit = resolveNeedFitDisplay(ds, legacyScore);
  const displayName = kind === "internal" ? internal!.name : web!.name !== web!.domain ? web!.name : web!.domain;
  const activeTab = TABS.find((t) => t.id === tab);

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
          <div className="flex shrink-0 flex-wrap items-start gap-2 sm:max-w-[min(100%,22rem)]">
            <div className="min-w-[12rem] flex-1 sm:min-w-[14rem]">
              <SupplierScoreTriplet
                legacyScore={legacyScore}
                discoveryScores={ds}
                seoPhase2={!!features?.seoInsightsPhase2 && !features?.scoringEngineV3}
                size="drawer"
                seoNote={kind === "web" ? web?.seoNote : undefined}
              />
            </div>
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
        {activeTab ? (
          <p className="mt-3 text-[10px] font-bold leading-5 text-mist">{activeTab.guide}</p>
        ) : null}
      </header>

      <div className="scroll-thin flex-1 overflow-y-auto p-4 sm:p-5">
        {tab === "summary" && (
          <div role="tabpanel" id={`${tabListId}-panel-summary`} aria-labelledby={`${tabListId}-summary`} className="space-y-4">
            <SummaryTab kind={kind} web={web} internal={internal} bd={bd} features={features} requestId={requestId} />
          </div>
        )}
        {tab === "seo" && kind === "web" && web && (
          <div role="tabpanel" id={`${tabListId}-panel-seo`} className="space-y-4">
            <SeoTab web={web} features={features} requestId={requestId} opsRefreshing={opsRefreshing} brokenRefreshing={brokenRefreshing} />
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
      <ProfileSection title="تماس و معرفی">
        {kind === "web" ? (
          web?.profile ? <CompanyProfile profile={web.profile} requestId={requestId} /> : <StartResearch domain={web!.domain} name={web!.name} requestId={requestId} />
        ) : (
          <p className="text-[11.5px] font-bold text-navy">{internal!.name}</p>
        )}
      </ProfileSection>

      {kind === "web" && (web?.seoFacts || web?.seoNote) && (
        <ProfileSection title="بک‌لینک و رپورتاژ (همین کشف)" subtitle="شمارش از جست‌وجو — نه تحلیل تخصصی کارت">
          <p className="text-[11.5px] font-bold leading-6 text-navy-deep">
            {web.seoFacts
              ? `${faNum(web.seoFacts.referringHosts ?? 0)} دامنهٔ ارجاع · ${faNum(web.seoFacts.reportageHosts ?? 0)} رپورتاژ`
              : (web.seoNote ?? "بررسی انجام شد")}
          </p>
        </ProfileSection>
      )}

      {kind === "internal" && internal!.products.length > 0 && (
        <ProfileSection title="محصولات و خدمات">
          <div className="flex flex-wrap gap-1.5">{internal!.products.map((p) => <Chip key={p} tone="mist">{p}</Chip>)}</div>
        </ProfileSection>
      )}

      <ProfileSection title="چرا پیشنهاد شده؟" tone={reason ? "success" : "default"}>
        {reason ? (
          <p className="text-[12.5px] font-bold leading-7 text-navy/90">{reason}</p>
        ) : (
          <p className="text-[11.5px] font-bold text-mist">خلاصهٔ خودکار نیست — تب امتیازدهی را ببینید.</p>
        )}
        {kind === "web" && web?.aiReason && !web.aiReason.startsWith("رد") && (
          <details className="mt-3 rounded-xl bg-surface/60 p-2.5 text-[10.5px] font-bold text-mist">
            <summary className="cursor-pointer font-black text-navy">یادداشت خام مدل (فقط مرجع داخلی تیم)</summary>
            <p className="mt-2 leading-6">{web.aiReason}</p>
          </details>
        )}
      </ProfileSection>

      {evidence.length > 0 && (
        <ProfileSection title="شواهد مثبت">
          <ul className="space-y-2 text-[11px] font-bold leading-6 text-navy/85">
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
        <ProfileSection title="نیاز به بررسی (قطعی نیست)" tone="warn">
          <ul className="space-y-2 text-[11px] font-bold leading-6 text-gold-deep">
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
          <ul className="space-y-1.5 text-[11px] font-bold leading-6 text-navy/85">
            {web.evidenceReview.documentedNotes.map((n) => (
              <li key={n}>• {n}</li>
            ))}
          </ul>
        </CollapsibleBlock>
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
        <CollapsibleBlock title="منابع دادهٔ امتیاز" hint={`${faNum(web!.dataSources!.filter((d) => d.present).length)} مورد`}>
          <div className="flex flex-wrap gap-1.5">
            {web!.dataSources!.filter((d) => d.present).map((d) => (
              <Chip key={d.id} tone={d.id === "ai_scoring" ? "vio" : "mist"}>{d.label}</Chip>
            ))}
          </div>
        </CollapsibleBlock>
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
      {requestId && web.id ? <CandidateEnrichmentPanel requestId={requestId} candidateId={web.id} /> : null}

      <p className="text-[9.5px] font-bold leading-5 text-mist">
        بک‌لینک و رپورتاژ با جست‌وجوی وب و باز کردن صفحهٔ لینک‌دهنده تأیید می‌شود (نه حدس مدل). تحلیل HTML صفحهٔ خود سایت جدا است؛ اگر «بررسی‌نشده» بود تکمیل خودکار یا اجرای بعدی آن را پر می‌کند.
      </p>

      {web.seoPanelAiReview ? (
        <ProfileSection title="مرور هوشمند پنل" subtitle="فقط از شواهد همین اجرا — بدون ساخت دادهٔ جدید" tone="success">
          <p className="text-[11px] font-bold leading-6 text-navy-deep">{web.seoPanelAiReview.summary}</p>
          {web.seoPanelAiReview.onPage ? (
            <p className="mt-2 text-[10.5px] font-bold leading-5 text-navy/90"><span className="text-mist">On-page: </span>{web.seoPanelAiReview.onPage}</p>
          ) : null}
          {web.seoPanelAiReview.offPage ? (
            <p className="mt-1 text-[10.5px] font-bold leading-5 text-navy/90"><span className="text-mist">بک‌لینک/رپورتاژ: </span>{web.seoPanelAiReview.offPage}</p>
          ) : null}
          {web.seoPanelAiReview.needFitNote ? (
            <p className="mt-1 text-[10.5px] font-bold leading-5 text-navy/90"><span className="text-mist">تطابق نیاز: </span>{web.seoPanelAiReview.needFitNote}</p>
          ) : null}
          {web.seoPanelAiReview.cautions.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 ps-4 text-[10px] font-bold text-gold-deep">
              {web.seoPanelAiReview.cautions.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          ) : null}
        </ProfileSection>
      ) : null}
      <dl className="grid gap-2 text-[11px] font-bold sm:grid-cols-2">
        <div className="rounded-xl border border-navy/8 bg-panel/50 px-3 py-2">
          <dt className="text-[10px] text-mist">بک‌لینک / رپورتاژ</dt>
          <dd className="mt-0.5 text-[12px] font-black text-navy-deep">{actLabel}</dd>
          {sampleN > 0 ? <dd className="mt-0.5 text-[9.5px] text-mist">{faNum(sampleN)} نمونهٔ تأییدشده در صفحه</dd> : null}
          {act === "completed_no_evidence" && web.seoFacts ? (
            <dd className="mt-0.5 text-[9.5px] text-mist">
              نتیجهٔ شمارش: {faNum(web.seoFacts.referringHosts ?? 0)} دامنه ارجاع · {faNum(web.seoFacts.reportageHosts ?? 0)} رپورتاژ
            </dd>
          ) : null}
          {act === "budget_skipped" ? <dd className="mt-0.5 text-[9.5px] text-gold-deep">در این اجرا به‌خاطر سقف زمان بررسی نشد — تکمیل خودکار یا کشف بعدی</dd> : null}
        </div>
        <div className="rounded-xl border border-navy/8 bg-panel/50 px-3 py-2">
          <dt className="text-[10px] text-mist">صفحهٔ اصلی (on-page)</dt>
          <dd className="mt-0.5 text-[12px] font-black text-navy-deep">{insLabel}</dd>
          {opsScore != null ? (
            <dd className="mt-0.5 text-[9.5px] text-mist">
              OPS: {faNum(opsScore)}/۱۰۰ — اعتبار دامنه در Common Crawl (پایین بودن یعنی ضعیف، نه خطای تحلیل)
            </dd>
          ) : null}
        </div>
      </dl>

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
    <div className="text-[11px] font-bold text-navy/90">
      {web.seoNote && !web.seoFacts && (
        <p className="mb-2 text-[10.5px] font-bold text-gold-deep">{web.seoNote.includes("موقتاً") ? web.seoNote : web.seoNote}</p>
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
              <a href={s.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="mt-1 block break-all text-[10px] text-vio hover:underline">{s.url}</a>
              {!compact && (s.anchorText != null && s.anchorText !== "") && <p className="mt-1 text-[10px] text-mist">لنگر: {s.anchorText}</p>}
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
      <ProfileSection title="پایپ‌لاین">
        <DiscoverySupplierInsights domain={domain} supplierId={supplierId} context={supplierContext} onOpenLead={onOpenLead} />
      </ProfileSection>
      {kind === "internal" && (
        <ProfileSection title="تماس داخلی">
          <p className="text-[11px] font-bold text-navy/85">
            {internal!.calls ? `${faNum(internal!.answered ?? 0)} از ${faNum(internal!.calls)} تماس پاسخ داده` : "بدون سابقهٔ تماس"}
            {internal!.deals ? ` · ${faNum(internal!.deals)} توافق` : ""}
          </p>
        </ProfileSection>
      )}
      <ProfileSection title="خرید از تریبون">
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
          <p className="text-[11px] font-bold text-gold-deep">وضعیت خرید نامشخص است — ممکن است اتصال CRM موقتاً قطع باشد؛ با «بدون خرید» اشتباه گرفته نشود.</p>
        )}
      </ProfileSection>
      {ds && (
        <ProfileSection title="تهاتر">
          <Chip tone={barterChipTone(ds.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[ds.barterEligibility]}</Chip>
          <p className="mt-2 text-[10.5px] font-bold leading-6 text-navy/75">{ds.barterReason}</p>
        </ProfileSection>
      )}
      {kind === "web" && (web?.foundBy?.length ?? 0) > 0 && (
        <CollapsibleBlock title="جست‌وجوی کشف" hint={`${faNum([...new Set(web!.foundBy!.map((f) => f.query))].length)} عبارت`}>
          <ul className="space-y-1.5 text-[10.5px] font-bold text-mist">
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
              <span key={src} className="inline-flex items-center gap-1 rounded-md bg-surface/70 px-1.5 py-0.5 text-[10px] font-bold text-mist">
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
  const seoFam = resolveFamilyMetricDisplay(ds?.scoreFamilies?.seoHealth, ds?.seoHealthScore ?? null, ds?.seoHealthStatus ?? "unknown", ds?.scoreFamilies?.scoringEngineVersion);
  const salesFam = resolveFamilyMetricDisplay(ds?.scoreFamilies?.salesOpportunity, ds?.salesOpportunityScore ?? null, ds?.salesOpportunityStatus ?? "unknown", ds?.scoreFamilies?.scoringEngineVersion);

  return (
    <>
      {timeline.length > 1 && (
        <ProfileSection title="تغییر امتیاز پس از تکمیل خودکار" tone="warn">
          <ul className="space-y-2 text-[11px] font-bold leading-6 text-navy/85">
            {timeline.map((t) => (
              <li key={t.kind + (t.at ?? "")}>
                <span className="text-navy-deep">{t.label}</span>
                {t.at && <span className="text-mist"> · {t.at.slice(0, 10)}</span>}
                <span className="block text-[10px] text-mist">
                  سلامت سئو: {resolveSeoHealthDisplay(t.scores).label} · فرصت فروش: {resolveSalesOpportunityDisplay(t.scores).label}
                </span>
              </li>
            ))}
          </ul>
        </ProfileSection>
      )}
      <ProfileSection title="سه شاخص (همان اعداد بالای کارت)">
        <dl className="grid gap-2 sm:grid-cols-3 text-[11px] font-bold">
          <div className="rounded-lg bg-panel/60 p-2.5">
            <dt className="text-mist">تطابق نیاز</dt>
            <dd className="mt-1 text-[13px] font-black text-navy-deep">{needFit.label}</dd>
            {needFit.usesV3NeedFit && (
              <dd className="mt-1 text-[10px] text-mist">عملیاتی: {faNum(needFit.legacyOperationalScore)}</dd>
            )}
          </div>
          <div className="rounded-lg bg-panel/60 p-2.5">
            <dt className="text-mist">سلامت سئو</dt>
            <dd className="mt-1 text-[13px] font-black text-navy-deep">{seoFam.label}</dd>
          </div>
          <div className="rounded-lg bg-panel/60 p-2.5">
            <dt className="text-mist">فرصت فروش</dt>
            <dd className="mt-1 text-[13px] font-black text-navy-deep">{salesFam.label}</dd>
          </div>
        </dl>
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
            <p className="mt-2 text-[10px] font-bold text-mist">
              موتور {ds.scoreFamilies.scoringEngineVersion} · اعتبار need fit: {confidencePercentLabel(ds.scoreFamilies.needFit.confidence, true)}
            </p>
          )}
          {enrichQ.data?.plan.sections.some((s) => s.id === "backlink_evidence" && s.completeness === "incomplete") && requestId && candidateId ? (
            <p className="mt-2 text-[10px] font-bold text-vio">
              بک‌لینک/رپورتاژ ناقص است — از منوی کاندید «تکمیل خودکار» یا تحلیل جامع همان نیاز را اجرا کنید.
            </p>
          ) : null}
        </CollapsibleBlock>
      )}

      {kind === "web" && web?.evidenceReview && (
        <ProfileSection title="قدرت شواهد">
          <p className="text-[12px] font-extrabold text-navy-deep">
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
    <details className="mt-3 rounded-xl border border-navy/8 bg-surface/40 px-3 py-2 text-[10px] font-bold">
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
