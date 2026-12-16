import { retryParts, incompleteProfile } from "./analysisFeedback";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { api } from "../lib/api";
import { ArrowUpLeft, Ban, Building2, Check, History, EyeOff, ListChecks, Loader2, Mail, MapPin, Phone } from "lucide-react";
import {
  hasOffpageLinkEvidence, hasOffpageReviewCompleted, offpageExternalSeoSettled, offpageScanEffectiveStatus, offpageScanNeedsUserRetry, DISCOVERY_ORIGIN_CARD_LABEL, faNum, formatPhone, isDiscoveryCrmCard, normalizePhone, resolveNeedFitDisplay, TEHRAN_TZ, type DiscoverySupplierHistorySummary,
  type BarterOrg, type BreakdownItem, type CandidateDto, type CandidateOrigin, type CompanyProfileDto,
  type SeoAnalysisReport, type SeoDiscoveryScores, type SupplierEvidenceReview,
} from "@triboon/shared";
import { BarterBadges } from "./BarterBadges";
import { DiscoveryResultMenu, type DiscoveryMenuItem } from "./DiscoveryResultMenu";
import { Chip } from "./ui";
import { SupplierMetricRing } from "./supplier-intelligence/SupplierMetricRing";
import { SiteFavicon } from "./SiteFavicon";
import { StartResearch } from "./CompanyProfile";
import { SeoAnalysisButton } from "./SeoAnalysisButton";
import { DiscoveryOffpageActivity } from "./DiscoveryOffpageActivity";
import { discoverySupplierRowGridClass } from "./discovery-supplier-row-grid";
import { useCatalogAnchor } from "../lib/catalog-anchor";
import { useApp } from "../lib/store";

type WebCand = {
  id: number;
  name: string;
  city: string | null;
  aiReason: string | null;
  origin?: CandidateOrigin;
  runAt?: string | null;
  runByName?: string | null;
  existing?: boolean;
  barterWith: BarterOrg[];
  evidenceReview?: SupplierEvidenceReview;
  profile?: CompanyProfileDto | null;
  discoveryScores?: SeoDiscoveryScores | null;
  seoSections?: import("@triboon/shared").CandidateEnrichmentState["sections"];
  seoFacts?: import("@triboon/shared").SeoFacts | null;
  seoNote?: string | null;
  seoAnalysis?: SeoAnalysisReport | null;
  breakdown?: BreakdownItem[] | null;
};

/** رتبهٔ گوگل از معیار امتیاز؛ توضیح بقیهٔ معیارها داخل کارت جزئیات است. */
function googleResultRank(breakdown: BreakdownItem[] | null | undefined): string | null {
  const note = breakdown?.find((b) => b.kind === "source_rank" && !b.skipped)?.note ?? "";
  const m = note.match(/رتبهٔ\s*(\d+)/);
  return m ? `رتبه در نتایج گوگل · ${faNum(Number(m[1]))}` : null;
}

type SupplierItem = { score: number; domain: string | null } & (
  | { kind: "web"; c: WebCand }
  | { kind: "internal"; c: CandidateDto; web?: WebCand }
  | { kind: "added" | "rejected" | "hidden"; c: { name: string; city: string | null; web?: WebCand } }
);

function cardEvidence(item: SupplierItem) {
  return item.kind === "web" ? item.c : item.kind === "internal" ? item.web : item.kind === "added" ? item.c.web : undefined;
}

const seoChipSm = "!px-1.5 !py-px !text-[9px] !gap-0.5";

function SeoStatus({ web }: { web: WebCand }) {
  const sections = web.seoSections;
  const scanMeta = web.seoFacts?.scan;
  const scan = scanMeta?.status;
  const cov = web.seoFacts?.coverage;
  if (scan === "queued") return <Chip tone="sky" className={seoChipSm}><History size={10}/>{scanMeta?.retryAt ? "تلاش مجدد" : "در صف خارجی"}</Chip>;
  if (scan === "running") return <Chip tone="sky" className={seoChipSm}><Loader2 size={10} className="animate-spin motion-reduce:animate-none"/>در حال بررسی</Chip>;
  if (offpageScanNeedsUserRetry(scanMeta, cov)) return <Chip tone="gold" className={seoChipSm}>{scan === "partial" ? "گزارش ناقص" : "بررسی ناموفق"}</Chip>;
  if (hasOffpageLinkEvidence(web.seoFacts)) return <Chip tone="growth" className={seoChipSm}>✓ سئوی خارجی</Chip>;
  if (hasOffpageReviewCompleted(web.seoFacts)) return <Chip tone="gold" className={seoChipSm}>بدون لینک</Chip>;
  if (sections && [sections.on_page_seo, sections.technical_seo, sections.open_page_score, sections.backlink_evidence, sections.broken_links].some((r) => r?.status === "done")) {
    return <Chip tone="growth" className={seoChipSm}>گزارش موجود</Chip>;
  }
  return <span className="text-[10px] font-bold text-mist">تحلیل نشده</span>;
}

