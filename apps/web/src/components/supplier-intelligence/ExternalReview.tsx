import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { faNum, offpageCoverageIsMateriallyIncomplete, needsOffpageRepair, offpageScanEffectiveStatus, offpageAuthorityProvidersNeedingRetry, type SeoFacts } from "@triboon/shared";
import { ArrowUpLeft, RefreshCw, LoaderCircle } from "lucide-react";
import { useConfirm } from "../ConfirmDialog";
import { api } from "../../lib/api";
import { useApp } from "../../lib/store";
import type { WebCandidateView } from "./SupplierIntelligenceProfile";
type Sample = NonNullable<SeoFacts["samples"]>[number];
const date = (value?: string | null) => value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleDateString("fa-IR") : "تاریخ نامشخص";

function linkLabel(url: string, title?: string | null) {
  if (title?.trim()) return title.trim();
  try {
    const u = new URL(url);
    const tail = decodeURIComponent(`${u.pathname}${u.search}`).replace(/\s+/g, " ");
    const clip = tail.length > 72 ? `${tail.slice(0, 70)}…` : tail;
    return clip.length > 1 ? `${u.host}${clip}` : u.host;
  } catch {
    try { return decodeURIComponent(url).slice(0, 96); } catch { return url; }
  }
}

export function SeoMetrics({ entries, className = "" }: { entries: [string, string | number | undefined | null][]; className?: string }) {
  return <dl className={`flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] font-semibold leading-tight ${className}`}>
    {entries.map(([label, value]) => (
      <div key={label} className="flex min-w-0 items-baseline gap-1">
        <dt className="shrink-0 font-semibold text-mist">{label}</dt>
        <dd className="font-semibold text-navy-deep">{typeof value === "number" ? faNum(value) : value ?? "—"}</dd>
      </div>
    ))}
  </dl>;
}

function Publication({ item }: {item: Sample}) {
  const ad = item.type === "reportage";
  const probable = item.advertorialKind === "probable";
  return <li className="space-y-1 px-3 py-3 text-xs">
    <div className="flex flex-wrap items-center gap-2">
      <bdi className="font-black text-navy-deep">{item.host}</bdi>
      <span className={ad ? "text-growth-deep" : probable ? "text-gold-deep" : "text-mist"}>
        {ad ? "رپورتاژ تأییدشده" : probable ? "رپورتاژ احتمالی" : "بک‌لینک"}
      </span>
      <span className="ms-auto text-mist">{date(item.publicationDate)}</span>
    </div>
    {/^https?:\/\//i.test(item.url) && <a className="flex min-w-0 items-center gap-1 font-bold leading-6 text-vio hover:underline"
      href={item.url} target="_blank" rel="noopener noreferrer">
      <span dir="auto" className="truncate">{linkLabel(item.url, item.articleTitle)}</span><ArrowUpLeft className="shrink-0" size={14} />
    </a>}
    <div className="flex flex-wrap gap-2 text-[11px] text-mist">
      {item.anchorText && <span className="break-all">متن لینک «{item.anchorText}»</span>}
      {item.rel && <bdi>{item.rel}</bdi>}
      {item.verifiedAt && <span>بررسی در {date(item.verifiedAt)}</span>}
    </div>
  </li>;
}

