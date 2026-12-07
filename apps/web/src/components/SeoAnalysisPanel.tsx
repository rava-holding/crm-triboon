import type { ReactNode } from "react";
import type {
  BrokenLinkOutcome,
  SeoAnalysisReport,
  SeoBrokenLinkCheckField,
  SeoDataKind,
  SeoField,
  SeoOpenPageScoreField,
  SeoTechnicalEnhanceField,
} from "@triboon/shared";
import { OPS_SOURCE_LABEL, faNum } from "@triboon/shared";

const KIND_LABEL: Record<SeoDataKind, string> = {
  documented: "مستند",
  inferred: "تخمینی",
  unavailable: "ناموجود",
};

const KIND_CLASS: Record<SeoDataKind, string> = {
  documented: "text-navy/85",
  inferred: "text-vio/90",
  unavailable: "text-mist",
};

function Row({ label, field, children }: { label: string; field?: SeoField<unknown>; children?: ReactNode }) {
  const kind = field?.kind ?? "documented";
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-navy/5 py-1.5 text-[10.5px]">
      <span className="font-bold text-mist">{label}</span>
      <div className={`min-w-0 flex-1 text-left font-extrabold ${KIND_CLASS[kind]}`} dir="auto">
        {children ?? (field?.value != null && field.value !== "" ? String(field.value) : "—")}
        <span className="mr-1.5 text-[9.5px] font-bold text-mist">({KIND_LABEL[kind]})</span>
        {field?.note && <p className="mt-0.5 text-[9.5px] font-bold leading-4 text-mist">{field.note}</p>}
      </div>
    </div>
  );
}

const BROKEN_OUTCOME_LABEL: Record<BrokenLinkOutcome, string> = {
  healthy: "سالم",
  broken: "خراب (قطعی)",
  redirected: "ریدایرکت به مقصد معتبر",
  temporary_failure: "خطای موقت",
  restricted: "محدودیت دسترسی",
  unknown: "نامشخص",
};

