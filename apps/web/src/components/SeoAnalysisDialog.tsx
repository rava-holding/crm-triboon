import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import {
  ArrowUpLeft, Check, ChevronDown, CircleAlert, CircleCheck, FileSearch, Gauge,
  Link2, Loader2, ScanSearch, Settings2, Wallet, X,
} from "lucide-react";
import {
  ENRICHMENT_COMPLETENESS_LABEL, SEO_ANALYSIS_PARTS, TEHRAN_TZ, faNum, fmtUsdExact,
  type EnrichmentSectionAssessment, type EnrichmentSectionId, type EnrichmentSectionRunState, type SeoAnalysisPart,
} from "@triboon/shared";
import { ApiError } from "../lib/api";

export const PARTS = {
  on_page: { title: "سئوی داخلی", hint: "عنوان، توضیحات متا و تیترهای صفحه", icon: FileSearch },
  off_page: { title: "سئوی خارجی", hint: "بک‌لینک‌ها، رپورتاژ و اعتبار دامنه", icon: Link2 },
  technical: { title: "سئوی تکنیکال", hint: "نقشهٔ سایت، خزش و لینک‌های خراب", icon: Settings2 },
};

const LABELS: Record<EnrichmentSectionId, string> = {
  company_info: "اطلاعات شرکت", contact_info: "اطلاعات تماس", backlink_evidence: "بک‌لینک و رپورتاژ",
  on_page_seo: "سئوی داخلی", technical_seo: "سئوی تکنیکال", google_visibility: "دیده‌شدن در گوگل",
  open_page_score: "اعتبار صفحه", broken_links: "لینک‌های خراب",
};

const STATES = {
  idle: "در انتظار", queued: "در صف", running: "در حال اجرا", done: "انجام شد",
  failed: "ناموفق", skipped: "اجرا نشد", cancelled: "لغو شد",
};

export type PlanDto = {
  sections: EnrichmentSectionAssessment[];
  runSections: EnrichmentSectionId[];
  skippedPaid: EnrichmentSectionId[];
  preview: { canSubmit: boolean; blockReason: string | null; selectedTotals: { estimatedUsd: number | null } };
  activeRunId: number | null;
  analyzedAt: string | null;
  enabledTools: Partial<Record<SeoAnalysisPart, { id: string; label: string }[]>>;
};

export type RunDto = {
  status: string;
  checkpoint?: {
    sections?: EnrichmentSectionId[];
    sectionResults?: Partial<Record<EnrichmentSectionId, EnrichmentSectionRunState>>;
  };
};

type Action<T = unknown> = Pick<UseMutationResult<T, Error, void>, "isPending" | "isSuccess" | "error" | "mutate" | "data">;

type Props = {
  externalDone?: boolean;
  offpageScanBusy?: boolean;
  name: string;
  domain: string;
  lastAt?: string | null;
  picked: SeoAnalysisPart[];
  onPick: (parts: SeoAnalysisPart[]) => void;
  plan: UseQueryResult<PlanDto>;
  start: Action<{ skippedPaid: EnrichmentSectionId[]; reused?: boolean }>;
  run: UseQueryResult<RunDto> | null;
  finished: boolean;
  failed: boolean;
  cancel: Action;
  onClose: () => void;
  onConfigure: () => void;
  onViewStored?: () => void;
};

