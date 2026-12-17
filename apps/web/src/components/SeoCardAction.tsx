import { CircleCheck, Gauge, Link2Off, Loader2, RotateCw } from "lucide-react";
import {
  limitedByMissingScores, hasOffpageLinkEvidence, hasOffpageReviewCompleted, offpageScanEffectiveStatus,
  needsOffpageRepair, type SeoFacts,
} from "@triboon/shared";
import type { Sections } from "./analysisFeedback";
import { HoverTip } from "./ui";

type Props = {
  name: string;
  open: boolean;
  onClick: () => void;
  facts?: SeoFacts | null;
  sections?: Sections;
  preparing?: boolean;
  running: boolean;
  queued: boolean;
  retry: boolean;
  connectionError: boolean;
  failed: boolean;
  hasReport: boolean;
};

function presentation(p: Props) {
  if (p.preparing) return { Icon: Loader2, tone: "text-sky-soft", hint: "در حال آماده‌سازی تحلیل سئو" };
  const { facts, sections } = p;
  const scan = offpageScanEffectiveStatus(facts, sections);
  const rows = [sections?.on_page_seo, sections?.technical_seo, sections?.open_page_score,
    sections?.backlink_evidence, sections?.broken_links];
  const active = (p.running && !p.queued) || scan === "running" || rows.some(r => r?.status === "running");
  if (active || facts?.authorityPending || p.running || scan === "queued" || rows.some(r => r?.status === "queued")) {
    const hint = active ? "تحلیل سئو در حال انجام است" : facts?.authorityPending ? "اعتبار دامنه در حال بررسی است"
      : facts?.scan?.retryAt ? "در صف تلاش مجدد" : "در صف تحلیل سئو";
    return { Icon: Loader2, tone: "text-sky-soft", hint };
  }
  if (scan === "partial" && limitedByMissingScores(facts) && !p.failed) {
    return { Icon: hasOffpageLinkEvidence(facts) ? CircleCheck : Link2Off, tone: "text-gold-deep", hint: "بررسی انجام شد · برخی امتیازهای دامنه موجود نیست" };
  }
  if (p.retry || needsOffpageRepair(facts)) {
    const error = p.connectionError || p.failed || scan === "failed";
    const hint = p.connectionError ? "خطای اتصال" : error ? "تحلیل ناموفق بود" : "گزارش ناقص است";
    return { Icon: RotateCw, tone: error ? "text-rose-deep" : "text-gold-deep", hint: hint + " · تلاش مجدد" };
  }
  if (hasOffpageLinkEvidence(facts)) return { Icon: CircleCheck, tone: "text-growth-deep", hint: "لینک خارجی تأیید شد" };
  if (hasOffpageReviewCompleted(facts, sections)) return { Icon: Link2Off, tone: "text-gold-deep", hint: "در این بررسی لینکی پیدا نشد" };
  if (p.hasReport || rows.some(r => r?.status === "done")) {
    return { Icon: CircleCheck, tone: "text-growth-deep", hint: "گزارش سئو آماده است" };
  }
  return { Icon: Gauge, tone: "text-sky-soft", hint: "شروع تحلیل سئو" };
}

export function SeoCardAction(props: Props) {
  const { Icon, tone, hint } = presentation(props);
  const busy = Icon === Loader2;
  return (
    <HoverTip text={hint} delay={180}>
      <button type="button" aria-haspopup="dialog" aria-expanded={props.open} aria-busy={busy}
        aria-label={`تحلیل سئو برای ${props.name}، ${hint}`} onClick={props.onClick}
        className={`inline-flex min-h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[11px] font-extrabold transition-colors hover:bg-current/8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current ${tone}`}>
        <Icon size={14} aria-hidden="true" className={busy ? "motion-safe:animate-spin" : undefined} />
        تحلیل سئو
      </button>
    </HoverTip>
  );
}
