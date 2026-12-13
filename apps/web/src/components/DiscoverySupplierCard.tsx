import { Ban, Check, EyeOff, ListChecks, Loader2 } from "lucide-react";
import {
  DISCOVERY_ORIGIN_CARD_LABEL,
  faNum,
  type BarterOrg,
  type CandidateDto,
  type CandidateOrigin,
  type CompanyProfileDto,
  type SeoAnalysisReport,
  type SeoDiscoveryScores,
  type SupplierEvidenceReview,
} from "@triboon/shared";
import { BarterBadges } from "./BarterBadges";
import { DiscoveryResultMenu, type DiscoveryMenuItem } from "./DiscoveryResultMenu";
import { Chip, HoverTip } from "./ui";
import { resolveNeedFitDisplay } from "@triboon/shared";
import { SupplierMetricRing } from "./supplier-intelligence/SupplierMetricRing";
import { SeoAnalysisButton } from "./SeoAnalysisButton";
import { sourceLabel } from "../lib/scoring";

type WebCand = {
  id: number;
  domain: string;
  name: string;
  city: string | null;
  source: string;
  score: number;
  aiReason: string | null;
  origin?: CandidateOrigin;
  runAt?: string | null;
  runByName?: string | null;
  existing?: boolean;
  barterWith: BarterOrg[];
  evidenceReview?: SupplierEvidenceReview;
  profile?: CompanyProfileDto | null;
  discoveryScores?: SeoDiscoveryScores | null;
  seoNote?: string | null;
  seoAnalysis?: SeoAnalysisReport | null;
};

function contactLine(profile: CompanyProfileDto | null | undefined): string | null {
  if (!profile?.status || profile.status !== "done") return null;
  const phone = profile.phones[0];
  const email = profile.emails[0];
  if (phone && email) return `${phone} · ${email}`;
  return phone ?? email ?? null;
}

function seoStatusLabel(c: WebCand): { text: string; tone: "growth" | "gold" | "mist" | "vio" } {
  if (c.seoAnalysis?.analyzedAt) return { text: "سئو: تحلیل شده", tone: "growth" };
  if (c.seoAnalysis?.status === "partial") return { text: "سئو: ناقص", tone: "gold" };
  if (c.seoNote?.trim()) return { text: "سئو: بدون شواهد کامل", tone: "gold" };
  return { text: "سئو: تحلیل نشده", tone: "mist" };
}

function fmtRunAt(iso: string | null | undefined) {
  if (!iso) return null;
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("fa-IR", { month: "short", day: "numeric" });
  } catch {
    return null;
  }
}