type ContactInfo = Pick<CompanyProfileDto, "phones" | "phoneSources" | "emails">;

function PhoneLine({ phone, source }: { phone: string; source?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <a href={`tel:${normalizePhone(phone).phone ?? phone.replace(/[^+0-9]/g, "")}`} dir="ltr" onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center gap-1.5 text-[13px] font-extrabold tabular-nums hover:underline">
        {formatPhone(phone)} <Phone size={13} className="shrink-0 text-mist" />
      </a>
      {source && /^https?:\/\//i.test(source) && (
        <a href={source} title={source} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-0.5 text-[11px] font-bold text-vio underline decoration-vio/30 underline-offset-4">
          منبع <ArrowUpLeft size={12} />
        </a>
      )}
    </div>
  );
}

function Contact({ item, contact }: { item: SupplierItem; contact?: ContactInfo }) {
  const profile = cardEvidence(item)?.profile;
  if (profile?.status === "pending") {
    return <span className="flex items-center gap-2 text-xs font-bold text-vio"><Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> در حال تحقیق</span>;
  }
  const info = profile?.status === "done" ? profile : contact;
  const [phone, ...others] = info?.phones ?? [];
  const email = info?.emails[0];
  const internal = item.kind === "internal" ? item.c : null;
  const missingPhone = !phone && profile?.status === "done"
    ? profile.siteReviewed ? "شماره‌ای در سایت پیدا نشد" : "شماره‌ای ثبت نشده"
    : !phone && profile?.status === "failed" ? "بررسی سایت کامل نشد" : null;
  if (!phone && !email && !missingPhone && !internal?.calls && !internal?.deals) return null;
  return (
    <div className="space-y-1.5 text-xs font-bold">
      {missingPhone && <span className="flex items-center gap-1.5 text-[11px] font-medium leading-5 text-mist"><Phone size={13} className="shrink-0" />{missingPhone}</span>}
      {phone && <PhoneLine phone={phone} source={info?.phoneSources?.[phone]} />}
      {!!others.length && (
        <details onClick={(e) => e.stopPropagation()} className="space-y-1.5">
          <summary className="cursor-pointer text-[11px] text-vio">{faNum(others.length)} شمارهٔ دیگر</summary>
          {others.map((n, i) => <PhoneLine key={i} phone={n} source={info?.phoneSources?.[n]} />)}
        </details>
      )}
      {email && <div className="flex min-w-0 items-center gap-1.5 font-medium text-mist"><Mail size={13} className="shrink-0" /><bdi dir="ltr" className="truncate" title={email}>{email}</bdi></div>}
      {internal && (internal.calls > 0 || internal.deals > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {internal.calls > 0 && <span>{faNum(internal.calls)} تماس</span>}
          {internal.deals > 0 && <Chip tone="growth">{faNum(internal.deals)} توافق</Chip>}
        </div>
      )}
    </div>
  );
}

const discoveryTime = new Intl.DateTimeFormat("fa-IR", {
  timeZone: TEHRAN_TZ, year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
});

function LastDiscovery({ history, web }: { history?: DiscoverySupplierHistorySummary; web: WebCand | null }) {
  const at = history?.lastWebDiscoveryAt ?? web?.runAt;
  const by = history?.lastWebDiscoveryAt ? history.lastWebDiscoveryBy : web?.runByName;
  const date = at ? new Date(at) : null;
  const when = date && Number.isFinite(date.getTime()) ? discoveryTime.format(date) : null;
  if (!by && !when) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] @3xl:ms-auto font-medium leading-5 text-mist">
      <History size={13} /> آخرین کشف
      {by && <b className="font-bold">{by}</b>}
      {when && <time dateTime={at ?? undefined} className="tabular-nums">· {when}</time>}
    </div>
  );
}

