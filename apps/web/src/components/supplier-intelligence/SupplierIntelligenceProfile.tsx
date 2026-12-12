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

const TABS: { id: TabId; label: string; guide: string }[] = [
  {
    id: "summary",
    label: "خلاصه",
    guide: "آنچه برای تصمیم لازم است: راه تماس، چرا پیشنهاد شده، شواهد قوی و مواردی که هنوز قطعی نیست (رد خودکار نیست).",
  },
  {
    id: "seo",
    label: "تحلیل سئو",
    guide: "وضعیت صفحه، بک‌لینک، اعتبار دامنه و تکمیل خودکار بخش‌های ناقص — هر ردیف توضیح فارسی دارد.",
  },
  {
    id: "history",
    label: "سوابق",
    guide: "رابطه با تریبون، پایپ‌لاین، خرید خدمات، تهاتر و اینکه از کجا و با چه جست‌وجویی پیدا شده.",
  },
  {
    id: "scoring",
    label: "امتیازدهی",
    guide: "معنی هر عدد: تطابق نیاز، سلامت سئو، فرصت فروش خدمات تریبون و جزئیات معیارهای پشت امتیاز.",
  },
];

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
                seoPhase2={!!features?.seoInsightsPhase2}
                size="drawer"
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
      <ProfileSection
        title="معرفی و تماس"
        subtitle="شماره، ایمیل و شبکه‌های اجتماعی از سایت یا تحقیق شرکت — برای تماس مستقیم از همین‌جا استفاده کنید."
      >
        {kind === "web" ? (
          web?.profile ? <CompanyProfile profile={web.profile} requestId={requestId} /> : <StartResearch domain={web!.domain} name={web!.name} requestId={requestId} />
        ) : (
          <p className="text-[11.5px] font-bold text-navy">{internal!.name}</p>
        )}
      </ProfileSection>

      {kind === "internal" && internal!.products.length > 0 && (
        <ProfileSection title="محصولات و خدمات" subtitle="ثبت‌شده در CRM داخلی برای این تأمین‌کننده.">
          <div className="flex flex-wrap gap-1.5">{internal!.products.map((p) => <Chip key={p} tone="mist">{p}</Chip>)}</div>
        </ProfileSection>
      )}

      <ProfileSection
        title="چرا این فروشگاه پیشنهاد شده؟"
        subtitle="جمع‌بندی از معیارهای امتیازدهی ذخیره‌شده هنگام کشف — نه متن آزاد مدل."
        tone={reason ? "success" : "default"}
      >
        {reason ? (
          <>
            <p className="text-[12.5px] font-bold leading-7 text-navy/90">{reason}</p>
            <p className="mt-2 text-[10px] font-bold text-mist">این جمله یعنی مهم‌ترین نقطه‌های قوت در ارزیابی خودکار بوده‌اند؛ جزئیات هر معیار در تب «امتیازدهی» است.</p>
          </>
        ) : (
          <p className="text-[11.5px] font-bold text-mist">خلاصهٔ خودکار از معیارها ساخته نشد — تب امتیازدهی را ببینید یا امتیازدهی دوباره انجام دهید.</p>
        )}
        {kind === "web" && web?.aiReason && !web.aiReason.startsWith("رد") && (
          <details className="mt-3 rounded-xl bg-surface/60 p-2.5 text-[10.5px] font-bold text-mist">
            <summary className="cursor-pointer font-black text-navy">یادداشت خام مدل (فقط مرجع داخلی تیم)</summary>
            <p className="mt-2 leading-6">{web.aiReason}</p>
          </details>
        )}
      </ProfileSection>

      {evidence.length > 0 && (
        <ProfileSection title="شواهد مثبت تطابق با نیاز" subtitle="مواردی که در ارزیابی امتیاز گرفته‌اند یا در متن/سایت دیده شده‌اند.">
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
        <ProfileSection
          title="هنوز قطعی نیست (نیاز به بررسی یا تکمیل)"
          subtitle="این‌ها رد کردن فروشگاه نیست — یعنی دادهٔ کافی برای آن معیار نبوده یا هنوز اجرا نشده. با تکمیل سئو یا تماس دستی می‌توانید شفاف کنید."
          tone="warn"
        >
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
        <ProfileSection title="یادداشت‌های اعتبارسنجی مستند" subtitle="ثبت‌شده توسط سیستم هنگام بررسی شواهد.">
          <ul className="space-y-1.5 text-[11px] font-bold leading-6 text-navy/85">
            {web.evidenceReview.documentedNotes.map((n) => (
              <li key={n}>• {n}</li>
            ))}
          </ul>
        </ProfileSection>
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

  const actHelp = seoActivityHelp(act);
  const insHelp = seoInsightsHelp(ins);

  return (
    <>
      <ProfileSection title="وضعیت کلی سئو" subtitle="خلاصهٔ قبل از جزئیات؛ اگر «بررسی‌نشده» است، پایین پنل «تکمیل اطلاعات» خودکار اجرا می‌شود.">
        <dl className="grid gap-3 text-[11px] font-bold sm:grid-cols-2">
          <div className="rounded-lg bg-panel/60 p-2.5">
            <dt className="text-mist">بک‌لینک و رپورتاژ در وب</dt>
            <dd className="mt-1 text-[12px] font-black text-navy-deep">{actLabel}</dd>
            <dd className="mt-1 text-[10px] font-bold leading-5 text-mist">{actHelp}</dd>
          </div>
          <div className="rounded-lg bg-panel/60 p-2.5">
            <dt className="text-mist">سئوی داخلی و تکنیکال (صفحهٔ اصلی)</dt>
            <dd className="mt-1 text-[12px] font-black text-navy-deep">{insLabel}</dd>
            <dd className="mt-1 text-[10px] font-bold leading-5 text-mist">{insHelp}</dd>
          </div>
        </dl>
      </ProfileSection>

      {(web.seoAnalysis || web.seoAnalysisNote) && <SeoAnalysisPanel report={web.seoAnalysis} note={web.seoAnalysisNote} siteDomain={web.domain} />}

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
                {s.targetUrl && (
                  <p>
                    <span className="text-mist">مقصد: </span>
                    <a href={s.targetUrl} target="_blank" rel="noopener noreferrer" dir="ltr" className="break-all text-vio hover:underline">{s.targetUrl}</a>
                  </p>
                )}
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
      <ProfileSection title="پایپ‌لاین و روابط فعلی" subtitle="اگر این تأمین‌کننده قبلاً سرنخ یا قرارداد داشته، اینجا دیده می‌شود.">
        <DiscoverySupplierInsights domain={domain} supplierId={supplierId} context={supplierContext} onOpenLead={onOpenLead} />
      </ProfileSection>
      {kind === "internal" && (
        <ProfileSection title="سابقه تماس داخلی" subtitle="از CRM عملیاتی تیم شما.">
          <p className="text-[11px] font-bold text-navy/85">
            {internal!.calls ? `${faNum(internal!.answered ?? 0)} از ${faNum(internal!.calls)} تماس پاسخ داده` : "بدون سابقهٔ تماس"}
            {internal!.deals ? ` · ${faNum(internal!.deals)} توافق ثبت‌شده` : ""}
          </p>
        </ProfileSection>
      )}
      <ProfileSection title="خرید از تریبون (CRM رسمی)" subtitle="فقط خریدهای تأییدشده از CRM تریبون — جدا از شواهد سئو.">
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
        <ProfileSection title="صلاحیت تهاتر (بارتری)" subtitle="بر اساس لیست‌ها و سیاست تهاتر تریبون، نه فقط امتیاز عددی.">
          <Chip tone={barterChipTone(ds.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[ds.barterEligibility]}</Chip>
          <p className="mt-2 text-[10.5px] font-bold leading-6 text-navy/75">{ds.barterReason}</p>
        </ProfileSection>
      )}
      {kind === "web" && (web?.foundBy?.length ?? 0) > 0 && (
        <ProfileSection title="با چه جست‌وجویی پیدا شد؟" subtitle="عبارت‌هایی که در همان اجرای کشف منجر به دیدن این دامنه شدند.">
          <ul className="space-y-1.5 text-[10.5px] font-bold text-mist">
            {[...new Map(web!.foundBy!.map((f) => [f.query, f.source])).entries()].map(([q, src]) => (
              <li key={q} className="flex flex-wrap items-center gap-1.5">
                <Chip tone="mist">{q}</Chip>
                <span>از {sourceLabel(src)}</span>
              </li>
            ))}
          </ul>
        </ProfileSection>
      )}
      {kind === "web" && web?.source && (
        <ProfileSection title="کانال‌های کشف" subtitle="موتور جست‌وجو یا دایرکتوری‌هایی که این نتیجه از آن‌ها آمده.">
          <div className="flex flex-wrap gap-1">
            {web!.source.split("+").filter((src) => src !== "internal" && src !== "history").map((src) => (
              <span key={src} className="inline-flex items-center gap-1 rounded-md bg-surface/70 px-1.5 py-0.5 text-[10px] font-bold text-mist">
                <SourceLogo source={src === "serpapi" ? "google" : src} size={11} />
                {sourceLabel(src)}
              </span>
            ))}
          </div>
        </ProfileSection>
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
        <ProfileSection title="تغییر امتیاز بعد از تکمیل اطلاعات" subtitle="مقایسهٔ لحظهٔ کشف با بعد از اجرای تکمیل در تب تحلیل سئو." tone="warn">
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
      <ProfileSection
        title="سه شاخص اصلی"
        subtitle="هر شاخص مستقل است: می‌توانید تطابق بالا ولی سئو ضعیف داشته باشید — قبل از پیشنهاد تهاتر هر سه را ببینید."
      >
        <dl className="grid gap-3 sm:grid-cols-3 text-[11px] font-bold">
          <div className="rounded-lg bg-panel/60 p-2.5">
            <dt className="text-mist">تطابق با نیاز</dt>
            <dd className="mt-1 text-[13px] font-black text-navy-deep">{needFit.label}</dd>
            <dd className="mt-1 text-[10px] font-bold leading-5 text-mist">چقدر محصول/خدمت و سیگنال سایت با نیاز ثبت‌شده هم‌خوان است.</dd>
            {needFit.usesV3NeedFit && (
              <dd className="mt-1 text-[10px] text-mist">امتیاز لیست (قدیمی): {faNum(needFit.legacyOperationalScore)}</dd>
            )}
          </div>
          <div className="rounded-lg bg-panel/60 p-2.5">
            <dt className="text-mist">سلامت سئو</dt>
            <dd className="mt-1 text-[13px] font-black text-navy-deep">{seoFam.label}</dd>
            <dd className="mt-1 text-[10px] font-bold leading-5 text-mist">On-page، تکنیکال و شواهد خارجی — وقتی داده نیست «نامشخص» نشان می‌دهد نه صفر قطعی.</dd>
          </div>
          <div className="rounded-lg bg-panel/60 p-2.5">
            <dt className="text-mist">فرصت فروش خدمات تریبون</dt>
            <dd className="mt-1 text-[13px] font-black text-navy-deep">{salesFam.label}</dd>
            <dd className="mt-1 text-[10px] font-bold leading-5 text-mist">پتانسیل فروش رپورتاژ، بک‌لینک و خدمات سئو به این فروشگاه.</dd>
          </div>
        </dl>
      </ProfileSection>

      {bd?.length ? (
        <ProfileSection title="جزئیات معیارهای امتیاز" subtitle="هر ردیف یک سوال ارزیابی است؛ توضیح کوتاه کنار هر معیار در لیست بازشونده.">
          <ScoreExplain score={legacyScore} breakdown={bd} dataSources={kind === "web" ? web?.dataSources : undefined} seoNote={kind === "web" ? web?.seoNote : undefined} />
          <p className="mt-2 text-[10px] font-bold text-mist">عدد حلقهٔ بالای کارت همان «امتیاز عملیاتی» برای مرتب‌سازی لیست است.</p>
        </ProfileSection>
      ) : null}

      {ds && (
        <ProfileSection title="شاخص‌های پیشرفته (فاز ۲ و ۳)" subtitle="تفکیک دقیق‌تر برای تیم فروش و سئو.">
          <SeoDiscoveryScoreExplain scores={ds} legacyScore={legacyScore} />
          {ds.scoreFamilies?.scoringEngineVersion === "v3" && (
            <details className="mt-3 rounded-lg bg-panel/80 p-2 text-[10px] font-bold text-mist">
              <summary className="cursor-pointer font-black text-navy">جزئیات فنی موتور</summary>
              <p className="mt-2">نسخه: {ds.scoreFamilies.scoringEngineVersion}</p>
              <p>زمان need fit: {ds.scoreFamilies.needFit.computedAt}</p>
              <p>اعتبار شواهد need fit: {confidencePercentLabel(ds.scoreFamilies.needFit.confidence, true)}</p>
            </details>
          )}
        </ProfileSection>
      )}

      {kind === "web" && web?.evidenceReview && (
        <ProfileSection title="قدرت کلی شواهد" subtitle="جمع‌بندی سیستم از کیفیت منابع و تطابق — مستقل از یک معیار تنها.">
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
    completed_no_evidence: "جست‌وجو انجام شد؛ نمونهٔ لینک پیدا نشد",
    completed_with_evidence: "نمونهٔ بک‌لینک یا رپورتاژ یافت شد",
  };
  return m[s] ?? s;
}

function seoActivityHelp(s: string): string {
  const m: Record<string, string> = {
    never_queued: "در این کشف مرحلهٔ جست‌وجوی بک‌لینک اجرا نشده — از تکمیل اطلاعات می‌توانید فعالش کنید.",
    completed_with_evidence: "حداقل یک صفحهٔ لینک‌دهنده در نتایج دیده شد؛ جزئیات در بخش شواهد پایین همین تب.",
    completed_no_evidence: "جست‌وجو انجام شد ولی نمونه ثبت نشد — معادل «هیچ بک‌لینکی در دنیا نیست» نیست.",
    failed: "جست‌وجو یا خواندن صفحه خطا داد؛ دوباره تکمیل یا امتیازدهی را امتحان کنید.",
    budget_skipped: "به‌خاطر سقف زمانی کشف همهٔ کاندیدها بررسی نشدند.",
  };
  return m[s] ?? "وضعیت ثبت‌شده در facts همین کاندید.";
}

function seoInsightsLabel(s: string): string {
  const m: Record<string, string> = {
    never_queued: "هنوز تحلیل نشده",
    partial: "ناقص — بخشی از HTML/تکنیکال موجود است",
    failed: "تحلیل خطا داد",
    completed_no_evidence: "تحلیل شد؛ شواهد مستند کم",
    completed_with_evidence: "تحلیل با شواهد مستند",
    budget_skipped: "به‌خاطر محدودیت کامل نشد",
    cancelled: "لغو شده",
    queued: "در صف",
  };
  return m[s] ?? s;
}

function seoInsightsHelp(s: string): string {
  const m: Record<string, string> = {
    never_queued: "صفحهٔ اصلی هنوز برای عنوان، متا و تیترها خوانده نشده.",
    completed_with_evidence: "گزارش On-page در بخش پایین قابل مشاهده است.",
    partial: "بعضی فیلدها خالی‌اند — تکمیل خودکار در پایین تب را ببینید.",
    failed: "خواندن سایت یا پردازش HTML مشکل داشت؛ دلیل در گزارش یا تکمیل اطلاعات می‌آید.",
  };
  return m[s] ?? "بر اساس آخرین گزارش seoAnalysis ذخیره‌شده.";
}