function Selection({ externalDone, offpageScanBusy, picked, onPick, plan, start, lastAt, onViewStored, onClose }: Props) {
  const available = SEO_ANALYSIS_PARTS.filter(part => !externalDone || part !== "off_page");
  const all = available.every(part => picked.includes(part));
  const data = plan.isSuccess && !plan.isFetching && picked.length ? plan.data : null;
  const todo = data?.sections.filter((s) => data.runSections.includes(s.id) && s.completeness !== "complete" && s.completeness !== "unavailable") ?? [];
  const canStart = !!data?.preview.canSubmit && !!todo.length && !data.activeRunId && !start.isPending;
  const skipped = data?.skippedPaid ?? [];
  // The server total includes credit-only sections that this action will skip.
  const usd = skipped.length
    ? todo.reduce<number | null>((sum, s) => sum == null || s.estimatedUsd == null ? null : sum + s.estimatedUsd, 0)
    : data?.preview.selectedTotals.estimatedUsd;
  const stored = !!data?.runSections.length && !skipped.length && data.sections.filter((s) => data.runSections.includes(s.id)).every((s) => s.completeness === "complete");
  return (
    <>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 max-[360px]:space-y-2 max-[360px]:p-3 sm:px-6 sm:py-5">
        {lastAt && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface/60 px-3 py-2 text-xs font-bold">
            <span>آخرین تحلیل در {new Date(lastAt).toLocaleDateString("fa-IR", { timeZone: TEHRAN_TZ })}</span>
            {onViewStored && <button type="button" className="inline-flex items-center gap-1 font-black text-vio hover:underline" onClick={onViewStored}>مشاهده در پروفایل <ArrowUpLeft size={15} /></button>}
          </div>
        )}
        <fieldset disabled={start.isPending}>
          <legend className="sr-only">بخش‌های تحلیل</legend>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-black text-navy-deep">بخش‌های تحلیل</h3>
            <button type="button" className="min-h-8 text-xs font-extrabold text-vio hover:underline"
              onClick={() => onPick(all ? [] : available)}>
              {all ? "لغو انتخاب همه" : "انتخاب همه"}
            </button>
          </div>
          <div className="space-y-2.5">
            {SEO_ANALYSIS_PARTS.map((part) => {
              const { title, hint, icon: Icon } = PARTS[part];
              if (externalDone && part === "off_page") return (
                <div key={part} className="flex items-center justify-between gap-2 rounded-2xl bg-growth/10 p-4 text-xs font-bold text-growth-deep">
                  <span>✓ سئوی خارجی · بررسی شده</span>
                  {onViewStored && <button type="button" className="min-h-9 underline" onClick={onViewStored}>مشاهدهٔ گزارش</button>}
                </div>
              );
              const checked = picked.includes(part);
              return (
                <label key={part} className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3 transition-colors max-[360px]:gap-2 max-[360px]:p-2 has-focus-visible:ring-2 has-focus-visible:ring-vio sm:p-3.5 ${checked ? "border-growth/50 bg-growth/[0.045]" : "border-navy/15 hover:bg-surface/40"}`}>
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${checked ? "bg-growth/10 text-growth-deep" : "bg-surface text-mist"}`}><Icon size={21} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-black text-navy-deep">{title}</span>
                    <span className="mt-0.5 block text-xs font-medium leading-5 text-mist">{hint}</span>
                  </span>
                  <span className="relative grid size-5 shrink-0 place-items-center">
                    <input type="checkbox" className="absolute size-5 cursor-pointer opacity-0" aria-label={title} checked={checked}
                      onChange={() => onPick(checked ? picked.filter((p) => p !== part) : [...picked, part])} />
                    <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-md border ${checked ? "border-growth bg-growth text-ink" : "border-mist/60"}`}>
                      {checked && <Check size={15} strokeWidth={3} />}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div aria-live="polite" className="space-y-2 text-xs font-bold leading-6">
          {offpageScanBusy && (
            <p className="rounded-xl border border-sky-soft/25 bg-sky-soft/10 px-3 py-2 text-sky-soft">
              بررسی بک‌لینک/رپورتاژ در کشف در حال انجام است. برای تحلیل دستی، on-page یا تکنیکال را انتخاب کنید یا پس از اتمام کشف دوباره خارجی را بزنید.
            </p>
          )}
          {!picked.length ? <p className="text-mist">حداقل یک بخش را انتخاب کنید.</p>
            : plan.isError ? <p role="alert" className="text-rose-deep">دریافت برنامهٔ تحلیل ناموفق بود. <button type="button" className="underline" onClick={() => void plan.refetch()}>تلاش مجدد</button></p>
            : !data ? <p className="inline-flex items-center gap-2 text-mist"><Loader2 size={16} className="animate-spin motion-reduce:animate-none" />در حال بررسی هزینه و ابزارها…</p>
            : <>
              <details className="group rounded-xl bg-ink-2 px-3">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2">
                  <Wallet size={17} /> هزینهٔ برآوردی
                  <b className="text-growth-deep">{!todo.length ? "—" : usd == null ? "نامشخص" : usd <= 0 ? "رایگان" : <bdi dir="ltr">{fmtUsdExact(usd)}</bdi>}</b>
                  <span className="ms-auto flex items-center gap-1 text-vio">جزئیات <ChevronDown size={16} className="transition-transform group-open:rotate-180" /></span>
                </summary>
                <div className="space-y-2 border-t border-navy/10 py-3">
                  {data.sections.map((s) => (
                    <div className="flex justify-between gap-3" key={s.id}>
                      <span>{LABELS[s.id] ?? s.label}</span>
                      <span className="text-mist">{skipped.includes(s.id) ? "نیازمند مجوز" : s.completeness === "complete" ? "ذخیره‌شده" : ENRICHMENT_COMPLETENESS_LABEL[s.completeness]?.label ?? "نیاز به اجرا"}</span>
                    </div>
                  ))}
                  <h4 className="border-t border-navy/10 pt-2 font-black">ابزارهای فعال</h4>
                  {picked.map((p) => <p key={p} className="text-mist"><b>{PARTS[p].title} · </b>{data.enabledTools[p]?.map((t) => t.label).join("، ") || "—"}</p>)}
                </div>
              </details>
              {!!skipped.length && <p className="text-gold-deep">بدون مجوز اعتباری اجرا نمی‌شود · {skipped.map((id) => LABELS[id]).join("، ")}</p>}
              {stored ? <p className="text-growth-deep">نتایج انتخاب‌شده از قبل ذخیره شده‌اند.</p>
                : (!data.preview.canSubmit || !todo.length) && (
                  <p className={data.preview.blockReason?.includes("کشف در حال") ? "text-sky-soft" : "text-gold-deep"}>
                    {data.preview.blockReason || "در این انتخاب مورد قابل اجرایی وجود ندارد."}
                  </p>
                )}
            </>}
          {start.error && <p className="text-rose-deep" role="alert">{start.error instanceof ApiError ? start.error.message : "شروع تحلیل ناموفق بود"}</p>}
        </div>
      </div>
      <footer className="flex shrink-0 items-center gap-3 border-t border-navy/10 px-4 py-3 max-[360px]:gap-2 sm:px-6 sm:py-4">
        <button type="button" disabled={!canStart} className="btn-triboon dark:enabled:hover:bg-rose-700! dark:disabled:bg-surface! dark:disabled:text-mist! dark:disabled:opacity-100! min-h-11 flex-1 whitespace-nowrap px-2 text-[13px] sm:px-4 sm:text-sm" onClick={() => start.mutate()}>
          {start.isPending ? <Loader2 className="animate-spin motion-reduce:animate-none" size={18} /> : <ScanSearch size={18} />}
          {start.error ? "تلاش مجدد" : "شروع تحلیل"} {picked.length > 0 && `(${faNum(picked.length)} بخش)`}
        </button>
        <button type="button" className="btn-ghost min-h-11 px-4 text-sm" onClick={onClose}>بستن</button>
      </footer>
    </>
  );
}

function Run({ run, start, cancel, onClose, onConfigure, onViewStored, failed, finished }: Props) {
  if (!run) return null;
  const status = run.data?.status;
  const results = run.data?.checkpoint?.sectionResults ?? {};
  const sections = run.data?.checkpoint?.sections ?? Object.keys(results) as EnrichmentSectionId[];
  const title = run.isError ? "دریافت وضعیت تحلیل ناموفق بود"
    : status === "cancelled" ? "تحلیل لغو شد"
    : status === "failed" ? "تحلیل ناموفق بود"
    : finished ? failed ? "بخشی از تحلیل ناموفق بود" : "تحلیل به پایان رسید"
    : cancel.isSuccess ? "در حال لغو تحلیل…" : status === "queued" ? "در صف تحلیل، منتظر پایان کار قبلی هستیم" : "در حال تحلیل سایت…";
  return (
    <div className="space-y-5 overflow-y-auto overscroll-contain p-5 text-center sm:p-6">
      <div role="status" className="space-y-2">
        {run.isError || failed || status === "cancelled" ? <CircleAlert className="mx-auto text-gold-deep" size={36} />
          : finished ? <CircleCheck className="mx-auto text-growth" size={36} />
          : <Loader2 className="mx-auto animate-spin text-growth motion-reduce:animate-none" size={36} />}
        <h3 className="font-black text-navy-deep">{title}</h3>
        {!finished && !run.isError && <p className="text-xs font-bold text-mist">با بستن این پنجره، تحلیل در پس‌زمینه ادامه پیدا می‌کند.</p>}
        {!!start.data?.skippedPaid.length && <p className="text-xs font-bold text-gold-deep">بخش‌های اعتباری بدون مجوز اجرا نمی‌شوند.</p>}
      </div>
      {!!sections.length && <ul className="divide-y divide-navy/10 rounded-2xl bg-ink-2 px-4 text-xs font-bold">
        {sections.map((id) => {
          const state = results[id]?.status;
          return <li key={id} className="flex justify-between gap-2 py-3">
            <span>{LABELS[id] ?? id}</span>
            <span className={state === "failed" ? "text-rose-deep" : state === "done" ? "text-growth-deep" : "text-mist"}>{state ? STATES[state] : finished ? "اجرا نشد" : "در انتظار"}</span>
          </li>;
        })}
      </ul>}
      {cancel.error && !finished && <p role="alert" className="text-sm text-rose-deep">لغو تحلیل ناموفق بود.</p>}
      <div className="flex flex-wrap justify-center gap-2 text-sm">
        {run.isError ? <button type="button" className="btn-triboon dark:hover:bg-rose-700! px-5 py-3" onClick={() => void run.refetch()}>دریافت دوبارهٔ وضعیت</button>
          : finished ? <>
            {onViewStored && status === "done" && <button type="button" className="btn-triboon dark:hover:bg-rose-700! px-5 py-3" onClick={onViewStored}>مشاهده در پروفایل <ArrowUpLeft size={16} /></button>}
            <button type="button" className="btn-ghost px-5 py-3" onClick={onConfigure}>{failed ? "تلاش مجدد" : "انتخاب بخش‌ها"}</button>
          </> : <>
            <button type="button" className="btn-ghost px-5 py-3" onClick={onClose}>بستن پنجره</button>
            <button type="button" className="px-4 font-bold text-rose-deep disabled:opacity-50" disabled={cancel.isPending || cancel.isSuccess} onClick={() => cancel.mutate()}>لغو تحلیل</button>
          </>}
      </div>
    </div>
  );
}

export function SeoAnalysisDialog(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);

  return createPortal(
    <dialog ref={ref} dir="rtl" aria-label={`تحلیل سئو برای ${props.name || props.domain}`}
      onCancel={props.onClose} onClick={(e) => { if (e.target === e.currentTarget) props.onClose(); }}
      className="m-auto w-[min(34rem,calc(100%-1.5rem))] max-h-none max-w-none overflow-hidden rounded-3xl bg-panel p-0 text-navy shadow-2xl dark:ring-1 dark:ring-navy/15 backdrop:bg-slate-950/50 backdrop:backdrop-blur-[4px]">
      <div className="flex max-h-[90dvh] max-[360px]:max-h-[95dvh] flex-col text-start [overflow-wrap:anywhere]">
        <header className="relative flex shrink-0 items-center gap-3 overflow-hidden bg-linear-to-l from-[#003544] to-[#006b70] p-4 text-white sm:px-6 sm:py-5">
          <svg aria-hidden viewBox="0 0 200 90" className="pointer-events-none absolute bottom-0 left-0 h-full opacity-25 [mask-image:linear-gradient(to_right,transparent_15%,black_42%,transparent)]" fill="none" stroke="#77ffe3" strokeWidth="2">
            <path d="M0 64 34 46 65 56 105 27 133 40 170 8 200 19V90H0Z" fill="#77ffe3" fillOpacity=".15" />
            <circle cx="105" cy="27" r="4" fill="#003544" />
            <circle cx="65" cy="56" r="4" fill="#003544" />
          </svg>
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/10"><Gauge size={26} /></span>
          <div className="relative min-w-0 flex-1">
            <h2 className="text-lg font-black">تحلیل سئو</h2>
            <div className="mt-1 flex items-center gap-2 text-xs font-medium text-white/90">
              {props.name && props.name !== props.domain && <span className="max-w-[48%] truncate">{props.name}</span>}
              <bdi dir="ltr" className="truncate">{props.domain}</bdi>
            </div>
          </div>
          <button type="button" aria-label="بستن پنجرهٔ تحلیل سئو" className="relative grid size-10 shrink-0 place-items-center rounded-full bg-white/10 transition hover:bg-white/20 focus-visible:outline-white!" onClick={props.onClose}><X size={20} /></button>
        </header>
        {props.run ? <Run {...props} /> : <Selection {...props} />}
      </div>
    </dialog>,
    document.body,
  );
}