function DiscoveryStatus({ item, pipelineLabel, leadOwner, onRestoreReject }: {
  item: SupplierItem;
  pipelineLabel: string | null;
  leadOwner: string | null;
  onRestoreReject?: () => void;
}) {
  const web = cardEvidence(item) ?? null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 @3xl:flex-col @3xl:items-start">
      <div className="flex flex-wrap gap-1">
        {web && item.kind === "web" && <Chip tone={web.origin === "this_run_web" ? "growth" : "sky"}>{web.origin ? DISCOVERY_ORIGIN_CARD_LABEL[web.origin] : "کشف وب"}</Chip>}
        {web?.evidenceReview?.status === "needs_review" && <Chip tone="gold">نیاز به بررسی</Chip>}
        {web?.existing && web.origin !== "internal" && <BarterBadges barterWith={web.barterWith} compact />}
        {item.kind === "internal" && <Chip tone="navy">داخلی CRM</Chip>}
        {item.kind === "added" && !pipelineLabel && <Chip tone="sky">{web ? "در کشف" : "تأیید شده"}</Chip>}
        {item.kind === "rejected" && (
          onRestoreReject ? (
            <button type="button" onClick={(e) => { e.stopPropagation(); onRestoreReject(); }}
              title="بازگردانی به فهرست پیشنهادها"
              className="rounded-full focus-visible:ring-2 focus-visible:ring-vio">
              <Chip tone="rose">رد شده</Chip>
            </button>
          ) : (
            <Chip tone="rose">رد شده</Chip>
          )
        )}
        {item.kind === "hidden" && <Chip tone="mist">پنهان شده</Chip>}
        {pipelineLabel && <Chip tone="growth">پایپ‌لاین · {pipelineLabel}</Chip>}
      </div>
      {leadOwner && <span className="text-[11px] font-medium text-mist">مسئول: {leadOwner}</span>}
    </div>
  );
}