export function DiscoverySupplierCard({
  kind,
  score,
  web,
  internal,
  added,
  rejected,
  hidden,
  selected,
  freshRun,
  pipelineLabel,
  pipeRich,
  leadOwner,
  requestId,
  seoPhase2: _seoPhase2,
  cardName,
  menuItems,
  interactive,
  onToggleSelect,
  onOpen,
  liveScore,
  liveReason,
}: {
  kind: "web" | "internal" | "added" | "rejected" | "hidden";
  score: number;
  web?: WebCand;
  internal?: CandidateDto;
  added?: { domain: string; name: string; city: string | null; leadOwnerName?: string | null };
  rejected?: { domain: string; name: string; city: string | null };
  hidden?: { domain: string | null; name: string; city: string | null; leadStage?: string | null };
  selected: boolean;
  freshRun?: boolean;
  pipelineLabel: string | null;
  pipeRich: boolean;
  leadOwner: string | null;
  requestId: number | null;
  seoPhase2: boolean;
  cardName: string;
  menuItems: DiscoveryMenuItem[];
  interactive: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
  liveScore?: number | null;
  liveReason?: string | null;
}) {
  const inPipe = pipelineLabel !== null;
  const ring =
    kind === "hidden"
      ? "opacity-85 ring-1 ring-navy/12"
      : kind === "rejected"
        ? "bg-rose-soft/[0.07] opacity-80 ring-1 ring-rose-soft/30"
        : inPipe
          ? "bg-growth/[0.08] ring-1 ring-growth/35"
          : freshRun
            ? "bg-mint/[0.09] ring-1 ring-mint/45 dark:bg-mint/[0.12] dark:ring-mint/35"
            : selected
              ? "ring-2 ring-mint/50"
              : "";

  const domain =
    kind === "web"
      ? web!.domain
      : kind === "added"
        ? added!.domain
        : kind === "rejected"
          ? rejected!.domain
          : hidden?.domain ?? null;

  const displayName =
    kind === "internal"
      ? internal!.name
      : kind === "web"
        ? web!.name
        : kind === "added"
          ? added!.name
          : kind === "rejected"
            ? rejected!.name
            : hidden!.name;

  const city =
    kind === "web"
      ? web!.city
      : kind === "added"
        ? added!.city
        : kind === "rejected"
          ? rejected!.city
          : hidden?.city ?? null;

  const seoChip = kind === "web" ? seoStatusLabel(web!) : null;
  const contact = kind === "web" ? contactLine(web!.profile) : null;

  const needFit = kind === "web"
    ? resolveNeedFitDisplay(web!.discoveryScores, liveScore ?? score)
    : resolveNeedFitDisplay(null, score);
  const reasonLine = kind === "web"
    ? (liveReason ?? web!.aiReason ?? null)
    : null;
  const runMeta = kind === "web" && (web!.runAt || web!.runByName)
    ? [web!.runByName ? `کاشف: ${web!.runByName}` : null, web!.runAt ? fmtRunAt(web!.runAt) : null].filter(Boolean).join(" · ")
    : null;

  return (
    <article
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={interactive ? onOpen : undefined}
      onKeyDown={interactive ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } } : undefined}
      className={`glass flex flex-col gap-2 rounded-xl border border-navy/[0.06] px-3 py-2.5 transition sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-1 ${interactive ? "cursor-pointer hover:border-vio/20 hover:shadow-sm" : ""} ${ring}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
        {kind === "hidden" ? (
          <span title="حذف‌شده" className="grid size-7 shrink-0 place-items-center rounded-lg bg-navy/10 text-mist"><EyeOff size={14} /></span>
        ) : kind === "rejected" ? (
          <span title="رد شده" className="grid size-7 shrink-0 place-items-center rounded-lg bg-rose-soft/20 text-rose-deep"><Ban size={14} /></span>
        ) : inPipe ? (
          <span title="در پایپ‌لاین" className="grid size-7 shrink-0 place-items-center rounded-lg bg-growth/20 text-growth-deep"><ListChecks size={14} /></span>
        ) : (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onToggleSelect(); }}
            aria-label="انتخاب"
            aria-pressed={selected}
            className={`grid size-7 shrink-0 place-items-center rounded-lg border-2 transition ${selected ? "border-mint bg-mint text-white" : "border-navy/20 bg-panel text-transparent hover:border-mint"}`}
          >
            <Check size={14} />
          </button>
        )}

        <div className="min-w-0 flex-1 text-start">
          {domain && kind !== "internal" ? (
            <div className="truncate text-[14px] font-black leading-snug text-navy-deep" dir="ltr">{domain}</div>
          ) : (
            <div className="truncate text-[14px] font-black leading-snug text-navy-deep">{displayName}</div>
          )}
          {(displayName !== domain || city) && domain && (
            <div className="mt-0.5 truncate text-[11px] font-bold text-mist">
              {displayName !== domain ? displayName : ""}
              {displayName !== domain && city ? " · " : ""}
              {city ?? ""}
            </div>
          )}
          {kind === "web" && web!.profile?.status === "pending" && (
            <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-extrabold text-vio">
              <Loader2 size={10} className="animate-spin motion-reduce:animate-none" /> تحقیق شرکت
            </p>
          )}
          {contact && (
            <p className="mt-1 truncate text-[10.5px] font-bold text-navy/80" dir="ltr">{contact}</p>
          )}
        </div>

        <div className="ms-auto flex shrink-0 items-center gap-1.5 sm:ms-0" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {kind === "web" && requestId ? (
            <SeoAnalysisButton
              requestId={requestId}
              candidateId={web!.id}
              analyzedAt={web!.seoAnalysis?.analyzedAt ?? null}
              onViewStored={interactive ? onOpen : undefined}
            />
          ) : null}
          <DiscoveryResultMenu title={cardName} items={menuItems} />
        </div>
      </div>

      <div className="flex w-full flex-wrap items-center gap-1 text-[9.5px] font-bold sm:w-auto sm:flex-1 sm:min-w-[8rem]">
        {kind === "web" && web!.origin === "this_run_web" && <Chip tone="mint">{DISCOVERY_ORIGIN_CARD_LABEL.this_run_web}</Chip>}
        {kind === "web" && web!.origin === "prior_run" && <Chip tone="mist">اجرا قبلی</Chip>}
        {kind === "internal" && <Chip tone="mist">داخلی</Chip>}
        {kind === "rejected" && <Chip tone="rose">رد شده</Chip>}
        {kind === "hidden" && <Chip tone="mist">حذف‌شده</Chip>}
        {inPipe && !pipeRich && <Chip tone="growth">پایپ‌لاین{pipelineLabel ? ` · ${pipelineLabel}` : ""}</Chip>}
        {leadOwner && !pipeRich && <Chip tone="sky">مسئول: {leadOwner}</Chip>}
        {kind === "web" && web!.existing && web!.origin !== "internal" && web!.barterWith.length > 0 && <BarterBadges barterWith={web!.barterWith} compact />}
        {kind === "web" && web!.evidenceReview?.status === "needs_review" && <Chip tone="gold">بررسی شواهد</Chip>}
        {kind === "internal" && (internal!.deals > 0) && <Chip tone="gold">{faNum(internal!.deals)} توافق</Chip>}
        {seoChip && <Chip tone={seoChip.tone}>{seoChip.text}</Chip>}
        {runMeta ? <span className="text-mist">{runMeta}</span> : null}
        {kind === "web" && (() => {
          const srcs = web!.source.split("+").filter((s) => s !== "internal" && s !== "history");
          if (!srcs.length) return null;
          return (
            <HoverTip text={srcs.map(sourceLabel).join("، ")}>
              <span className="cursor-help text-mist underline decoration-dotted">{faNum(srcs.length)} منبع</span>
            </HoverTip>
          );
        })()}
      </div>

      {reasonLine ? (
        <p className="w-full basis-full text-[10px] font-bold leading-5 text-mist line-clamp-1 sm:order-last">{reasonLine}</p>
      ) : null}

      <div className="flex shrink-0 items-center justify-end sm:ms-auto" onClick={(e) => e.stopPropagation()}>
        {kind === "web" ? (
          <SupplierMetricRing score={needFit.showRing ? needFit.score : null} fallbackLabel={needFit.label} size={40} stroke={3.5} caption="تطابق نیاز" />
        ) : kind === "internal" ? (
          <SupplierMetricRing score={score} fallbackLabel={String(score)} size={40} stroke={3.5} caption="تطابق نیاز" />
        ) : null}
      </div>
    </article>
  );
}