export function ExternalReview({ web, requestId }: {web: WebCandidateView; requestId?: number}) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { toast } = useApp();
  const [sending, setSending] = useState(false);
  const f = web.seoFacts;
  const scan = f?.scan && { ...f.scan, status: offpageScanEffectiveStatus(f) };
  const c = f?.coverage;
  const pending = scan?.status === "queued" || scan?.status === "running";
  const issue = needsOffpageRepair(f)
    || (c?.partial && offpageCoverageIsMateriallyIncomplete(c))
    || !!(web.seoNote && offpageCoverageIsMateriallyIncomplete(c));
  const samples = [...(f?.samples ?? [])].sort((a,b) => (b.publicationDate ?? "").localeCompare(a.publicationDate ?? ""));
  const ads = samples.filter(s => s.type === "reportage");
  const dates = ads.map(s => Date.parse(s.publicationDate ?? "")).filter(t => Number.isFinite(t) && t <= Date.now());
  const recent = dates.filter(t => Date.now()-t <= 90*86400000).length;
  const probable = samples.filter(s => s.advertorialKind === "probable").length;
  async function submit() {
    if (!requestId || pending || sending) return;
    const retryOnly = needsOffpageRepair(f);
    if (!await confirm.yes({
      title: issue ? "تلاش مجدد سئوی خارجی" : "به‌روزرسانی شواهد",
      message: retryOnly && f?.offpageProviders?.serper_search?.state === "completed" &&
        offpageAuthorityProvidersNeedingRetry(f.offpageProviders).length
        ? <>فقط ابزارهای ناقص اعتبار دامنه بررسی می‌شوند. جست‌وجوی لینک تکرار نمی‌شود.</>
        : <>برای <bdi>{web.domain}</bdi> جست‌وجوی کامل بک‌لینک و رپورتاژ انجام می‌شود (تا {faNum(10)} پرسش و خواندن بیشتر صفحات رسانه). شواهد قبلی حفظ می‌شوند.</>,
      confirmLabel: "تأیید و شروع",
    })) return;
    setSending(true);
    try {
      const result = await api<{reused:boolean}>(`/discovery/${requestId}/candidates/${web.id}/offpage-review`,
        { method:"POST", body:{ deep: true, confirmed: true, retryOnly } });
      toast(result.reused ? "بررسی این سایت از قبل در صف است." : "بررسی سئوی خارجی به صف اضافه شد.", "info");
      await qc.invalidateQueries({queryKey:["discovery",requestId]});
    } catch (e) { toast(e instanceof Error ? e.message : "ثبت بررسی ناموفق بود.", "danger"); }
    finally { setSending(false); }
  }
  const refreshBtn = requestId && !pending ? (
    <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-navy/10 px-2 py-1 text-[11px] font-semibold text-mist transition hover:border-navy/20 hover:text-vio disabled:opacity-60"
      disabled={sending} onClick={() => void submit()}>
      <RefreshCw size={12} className={sending ? "animate-spin motion-reduce:animate-none" : ""} />
      {issue ? "تلاش مجدد" : "به‌روزرسانی شواهد"}
    </button>
  ) : null;
  return <div className="mt-3 space-y-3 text-xs font-medium leading-6">
    {pending ? <p role="status" className="flex items-center gap-2 text-gold-deep">
      {scan.status === "running" && <LoaderCircle className="animate-spin motion-reduce:animate-none" size={15}/>}
      {f?.authorityPending ? "در حال بررسی اعتبار دامنه" : scan.status === "running" ? "در حال خواندن صفحات رسانه‌ها" : scan.retryAt ? "در انتظار تلاش مجدد خودکار" : "در انتظار بررسی رسانه‌ها"}
      {" · با بستن پنجره، بررسی ادامه دارد."}
      {c && " · نمایش گزارش قبلی"}
    </p> : issue && <p role="alert" className="rounded-xl bg-gold/10 px-3 py-2 font-bold text-gold-deep">
      {scan?.reason || web.seoNote || "پوشش بررسی ناقص است."} {scan?.status === "failed" && c && "اطلاعات زیر مربوط به بررسی قبلی است."}
    </p>}
    {f?.referringHosts != null && <>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <SeoMetrics className="min-w-0 flex-1" entries={[["رسانهٔ لینک‌دهنده", f.referringHosts], ["رسانهٔ رپورتاژ", f.reportageHosts],
          [c ? "صفحهٔ رپورتاژ" : "نمونهٔ رپورتاژ", ads.length], ["انتشار در ۹۰ روز", dates.length ? recent : null]]} />
        {refreshBtn}
      </div>
      {(dates.length > 0 || probable > 0) && (
        <div className="space-y-0.5 text-[10px] leading-tight text-mist">
          {dates.length > 0 && <p className="font-semibold text-navy-deep">آخرین رپورتاژ تاریخ‌دار در {date(new Date(Math.max(...dates)).toISOString())}</p>}
          {probable > 0 && <p>{faNum(probable)} رپورتاژ احتمالی در شمارش قطعی لحاظ نشده است.</p>}
        </div>
      )}
    </>}
    {samples.length > 0 && <details className="group"><summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-[12px] font-extrabold text-vio [&::-webkit-details-marker]:hidden">مشاهدهٔ شواهد ({faNum(samples.length)})</summary>
      <ul className="divide-y divide-navy/10">{samples.map(item => <Publication key={item.url} item={item}/>)}</ul></details>}
    {!!f?.previousSamples?.length && <details><summary className="cursor-pointer font-bold text-mist">شواهد قبلی خارج از شمارش فعلی ({faNum(f.previousSamples.length)})</summary>
      <ul>{f.previousSamples.map(item => <Publication key={item.url} item={item}/>)}</ul></details>}
    {f?.referringHosts == null && refreshBtn}
  </div>;
}
