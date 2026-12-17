import { faNum, OFFPAGE_PROVIDER_IDS, offpageScanEffectiveStatus } from "@triboon/shared";
import type { WebCandidateView } from "./SupplierIntelligenceProfile";

export function SalesSeoSummary({ web }: { web: WebCandidateView }) {
  const title = web.foundBy?.[0]?.title || web.evidence || web.name;
  const intermediary = /مقایسه قیمت|مقایسه و انتخاب|لیست فروشندگان|دایرکتوری|آگهی‌های/.test(title);
  const direct = !intermediary && /تولید[ ‌]?کننده|کارخانه|فروشگاه اینترنتی|فروش مستقیم/.test(title);
  const f = web.seoFacts;
  const status = offpageScanEffectiveStatus(f, web.seoSections);
  const states = OFFPAGE_PROVIDER_IDS.map(id => f?.offpageProviders?.[id]?.state).filter(s => s && s !== "skipped");
  const names = { serper_search: "Serper", open_pagerank: "Open PageRank", ahrefs_dr: "Ahrefs", openpagescore: "OpenPageScore" };
  const missing = OFFPAGE_PROVIDER_IDS.filter(id => ["failed", "partial", "retry_pending"].includes(f?.offpageProviders?.[id]?.state ?? ""));
  const completed = states.filter(s => s === "completed").length;
  const coverage = status === "running" || status === "queued" ? "در حال بررسی"
    : status === "failed" ? "بررسی ناموفق" : status === "partial" ? "پوشش ناقص"
    : status === "done" && completed === OFFPAGE_PROVIDER_IDS.length ? "پوشش کامل ابزارها"
    : completed ? "پوشش محدود" : "پوشش نامشخص";
  const samples = f?.samples ?? [];
  const article = samples.find(s => s.type === "reportage" && s.mediaType !== "directory");
  const directory = samples.find(s => s.mediaType === "directory");
  const lead = article ?? samples.find(s => s.mediaType !== "directory") ?? directory;
  const question = intermediary || !direct ? "فروش و تأمین کالا را خودتان انجام می‌دهید یا فروشندگان را معرفی می‌کنید؟"
    : article ? "برای انتشار محتوای بعدی، جذب مشتری از کدام گروه محصول برایتان مهم‌تر است؟"
    : "دوست دارید کدام محصولتان بیشتر در نتایج جست‌وجو دیده شود؟";
  return <section className="space-y-2 rounded-xl border border-sky/20 bg-sky/5 p-3 text-xs leading-6 text-navy">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>راهنمای تماس فروش</strong>
      <span className="text-mist">{coverage}{states.length > 0 && ` · ${faNum(completed)} از ${faNum(states.length)} ابزار فعال`}</span>
    </div>
    {missing.length > 0 && (status === "partial" || status === "failed") &&
      <p className="text-gold-deep">پاسخ کامل دریافت نشد · <bdi>{missing.map(id => names[id]).join("، ")}</bdi></p>}
    <p>{intermediary ? "احتمالاً واسطه یا فهرست فروشندگان" : direct ? "احتمال فروش یا تأمین مستقیم" : "نقش فروشنده مشخص نیست"}
      {(intermediary || direct) && <span className="text-mist"> · بر اساس «{title.slice(0, 90)}»</span>}</p>
    <p>{lead ? <>{article ? "نشانهٔ انتشار رپورتاژ" : lead.mediaType === "directory" ? "لینک در فهرست کسب‌وکارها" : "لینک خارجی"} در <bdi>{lead.host}</bdi>
      {!article && " · این لینک خرید تبلیغات را ثابت نمی‌کند."}</> : f?.referringHosts ? "دامنهٔ ارجاع‌دهنده ثبت شده اما نمونهٔ قابل نمایش نداریم." : status === "done" ? "در این بررسی لینک تأییدشده‌ای پیدا نشد." : "برای نتیجه‌گیری دربارهٔ لینک‌ها شواهد کافی نداریم."}</p>
    <p className="font-bold">پیشنهاد شروع تماس · «{question}»</p>
  </section>;
}