function BrokenLinkCheckBlock({ check }: { check: SeoBrokenLinkCheckField }) {
  const v = check.value;
  if (!v) {
    return (
      <div className="rounded-xl border border-navy/8 bg-surface/40 px-3 py-2">
        <p className="text-[9.5px] font-bold text-mist">{check.note ?? "داده‌ای در دسترس نیست"}</p>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-navy/8 bg-surface/40 px-3 py-2">
      {check.note && <p className="text-[9.5px] font-bold text-mist">{check.note}</p>}
      <Row label="نوع داده" field={{ value: "مستند", kind: check.kind }} />
      <Row label="زمان نمونه‌گیری" field={{ value: v.sampledAt, kind: check.kind }}>
        {new Date(v.sampledAt).toLocaleString("fa-IR")}
      </Row>
      <Row label="لینک‌های بررسی‌شده" field={{ value: v.checkedCount, kind: check.kind }}>{faNum(v.checkedCount)}</Row>
      <Row label="خراب تأیید‌شده" field={{ value: v.confirmedBrokenCount, kind: check.kind }}>
        {faNum(v.confirmedBrokenCount)}
        {v.confirmedBrokenCount === 0 && (
          <span className="mr-1 text-[9px] font-bold text-mist"> (صفر به‌معنی سلامت کل سایت نیست)</span>
        )}
      </Row>
      <p className="text-[9.5px] font-bold leading-4 text-mist/90">{v.sampleNote}</p>
      {v.probes.length > 0 && (
        <ul className="space-y-1.5 text-[9.5px] font-bold text-navy/90" dir="ltr">
          {v.probes.map((p) => (
            <li key={`${p.url}-${p.observedAt}`} className="break-all">
              {p.url}
              <span className="mr-2 text-mist" dir="rtl">
                · {BROKEN_OUTCOME_LABEL[p.outcome]}
                {p.httpStatus != null ? ` · HTTP ${faNum(p.httpStatus)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TechnicalEnhanceBlock({ enhance }: { enhance: SeoTechnicalEnhanceField }) {
  const v = enhance.value;
  if (!v) return null;
  const redirectKind: SeoDataKind = v.redirectEvidence === "documented" ? "documented" : "unavailable";
  return (
    <div className="mt-3 space-y-2 border-t border-navy/10 pt-3">
      <p className="text-[10px] font-black text-mist">تحلیل تکمیلی سئوی تکنیکال</p>
      <Row label="اتصال امن (HTTPS)" field={{ value: v.finalHttps, kind: v.finalHttps == null ? "unavailable" : "documented" }}>
        {v.finalHttps === true ? "بله" : v.finalHttps === false ? "خیر" : "—"}
      </Row>
      <Row label="تغییر مسیر (ریدایرکت)" field={{ value: v.redirectCount, kind: redirectKind }}>
        {redirectKind === "unavailable"
          ? "دادهٔ زنجیره در دسترس نیست (مثلاً از HTML کش‌شده)"
          : `${faNum(v.redirectCount)} پرش${v.redirectLoop ? " · حلقه" : ""}${v.redirectChainLong ? " · زنجیرهٔ طولانی" : ""}`}
      </Row>
      {redirectKind === "documented" && v.redirectHops.length > 1 && (
        <ul className="text-[9.5px] font-bold leading-4 text-mist" dir="ltr">
          {v.redirectHops.map((h, i) => (
            <li key={`${h.url}-${i}`}>{faNum(h.status)} → {h.url}</li>
          ))}
        </ul>
      )}
      {v.canonicalDetail.value && (
        <Row label="آدرس کانونیکال" field={v.canonicalDetail}>
          {v.canonicalDetail.value.hrefs.join(" · ") || "—"}
          {v.canonicalDetail.value.crossDomain ? " · بین‌دامنه‌ای" : ""}
          {v.canonicalDetail.value.multiple ? " · چندگانه" : ""}
        </Row>
      )}
      <Row label="دستور robots برای خزندهٔ تریبون" field={v.robotsDetail}>
        {v.robotsDetail.value
          ? (v.robotsDetail.value.homePathAllowed ? "صفحهٔ اصلی مجاز" : "صفحهٔ اصلی در robots مسدود است")
          : (v.robotsDetail.note ?? "—")}
      </Row>
      {v.sitemapDetail && (
        <Row label="نقشهٔ سایت (جزئیات)" field={v.sitemapDetail}>
          {v.sitemapDetail.value
            ? `درخواست HTTP ${v.sitemapDetail.value.httpSuccess ? "موفق" : "ناموفق"} · ساختار ${v.sitemapDetail.value.xmlLooksValid ? "قابل تشخیص" : "تأیید نشد"}${v.sitemapDetail.value.hasUrlset ? " · urlset" : ""}${v.sitemapDetail.value.hasSitemapIndex ? " · sitemapindex" : ""}`
            : (v.sitemapDetail.note ?? "—")}
        </Row>
      )}
      {v.jsonLdDetail.value && v.jsonLdDetail.value.blockCount > 0 && (
        <Row label="دادهٔ ساختاریافته (JSON-LD)" field={v.jsonLdDetail}>
          {faNum(v.jsonLdDetail.value.validCount)} سالم، {faNum(v.jsonLdDetail.value.invalidCount)} خراب
          {v.jsonLdDetail.value.types.length ? ` · ${v.jsonLdDetail.value.types.slice(0, 4).join("، ")}` : ""}
        </Row>
      )}
      {v.issues.length > 0 && (
        <ul className="space-y-1 text-[9.5px] font-bold text-gold-deep">
          {v.issues.map((x) => (
            <li key={x.id}>• {x.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h5 className="mb-1.5 text-[10.5px] font-black text-navy-deep">{title}</h5>
      <div className="rounded-xl border border-navy/8 bg-surface/40 px-3 py-1">{children}</div>
    </div>
  );
}

export function BrokenLinkCheckPanel({
  field,
  onRefresh,
  refreshing,
  disabled,
}: {
  field?: SeoBrokenLinkCheckField | null;
  onRefresh?: () => void;
  refreshing?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[10.5px] font-black tracking-wide text-mist">بررسی لینک‌های داخلی خراب (نمونه‌ای)</h4>
        {onRefresh && (
          <button
            type="button"
            disabled={disabled || refreshing}
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded-lg border border-navy/12 bg-surface px-2.5 py-1.5 text-[10px] font-extrabold text-navy hover:border-vio/30 disabled:opacity-50"
          >
            {refreshing ? "…" : field?.value ? "به‌روزرسانی" : "اجرای بررسی"}
          </button>
        )}
      </div>
      <p className="text-[9.5px] font-bold leading-5 text-gold-deep">
        حداکثر ۵ لینک داخلی از صفحهٔ اصلی (اولویت محصول/خدمت/تماس) — صفر مورد خراب به‌معنی سلامت کل سایت نیست.
      </p>
      {!field && <p className="text-[10.5px] font-bold text-mist">هنوز اجرا نشده — دکمهٔ بالا را بزنید.</p>}
      {field && <BrokenLinkCheckBlock check={field} />}
    </div>
  );
}

export function OpenPageScorePanel({
  field,
  onRefresh,
  refreshing,
  disabled,
}: {
  field?: SeoOpenPageScoreField | null;
  onRefresh?: () => void;
  refreshing?: boolean;
  disabled?: boolean;
}) {
  const v = field?.value;
  const showScore = v?.status === "ok";
  const irDomains = v?.referringDomains.samples.filter((s) => s.domain.endsWith(".ir")) ?? [];
  const otherSamples = v?.referringDomains.samples.filter((s) => !s.domain.endsWith(".ir")) ?? [];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[10.5px] font-black tracking-wide text-mist">اعتبار دامنه و دامنه‌های لینک‌دهنده</h4>
        {onRefresh && (
          <button
            type="button"
            disabled={disabled || refreshing}
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded-lg border border-navy/12 bg-surface px-2.5 py-1.5 text-[10px] font-extrabold text-navy hover:border-vio/30 disabled:opacity-50"
          >
            {refreshing ? "…" : "تحلیل تکمیلی"}
          </button>
        )}
      </div>
      <p className="text-[9.5px] font-bold leading-5 text-gold-deep">
        این داده‌ها براساس گراف عمومی وب هستند و لزوماً نشان‌دهنده بک‌لینک فعال یا رپورتاژ تأییدشده نیستند.
      </p>
      <div className="rounded-xl border border-navy/8 bg-surface/40 px-3 py-1">
        {!field && <p className="py-2 text-[10.5px] font-bold text-mist">هنوز دریافت نشده — دکمهٔ تحلیل تکمیلی را بزنید.</p>}
        {field && !v && <p className="py-2 text-[10.5px] font-bold text-mist">{field.note ?? "—"}</p>}
        {v && (
          <>
            <Row label="منبع" field={{ value: OPS_SOURCE_LABEL, kind: "inferred" }} />
            <Row label="وضعیت داده" field={field}>{v.status === "not_found" ? "در گراف اخیر یافت نشد" : showScore ? "موجود (تخمینی)" : "—"}</Row>
            {showScore && (
              <>
                <Row label="OpenPageScore" field={{ value: v.aggregated.openpageScore, kind: "inferred" }}>
                  {v.aggregated.openpageScore != null ? `${faNum(v.aggregated.openpageScore)} / ۱۰۰` : "—"}
                  <span className="mr-1 block text-[9px] font-bold text-mist">میانگین ۴ انتشار اخیر</span>
                </Row>
                <Row label="آخرین انتشار (OPS)" field={{ value: v.latest.openpageScore, kind: "inferred" }}>
                  {v.latest.openpageScore != null ? `${faNum(v.latest.openpageScore)} / ۱۰۰` : "—"}
                </Row>
                <Row label="دامنه‌های لینک‌دهنده (آخرین انتشار)" field={{ value: v.latest.domainsIn, kind: "inferred" }}>
                  {v.latest.domainsIn != null ? faNum(v.latest.domainsIn) : "—"}
                </Row>
                <Row label="نسخه دیتاست" field={{ value: v.datasetVersion, kind: "inferred" }}>{v.datasetVersion ?? "—"}</Row>
                <Row label="آخرین دریافت" field={{ value: v.fetchedAt, kind: "inferred" }}>
                  {v.fetchedAt ? new Date(v.fetchedAt).toLocaleString("fa-IR") : "—"}
                </Row>
                {v.referringDomains.samples.length > 0 && (
                  <div className="border-t border-navy/8 py-2">
                    <p className="text-[10px] font-black text-mist">نمونه دامنه‌های لینک‌دهنده (قدرت‌مند در گراف)</p>
                    <ul className="mt-1 space-y-1 text-[9.5px] font-bold text-navy/90" dir="ltr">
                      {[...irDomains, ...otherSamples].slice(0, 12).map((s) => (
                        <li key={s.domain} className="break-all">
                          {s.domain}
                          {s.openpageScore != null && <span className="mr-2 text-mist" dir="rtl"> · OPS {faNum(s.openpageScore)}</span>}
                          {s.lastSeen && <span className="text-mist" dir="rtl"> · {s.lastSeen}</span>}
                        </li>
                      ))}
                    </ul>
                    {irDomains.length > 0 && (
                      <p className="mt-1.5 text-[9px] font-bold leading-4 text-mist">
                        در این نمونه {faNum(irDomains.length)} دامنهٔ `.ir` دیده شد — پوشش کامل رسانه‌های ایرانی نیست.
                      </p>
                    )}
                  </div>
                )}
                {v.history.length > 0 && (
                  <div className="border-t border-navy/8 py-2">
                    <p className="text-[10px] font-black text-mist">تاریخچه تعداد لینک‌دهنده</p>
                    <p className="mt-1 text-[9.5px] font-bold text-navy/85">
                      {v.history.slice(-4).map((h) => `${h.period}: ${h.domainsIn != null ? faNum(h.domainsIn) : "—"}`).join(" · ")}
                    </p>
                  </div>
                )}
              </>
            )}
            {field.note && <p className="pb-2 text-[9.5px] font-bold text-mist">{field.note}</p>}
          </>
        )}
      </div>
    </div>
  );
}

export function SeoAnalysisPanel({ report, note }: { report: SeoAnalysisReport | null | undefined; note?: string | null }) {
  if (!report && !note) return null;
  if (!report) {
    return (
      <div>
        <h4 className="mb-2 text-[10.5px] font-black tracking-wide text-mist">تحلیل سئو</h4>
        <p className="text-[11px] font-bold text-gold-deep">{note}</p>
      </div>
    );
  }
  const h = report.internal.headings.value;
  return (
    <div className="space-y-4">
      <h4 className="text-[10.5px] font-black tracking-wide text-mist">تحلیل سئو</h4>
      <p className="text-[9.5px] font-bold leading-5 text-mist">
        برچسب «مستند» یعنی از HTML یا جست‌وجوی ثبت‌شده؛ «تخمینی» استنباط سیستم است؛ «ناموجود» یعنی هنوز داده‌ای جمع نشده.
      </p>
      {report.reason && <p className="text-[10.5px] font-bold text-gold-deep">{report.reason}</p>}
      <Section title="سئوی داخلی">
        <Row label="عنوان (Title)" field={report.internal.title} />
        <Row label="Meta Description" field={report.internal.metaDescription} />
        <Row label="تیترها" field={report.internal.headings}>
          {h ? (
            <span>
              H1: {h.h1.length ? h.h1.join(" · ") : "ندارد"}
              {h.multipleH1 ? " (چند H1)" : ""}
              {h.h2.length ? ` · H2: ${h.h2.slice(0, 3).join("، ")}` : ""}
              {h.h3Count ? ` · H3: ${faNum(h.h3Count)}` : ""}
            </span>
          ) : "—"}
        </Row>
        <Row label="حجم متن (کلمه)" field={report.internal.wordCount}>{report.internal.wordCount.value != null ? faNum(report.internal.wordCount.value) : "—"}</Row>
        <Row label="لینک داخلی" field={report.internal.internalLinks}>{report.internal.internalLinks.value != null ? faNum(report.internal.internalLinks.value) : "—"}</Row>
        <Row label="لینک خارجی" field={report.internal.externalLinks}>{report.internal.externalLinks.value != null ? faNum(report.internal.externalLinks.value) : "—"}</Row>
        {(report.internal.commercialPaths.value?.length ?? 0) > 0 && <Row label="صفحات تجاری" field={report.internal.commercialPaths}>{report.internal.commercialPaths.value!.join("، ")}</Row>}
        {(report.internal.productPaths.value?.length ?? 0) > 0 && <Row label="محصولات" field={report.internal.productPaths}>{report.internal.productPaths.value!.join("، ")}</Row>}
        {(report.internal.servicePaths.value?.length ?? 0) > 0 && <Row label="خدمات" field={report.internal.servicePaths}>{report.internal.servicePaths.value!.join("، ")}</Row>}
      </Section>
      <Section title="سئوی تکنیکال">
        <Row label="HTTP" field={report.technical.httpStatus}>{report.technical.httpStatus.value != null ? faNum(report.technical.httpStatus.value) : "—"}</Row>
        <Row label="زمان دریافت HTML" field={report.technical.htmlFetchMs}>{report.technical.htmlFetchMs.value != null ? `${faNum(report.technical.htmlFetchMs.value)} ms` : "—"}</Row>
        <Row label="robots.txt" field={report.technical.robotsTxt}>
          {report.technical.robotsTxt.value
            ? (report.technical.robotsTxt.value.disallowRoot ? "Disallow: / (کل سایت)" : "بدون مسدودیت کل")
            : "—"}
        </Row>
        <Row label="Sitemap" field={report.technical.sitemap}>
          {report.technical.sitemap.value?.url
            ? `${report.technical.sitemap.value.reachable ? "در دسترس" : "ناموفق"} — ${report.technical.sitemap.value.url}`
            : "—"}
        </Row>
        <Row label="Canonical" field={report.technical.canonical} />
        <Row label="Schema" field={report.technical.schemaTypes}>{report.technical.schemaTypes.value?.length ? report.technical.schemaTypes.value.join("، ") : "—"}</Row>
        <Row label="Viewport موبایل" field={report.technical.mobileViewport}>{report.technical.mobileViewport.value === true ? "بله" : report.technical.mobileViewport.value === false ? "خیر" : "—"}</Row>
        <Row label="PageSpeed (آینده)" field={report.technical.pageSpeedReady}>{report.technical.pageSpeedReady.value ? "آمادهٔ اتصال" : "غیرفعال"}</Row>
        {report.technical.technicalEnhance && <TechnicalEnhanceBlock enhance={report.technical.technicalEnhance} />}
      </Section>
      <Section title="عملکرد در گوگل">
        {report.google.keywords.length === 0 ? (
          <p className="py-2 text-[10.5px] font-bold text-mist">کلمهٔ تجاری استخراج نشد یا جست‌وجو انجام نشد.</p>
        ) : (
          <ul className="space-y-2 py-1">
            {report.google.keywords.map((k) => (
              <li key={k.keyword} className="text-[10.5px] font-bold leading-5">
                <span className="text-navy-deep">{k.keyword}</span>
                {" · "}
                <span className={KIND_CLASS[k.kind]}>
                  {k.outcome === "ranked" ? `موقعیت ${faNum(k.observedPosition!)}` : k.outcome === "not_in_serp" ? "در ۱۰ نتیجهٔ اول نبود" : "بررسی نشد"}
                  ({KIND_LABEL[k.kind]}{k.outcome === "not_in_serp" ? " · منفی" : ""})
                </span>
                <p className="text-[9.5px] font-bold text-mist">{k.note}</p>
              </li>
            ))}
          </ul>
        )}
        <Row label="ترافیک ارگانیک" field={report.google.organicTraffic} />
      </Section>
      <Section title="سئوی خارجی">
        <Row label="لینک‌دهنده" field={report.external.referringHosts}>{report.external.referringHosts.value != null ? faNum(report.external.referringHosts.value) : "—"}</Row>
        <Row label="رپورتاژ" field={report.external.reportageHosts}>{report.external.reportageHosts.value != null ? faNum(report.external.reportageHosts.value) : "—"}</Row>
        <Row label="دنبال‌شونده" field={report.external.followedHosts}>{report.external.followedHosts.value != null ? faNum(report.external.followedHosts.value) : "—"}</Row>
        {report.external.documented.length > 0 && (
          <ul className="mt-2 space-y-1 text-[10px] font-bold text-navy/85">
            {report.external.documented.map((x) => (
              <li key={x.label}>• {x.label}{x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer" className="mr-1 text-vio hover:underline" dir="ltr"> لینک</a> : null}</li>
            ))}
          </ul>
        )}
        {report.external.inferred.length > 0 && (
          <ul className="mt-2 space-y-1 text-[10px] font-bold text-vio/90">
            {report.external.inferred.map((x) => (
              <li key={x.label}>↪ {x.label} <span className="text-mist">(تخمینی)</span></li>
            ))}
          </ul>
        )}
        {report.external.brandMention.value && <Row label="نام برند + دامنه" field={report.external.brandMention}>{report.external.brandMention.value.note}</Row>}
      </Section>
      <Section title="ابزارهای شناسایی‌شده">
        {(report.technologies.value?.length ?? 0) === 0 ? (
          <p className="py-2 text-[10.5px] font-bold text-mist">ابزار شناخته‌شده‌ای در HTML دیده نشد.</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5 py-2">
            {report.technologies.value!.map((t) => (
              <li key={t.name} className="rounded-md bg-white px-2 py-0.5 text-[10px] font-extrabold text-navy">
                {t.name} <span className="text-mist">({t.category})</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}