export function DiscoverySupplierCard({
  item, history, contact, selected, freshRun, pipelineLabel, leadOwner, requestId, menuItems, onToggleSelect, onOpen, onViewSeo, onRestoreReject, liveScore,
}: {
  item: SupplierItem;
  history?: DiscoverySupplierHistorySummary;
  contact?: ContactInfo;
  selected: boolean;
  freshRun?: boolean;
  pipelineLabel: string | null;
  leadOwner: string | null;
  requestId: number | null;
  menuItems: DiscoveryMenuItem[];
  onToggleSelect: () => void;
  onOpen: () => void;
  onViewSeo: () => void;
  onRestoreReject?: () => void;
  liveScore?: number | null;
}) {
  const { kind, domain, score } = item;
  const web = cardEvidence(item) ?? null;
  const internal = kind === "internal" ? item.c : null;
  const name = web?.name || item.c.name || domain || "تأمین‌کننده";
  const anchor = useCatalogAnchor(requestId, internal?.supplierId, domain, name, web?.id);
  const voteCandidateId = web?.id ?? anchor.data;
  const crmCard = isDiscoveryCrmCard({ kind, origin: web?.origin, existingSupplier: web?.existing });
  const researchDomain = domain ?? internal?.domain ?? null;
  const profileBlocksResearch = !!(web?.profile && web.profile.status !== "failed" && !incompleteProfile(web.profile));
  const showResearch = !!requestId && !!researchDomain && (crmCard || !profileBlocksResearch);
  const researchAgain = crmCard || web?.profile?.status === "failed" || !!(web?.profile && incompleteProfile(web.profile));
  const seoCandidateId = voteCandidateId;
  const city = kind === "internal" ? null : item.c.city;
  const interactive = kind !== "rejected" && kind !== "hidden";
  const needFit = resolveNeedFitDisplay(web?.discoveryScores, liveScore ?? score);
  const opportunity = web?.discoveryScores?.scoreFamilies?.salesOpportunity.displayScore;
  const googleRank = googleResultRank(web?.breakdown);
  const rejectedMarker = kind === "rejected" && onRestoreReject ? (
    <button type="button" onClick={(e) => { e.stopPropagation(); onRestoreReject(); }}
      aria-label={`بازگردانی ${name} از رد`}
      title="بازگردانی به فهرست"
      className="grid size-8 place-items-center rounded-lg text-rose-deep transition hover:bg-rose-soft/12 focus-visible:ring-2 focus-visible:ring-vio">
      <Ban size={17} />
    </button>
  ) : kind === "rejected" ? <Ban size={17} className="text-rose-deep" /> : null;
  const marker = kind === "hidden" ? <EyeOff size={17} /> : rejectedMarker ?? (pipelineLabel ? <ListChecks size={18} className="text-growth-deep" /> : null);
  const border = selected ? "border-mint ring-2 ring-mint/15" : freshRun ? "border-growth/30" : "border-navy/10";

  return (
    <article dir="rtl" onClick={interactive ? onOpen : undefined}
      className={`rounded-2xl border bg-panel text-start shadow-sm transition [overflow-wrap:anywhere] ${border} ${interactive ? "cursor-pointer hover:shadow-md focus-within:ring-2 focus-within:ring-vio/30 dark:focus-within:ring-vio/60" : ""}`}>
      <div className={discoverySupplierRowGridClass}>
        <div className="grid place-items-center text-mist">
          {marker ?? (
            <button type="button" aria-label={`انتخاب ${name}`} aria-pressed={selected}
              onClick={(e) => { e.stopPropagation(); onToggleSelect(); }}
              className="grid size-8 place-items-center rounded-lg hover:bg-surface">
              <span className={`grid size-5 place-items-center rounded-md border transition ${selected ? "border-mint bg-mint text-white" : "border-mist/50 dark:border-mist/80 bg-panel text-transparent"}`}>
                <Check size={14} strokeWidth={3} />
              </span>
            </button>
          )}
        </div>

        <div className="flex min-w-0 items-center gap-2.5">
          <div className="grid size-7 shrink-0 place-items-center rounded-xl bg-surface/60 text-vio @sm:size-10">
            {domain ? <SiteFavicon domain={domain} size={26} /> : <Building2 size={19} />}
          </div>
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm font-black leading-6 text-navy-deep" title={name}>
              {domain ? (
                <a href={`https://${domain}`} target="_blank" rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="hover:underline focus-visible:ring-2">
                  {domain === name ? "نام فروشگاه نامشخص" : name}
                </a>
              ) : name}
            </h3>
            {domain && (
              <a href={`https://${domain}`} target="_blank" rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="block truncate text-end text-xs font-medium text-mist hover:underline focus-visible:ring-2">
                <bdi dir="ltr" title={domain}>{domain}</bdi>
              </a>
            )}
            {city && <span className="flex items-center gap-1 text-[11px] font-medium text-mist"><MapPin size={12} />{city}</span>}
          </div>
        </div>

        <div className="col-span-full min-w-0 empty:hidden @3xl:col-span-1 @3xl:col-start-4 @3xl:ps-2 @3xl:row-start-1">
          {web?.profile?.status === "done" && <span className="block text-[10px] text-mist">
            {web.runAt && Date.parse(web.profile.updatedAt) < Date.parse(web.runAt) ? "تحقیق قبلی" : "تحقیق ثبت‌شده"} · {new Date(web.profile.updatedAt).toLocaleDateString("fa-IR", { timeZone: TEHRAN_TZ })}
          </span>}
          <Contact item={item} contact={contact} />
          {showResearch && (
            <StartResearch key={researchDomain!} compact minimal again={researchAgain} retry={!crmCard && researchAgain}
              domain={researchDomain!} name={name} requestId={requestId} />
          )}
        </div>
        <div className="col-span-full min-w-0 @3xl:col-span-1 @3xl:col-start-5 @3xl:row-start-1">
          <DiscoveryStatus item={item} pipelineLabel={pipelineLabel} leadOwner={leadOwner} onRestoreReject={onRestoreReject} />
        </div>

        {domain && requestId && seoCandidateId && (
          <div className="col-span-full flex min-w-0 flex-col gap-1 border-t border-navy/8 pt-2.5 @3xl:col-span-1 @3xl:col-start-6 @3xl:row-start-1 @3xl:border-0 @3xl:pt-0"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex min-w-0 flex-col items-start gap-0.5 @3xl:w-full">
            <SeoAnalysisButton compact sections={web?.seoSections ?? {}} requestId={requestId} candidateId={seoCandidateId} name={name} domain={domain}
              externalDone={offpageExternalSeoSettled(web?.seoFacts, web?.seoSections) && !retryParts(web?.seoSections ?? {}, web?.seoFacts).includes("off_page")}
              seoFacts={web?.seoFacts}
              offpageScanBusy={(() => { const s = offpageScanEffectiveStatus(web?.seoFacts, web?.seoSections) ?? web?.seoFacts?.scan?.status; return s === "queued" || s === "running"; })()}
              analyzedAt={web?.seoAnalysis?.analyzedAt} onViewStored={onViewSeo}>
              {web ? <SeoStatus web={web} /> : <span className="text-[10px] font-bold text-mist">تحلیل سئو</span>}
            </SeoAnalysisButton>
            </div>
            {web && (() => {
              const scan = web.seoFacts?.scan?.status;
              const bl = web.seoSections?.backlink_evidence?.status;
              if (scan === "queued" || scan === "running") {
                return <DiscoveryOffpageActivity mode="discovery_scan" />;
              }
              if (bl === "queued" || bl === "running") {
                return <DiscoveryOffpageActivity mode="enrichment" />;
              }
              return null;
            })()}
          </div>
        )}

        <div className="col-start-3 row-start-1 flex justify-center">
          {needFit.showRing || web || kind === "internal" ? (
            <SupplierMetricRing score={needFit.score} fallbackLabel={needFit.label} size={40} stroke={3.5} caption="تطابق" />
          ) : null}
        </div>
        <div className="col-start-4 row-start-1 flex justify-center @3xl:col-start-7" onClick={(e) => e.stopPropagation()}>
          <DiscoveryResultMenu title={name} items={menuItems} />
        </div>

        <div className="col-span-full flex flex-col gap-2 border-t border-navy/8 pt-2 empty:hidden @3xl:flex-row @3xl:items-center @3xl:justify-between @3xl:gap-6">
          {googleRank && (
            <p className="min-w-0 flex-1 text-xs font-medium leading-5 text-navy">{googleRank}</p>
          )}
          {opportunity != null && (
            <span className="w-fit shrink-0 rounded-full bg-vio/10 px-2.5 py-1 text-[11px] font-extrabold text-vio">
              فرصت فروش · {faNum(opportunity)} از ۱۰۰
            </span>
          )}
          {requestId && voteCandidateId && domain && <DiscoveryVote requestId={requestId} candidateId={voteCandidateId} />}
          {kind === "internal" && anchor.data && !web?.id && (
            <span className="text-[11px] font-bold text-mist">منبع تطابق: CRM (کاتالوگ)</span>
          )}
          {kind === "internal" && !(anchor.data && !web?.id) && item.c.scoreBreakdown?.some((b) => /تطابق دقیق|CRM/i.test(b.note ?? "")) && (
            <span className="text-[11px] font-bold text-mist">منبع تطابق: رابطهٔ ثبت‌شده در CRM</span>
          )}
          <LastDiscovery history={history} web={web} />
        </div>
      </div>
    </article>
  );
}


