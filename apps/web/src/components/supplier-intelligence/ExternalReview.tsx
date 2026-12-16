import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { faNum, offpageCoverageIsMateriallyIncomplete, offpageScanNeedsUserRetry, type SeoFacts } from "@triboon/shared";
import { ArrowUpLeft, RefreshCw, LoaderCircle } from "lucide-react";
import { useConfirm } from "../ConfirmDialog";
import { api } from "../../lib/api";
import { useApp } from "../../lib/store";
import type { WebCandidateView } from "./SupplierIntelligenceProfile";
import { OffpageProvidersPanel } from "../OffpageProvidersPanel";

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

export function SeoMetrics({ entries }: { entries: [string, string | number | undefined | null][] }) {
  return <dl className="mt-3 grid grid-cols-2 gap-2 sm:flex">
    {entries.map(([label, value]) => <div key={label} className="min-w-0 flex-1 rounded-xl bg-surface px-3 py-2.5">
      <dt className="text-[11px] font-bold text-mist">{label}</dt>
      <dd className="mt-1 text-sm font-black text-navy-deep">{typeof value === "number" ? faNum(value) : value ?? "—"}</dd>
    </div>)}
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
  const scan = f?.scan;
  const c = f?.coverage;
  const pending = scan?.status === "queued" || scan?.status === "running";
  const issue = offpageScanNeedsUserRetry(scan, c)
    || (c?.partial && offpageCoverageIsMateriallyIncomplete(c))
    || !!(web.seoNote && offpageCoverageIsMateriallyIncomplete(c));
  const samples = [...(f?.samples ?? [])].sort((a,b) => (b.publicationDate ?? "").localeCompare(a.publicationDate ?? ""));
  const ads = samples.filter(s => s.type === "reportage");
  const dates = ads.map(s => Date.parse(s.publicationDate ?? "")).filter(t => Number.isFinite(t) && t <= Date.now());
  const recent = dates.filter(t => Date.now()-t <= 90*86400000).length;
  const probable = samples.filter(s => s.advertorialKind === "probable").length;
  async function submit() {
    if (!requestId || pending || sending) return;
    const retryOnly = offpageScanNeedsUserRetry(scan, c);
    if (!await confirm.yes({
      title: issue ? "تلاش مجدد سئوی خارجی" : "به‌روزرسانی شواهد",
      message: <>برای <bdi>{web.domain}</bdi> جست‌وجوی کامل بک‌لینک و رپورتاژ انجام می‌شود (تا {faNum(10)} پرسش و خواندن بیشتر صفحات رسانه). شواهد قبلی حفظ می‌شوند.</>,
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
  return <div className="mt-3 space-y-3 text-xs font-medium leading-6">
    {pending ? <p role="status" className="flex items-center gap-2 text-gold-deep">
      {scan.status === "running" && <LoaderCircle className="animate-spin motion-reduce:animate-none" size={15}/>}
      {scan.status === "running" ? "در حال خواندن صفحات رسانه‌ها" : scan.retryAt ? "در انتظار تلاش مجدد خودکار" : "در انتظار بررسی رسانه‌ها"}
      {" · با بستن پنجره، بررسی ادامه دارد."}
      {c && " · نمایش گزارش قبلی"}
    </p> : issue && <p role="alert" className="rounded-xl bg-gold/10 px-3 py-2 font-bold text-gold-deep">
      {scan?.reason || web.seoNote || "پوشش بررسی ناقص است."} {scan?.status === "failed" && c && "اطلاعات زیر مربوط به بررسی قبلی است."}
    </p>}
    {f?.offpageProviders && <OffpageProvidersPanel facts={f} />}
    {f?.referringHosts != null && <>
      <SeoMetrics entries={[["رسانهٔ لینک‌دهنده", f.referringHosts], ["رسانهٔ رپورتاژ", f.reportageHosts],
        [c ? "صفحهٔ رپورتاژ" : "نمونهٔ رپورتاژ", ads.length], ["انتشار در ۹۰ روز", dates.length ? recent : null]]}/>
      <div className="space-y-1 text-mist">
        {dates.length > 0 && <p className="font-bold text-navy-deep">آخرین رپورتاژ تاریخ‌دار در {date(new Date(Math.max(...dates)).toISOString())}</p>}
        {probable > 0 && <p>{faNum(probable)} رپورتاژ احتمالی در شمارش قطعی لحاظ نشده است.</p>}
        {c && <p>{c.deep ? "بررسی عمیق" : "بررسی"} در {date(c.at)} · {faNum(c.successful)} از {faNum(c.queries)} جست‌وجو موفق · {faNum(c.pages)} صفحه خوانده شد
          {c.failed > 0 && <> · {faNum(c.failed)} صفحه ناموفق</>}{c.truncated && " · بخشی از صفحات نمونه‌برداری شد"}</p>}
        <p>{!samples.length && !issue && !pending ? "در منابع بررسی‌شده لینکی تأیید نشد." : "آمار محدود به شواهد بررسی‌شده است. تنها تاریخ‌های مشخص در بازهٔ ۹۰ روزه شمرده می‌شوند."}</p>
      </div>
    </>}
    {samples.length > 0 && <details className="group"><summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-[12px] font-extrabold text-vio [&::-webkit-details-marker]:hidden">مشاهدهٔ شواهد ({faNum(samples.length)})</summary>
      <ul className="divide-y divide-navy/10">{samples.map(item => <Publication key={item.url} item={item}/>)}</ul></details>}
    {!!f?.previousSamples?.length && <details><summary className="cursor-pointer font-bold text-mist">شواهد قبلی خارج از شمارش فعلی ({faNum(f.previousSamples.length)})</summary>
      <ul>{f.previousSamples.map(item => <Publication key={item.url} item={item}/>)}</ul></details>}
    {requestId && !pending && (
      <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-vio/10 px-3 font-bold text-vio hover:bg-vio/20 disabled:opacity-60"
        disabled={sending} onClick={() => void submit()}>
        <RefreshCw size={14} className={sending ? "animate-spin motion-reduce:animate-none" : ""} />
        {issue ? "تلاش مجدد" : "به‌روزرسانی شواهد"}
      </button>
    )}
  </div>;
}
