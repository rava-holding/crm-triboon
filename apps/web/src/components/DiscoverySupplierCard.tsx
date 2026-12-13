import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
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
import { Chip } from "./ui";
import { resolveNeedFitDisplay } from "@triboon/shared";
import { SupplierMetricRing } from "./supplier-intelligence/SupplierMetricRing";
import { SiteFavicon } from "./SiteFavicon";
import { SeoAnalysisButton } from "./SeoAnalysisButton";
import { discoverySupplierRowGridClass } from "./discovery-supplier-row-grid";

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
  if (c.seoAnalysis?.analyzedAt) return { text: "تحلیل شده", tone: "growth" };
  if (c.seoAnalysis?.status === "partial") return { text: "ناقص", tone: "gold" };
  if (c.seoNote?.trim()) return { text: "بدون شواهد کامل", tone: "gold" };
  return { text: "تحلیل نشده", tone: "mist" };
}

function fmtRunAt(iso: string | null | undefined) {
  if (!iso) return null;
  try {
    const d = new Date(iso);
    return d.toLocaleString("fa-IR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return null;
  }
}

function Cell({ children, className = "", stop }: { children: ReactNode; className?: string; stop?: boolean }) {
  const stopEv = stop
    ? { onClick: (e: MouseEvent) => e.stopPropagation(), onKeyDown: (e: KeyboardEvent) => e.stopPropagation() }
    : {};
  return <div className={`min-w-0 text-start ${className}`} {...stopEv}>{children}</div>;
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

  const runWhen = kind === "web" && web!.runAt ? fmtRunAt(web!.runAt) : null;
  const runWho = kind === "web" && web!.runByName ? web!.runByName : null;

  return (
    <article
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={interactive ? onOpen : undefined}
      onKeyDown={interactive ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } } : undefined}
      className={`glass overflow-x-auto rounded-lg border border-navy/[0.06] transition ${interactive ? "cursor-pointer hover:border-vio/20 hover:shadow-sm" : ""} ${ring}`}
      dir="rtl"
    >
      <div className={`${discoverySupplierRowGridClass} px-2 py-1.5`}>
        {/* ۱ انتخاب */}
        <Cell className="flex justify-center">
          {kind === "hidden" ? (
            <span title="حذف‌شده" className="grid size-7 place-items-center rounded-md bg-navy/10 text-mist"><EyeOff size={14} /></span>
          ) : kind === "rejected" ? (
            <span title="رد شده" className="grid size-7 place-items-center rounded-md bg-rose-soft/20 text-rose-deep"><Ban size={14} /></span>
          ) : inPipe ? (
            <span title="در پایپ‌لاین" className="grid size-7 place-items-center rounded-md bg-growth/20 text-growth-deep"><ListChecks size={14} /></span>
          ) : (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onToggleSelect(); }}
              aria-label="انتخاب"
              aria-pressed={selected}
              className={`grid size-7 place-items-center rounded-md border-2 transition ${selected ? "border-mint bg-mint text-white" : "border-navy/20 bg-panel text-transparent hover:border-mint"}`}
            >
              <Check size={14} />
            </button>
          )}
        </Cell>

        {/* ۲ معرفی */}
        <Cell>
          <div className="flex min-w-0 items-center gap-1.5">
            {domain && kind !== "internal" ? <SiteFavicon domain={domain} size={20} /> : null}
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-black text-navy-deep">{displayName}</p>
              {domain && kind !== "internal" ? (
                <p className="truncate text-[10px] font-bold text-mist" dir="ltr">{domain}</p>
              ) : null}
              {city ? <p className="truncate text-[9.5px] font-bold text-mist/90">{city}</p> : null}
            </div>
          </div>
        </Cell>

        {/* ۳ تماس */}
        <Cell>
          {kind === "web" && web!.profile?.status === "pending" ? (
            <p className="inline-flex items-center gap-1 text-[10px] font-extrabold text-vio">
              <Loader2 size={10} className="animate-spin motion-reduce:animate-none" /> در حال تحقیق
            </p>
          ) : contact ? (
            <p className="line-clamp-2 text-[10px] font-bold leading-4 text-navy/85" dir="ltr">{contact}</p>
          ) : (
            <span className="text-[10px] font-bold text-mist/80">—</span>
          )}
        </Cell>

        {/* ۴ کشف */}
        <Cell>
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap gap-0.5">
              {kind === "web" && web!.origin === "this_run_web" && <Chip tone="mint">{DISCOVERY_ORIGIN_CARD_LABEL.this_run_web}</Chip>}
              {kind === "web" && web!.origin === "prior_run" && <Chip tone="mist">اجرا قبلی</Chip>}
              {kind === "internal" && <Chip tone="mist">داخلی</Chip>}
              {kind === "rejected" && <Chip tone="rose">رد شده</Chip>}
              {kind === "hidden" && <Chip tone="mist">حذف‌شده</Chip>}
              {kind === "web" && web!.evidenceReview?.status === "needs_review" && <Chip tone="gold">بررسی شواهد</Chip>}
              {kind === "web" && web!.existing && web!.origin !== "internal" && web!.barterWith.length > 0 && <BarterBadges barterWith={web!.barterWith} compact />}
            </div>
            {(runWho || runWhen) && (
              <p className="text-[9.5px] font-bold leading-4 text-mist">
                {runWho ? <span>کاشف: {runWho}</span> : null}
                {runWho && runWhen ? <span> · </span> : null}
                {runWhen ? <span dir="ltr">{runWhen}</span> : null}
              </p>
            )}
          </div>
        </Cell>

        {/* ۵ پایپ‌لاین */}
        <Cell>
          {inPipe ? (
            <div className="flex flex-col gap-0.5">
              <Chip tone="growth">{pipeRich ? "در پایپ‌لاین" : `پایپ‌لاین${pipelineLabel ? ` · ${pipelineLabel}` : ""}`}</Chip>
              {leadOwner ? <span className="text-[9.5px] font-bold text-mist">مسئول: {leadOwner}</span> : null}
            </div>
          ) : kind === "internal" && (internal!.deals > 0) ? (
            <Chip tone="gold">{faNum(internal!.deals)} توافق</Chip>
          ) : (
            <span className="text-[10px] font-bold text-mist/80">—</span>
          )}
        </Cell>

        {/* ۶ منو */}
        <Cell className="flex justify-center" stop>
          <DiscoveryResultMenu title={cardName} items={menuItems} />
        </Cell>

        {/* ۷ سئو */}
        <Cell className="flex flex-col items-center gap-0.5" stop>
          {kind === "web" && requestId ? (
            <SeoAnalysisButton
              requestId={requestId}
              candidateId={web!.id}
              analyzedAt={web!.seoAnalysis?.analyzedAt ?? null}
              onViewStored={interactive ? onOpen : undefined}
            />
          ) : (
            <span className="text-[10px] text-mist">—</span>
          )}
          {seoChip ? <Chip tone={seoChip.tone}>{seoChip.text}</Chip> : null}
        </Cell>

        {/* ۸ امتیاز (سمت چپ) */}
        <Cell className="flex justify-center" stop>
          {kind === "web" ? (
            <SupplierMetricRing score={needFit.showRing ? needFit.score : null} fallbackLabel={needFit.label} size={34} stroke={3} caption="تطابق" />
          ) : kind === "internal" ? (
            <SupplierMetricRing score={score} fallbackLabel={String(score)} size={34} stroke={3} caption="تطابق" />
          ) : null}
        </Cell>
      </div>

      {reasonLine ? (
        <p className="border-t border-navy/[0.04] px-2 py-1 text-[9.5px] font-bold leading-4 text-mist line-clamp-1">{reasonLine}</p>
      ) : null}
    </article>
  );
}