type Vote = { vote: number; reason?: string | null };

function DiscoveryVote({ requestId, candidateId }: { requestId: number; candidateId: number }) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const key = ["discovery-votes", requestId];
  const votes = useQuery({
    queryKey: key, staleTime: 60_000,
    queryFn: () => api<Record<number, Vote>>(`/discovery/${requestId}/votes`),
  });
  const selected = votes.data?.[candidateId];
  const save = useMutation({
    mutationFn: (body: Vote) => api(`/discovery/${requestId}/candidates/${candidateId}/vote`, { method: "POST", body }),
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Record<number, Vote>>(key);
      qc.setQueryData<Record<number, Vote>>(key, (old = {}) => {
        const next = { ...old };
        if (body.vote) next[candidateId] = body;
        else delete next[candidateId];
        return next;
      });
      return { prev };
    },
    onError: (_e, _b, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      toast("رأی ثبت نشد؛ دوباره تلاش کنید", "danger");
    },
    onSuccess: (_, body) => {
      qc.setQueryData<Record<number, Vote>>(key, (old = {}) => {
        const next = { ...old };
        if (body.vote) next[candidateId] = body;
        else delete next[candidateId];
        return next;
      });
      if (body.vote === 1) toast("مرتبط بودن ثبت شد", "success");
      else if (body.vote === -1) toast("نامرتبط بودن ثبت شد", "success");
      else toast("رأی شما برداشته شد", "info");
    },
  });
  const disabled = save.isPending || !votes.data;
  return (
    <div role="group" aria-label="ارتباط نتیجه با نیاز" className="flex flex-wrap items-center gap-1 text-xs text-mist"
      onClick={e => e.stopPropagation()}>
      {([1, -1] as const).map(value => {
        const active = selected?.vote === value;
        const Icon = value === 1 ? ThumbsUp : ThumbsDown;
        const label = value === 1 ? "مرتبط" : "نامرتبط";
        return <button type="button" key={value} aria-label={label} aria-pressed={active}
          disabled={disabled} onClick={() => save.mutate({ vote: active ? 0 : value })}
          className={`grid size-9 place-items-center rounded-full hover:bg-surface focus-visible:ring-2 disabled:opacity-50 ${active ? value === 1 ? "bg-growth/15 text-growth-deep" : "bg-rose/15 text-rose-deep" : ""}`}>
          <Icon size={16} fill={active ? "currentColor" : "none"} />
        </button>;
      })}
      {votes.isError && <button type="button" onClick={() => void votes.refetch()}>دریافت دوبارهٔ رأی</button>}
    </div>
  );
}
