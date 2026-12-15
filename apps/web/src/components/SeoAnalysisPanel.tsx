import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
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

function siteOrigin(domain: string | null | undefined): string | null {
  if (!domain?.trim()) return null;
  const host = domain.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  return host ? `https://${host}` : null;
}

function prettyPath(path: string): string {
  let p = path;
  try { p = decodeURIComponent(path); } catch { /* خام */ }
  const oneLine = p.replace(/\s+/g, " ");
  if (oneLine.length <= 80) return oneLine;
  return `${oneLine.slice(0, 42)}…${oneLine.slice(-28)}`;
}

function absoluteUrl(origin: string | null, pathOrUrl: string): string | null {
  if (!pathOrUrl.trim()) return null;
  if (/^https?:\/\//i.test(pathOrUrl.trim())) return pathOrUrl.trim();
  if (!origin) return null;
  try {
    return new URL(pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`, origin).href;
  } catch {
    return null;
  }
}

function ExternalHref({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`inline-flex max-w-full items-center gap-1.5 text-[12.5px] font-bold text-vio hover:underline ${className ?? ""}`}>
      <ExternalLink size={13} className="shrink-0 opacity-80" aria-hidden />
      <span dir="ltr" className="min-w-0 break-all text-start">{children}</span>
    </a>
  );
}

function PathLinkList({ origin, paths, emptyLabel }: { origin: string | null; paths: string[]; emptyLabel?: string }) {
  if (!paths.length) return emptyLabel ? <p className="text-[10px] font-bold text-mist">{emptyLabel}</p> : null;
  return (
    <ul className="mt-1 space-y-1.5">
      {paths.map((path) => {
        const href = absoluteUrl(origin, path);
        const label = prettyPath(path);
        return (
          <li key={path} className="text-[12px] font-bold leading-6">
            {href ? <ExternalHref href={href}>{label}</ExternalHref> : <span dir="ltr" className="break-all text-navy/85">{label}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function Row({ label, field, children, hint, compact }: { label: string; field?: SeoField<unknown>; children?: ReactNode; hint?: string; compact?: boolean }) {
  const kind = field?.kind ?? "documented";
  const note = field?.note?.trim() || hint;
  const value = children ?? (field?.value != null && field.value !== "" ? String(field.value) : "—");
  const repeated = typeof value === "string" && note === value;
  return (
    <div dir="rtl" className={compact ? "py-1.5 text-start" : "rounded-xl bg-surface/70 px-3.5 py-2.5 text-start"}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-bold text-mist">{label}</span>
        {!compact && kind !== "documented" && (
          <span className={`rounded-full px-1.5 py-px text-[9px] font-extrabold ${kind === "inferred" ? "bg-vio/12 text-vio" : "bg-navy/8 text-mist"}`}>{KIND_LABEL[kind]}</span>
        )}
      </div>
      <div className={`mt-0.5 text-[13px] font-extrabold leading-7 ${KIND_CLASS[kind]}`}>{value}</div>
      {!compact && note && !repeated ? <p className="mt-1 text-[11.5px] font-medium leading-6 text-mist">{note}</p> : null}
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
    <div dir="rtl" className="space-y-2 text-start">
      {check.note && <p className="text-[9.5px] font-bold text-mist">{check.note}</p>}
      <Row label="نوع داده" field={{ value: "مستند", kind: check.kind }} hint="نتیجهٔ پروب مستقیم روی لینک‌های نمونه" />
      <Row label="زمان نمونه‌گیری" field={{ value: v.sampledAt, kind: check.kind }}>
        {new Date(v.sampledAt).toLocaleString("fa-IR")}
      </Row>
      <Row label="لینک‌های بررسی‌شده" field={{ value: v.checkedCount, kind: check.kind }} hint="حداکثر ۵ لینک داخلی از صفحهٔ اصلی">{faNum(v.checkedCount)}</Row>
      <Row label="خراب تأیید‌شده" field={{ value: v.confirmedBrokenCount, kind: check.kind }} hint="فقط خطاهای قطعی؛ ریدایرکت یا خطای موقت جدا شمرده می‌شوند">
        {faNum(v.confirmedBrokenCount)}
        {v.confirmedBrokenCount === 0 && (
          <span className="mr-1 text-[9px] font-bold text-mist"> (صفر یعنی در این نمونه خرابی ندیدیم، نه تضمین کل سایت)</span>
        )}
      </Row>
      <p className="text-[9.5px] font-bold leading-4 text-mist">{v.sampleNote}</p>
      {v.probes.length > 0 && (
        <ul className="space-y-2 text-[12px] font-bold text-navy/90">
          {v.probes.map((p) => (
            <li key={`${p.url}-${p.observedAt}`} className="rounded-xl bg-surface/70 px-3 py-2">
              <ExternalHref href={p.url}>{prettyPath(p.url)}</ExternalHref>
              <span className="mt-0.5 block text-[11px] font-medium text-mist" dir="rtl">
                {BROKEN_OUTCOME_LABEL[p.outcome]}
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
    <div dir="rtl" className="mt-3 space-y-2 border-t border-navy/10 pt-3 text-start">
      <p className="text-[12px] font-black text-navy-deep">تحلیل تکمیلی</p>
      <Row label="اتصال امن (HTTPS)" field={{ value: v.finalHttps, kind: v.finalHttps == null ? "unavailable" : "documented" }}>
        {v.finalHttps === true ? "بله" : v.finalHttps === false ? "خیر" : "—"}
      </Row>
      <Row label="تغییر مسیر (ریدایرکت)" field={{ value: v.redirectCount, kind: redirectKind }}>
        {redirectKind === "unavailable"
          ? "دادهٔ زنجیره در دسترس نیست (مثلاً از HTML کش‌شده)"
          : `${faNum(v.redirectCount)} پرش${v.redirectLoop ? " · حلقه" : ""}${v.redirectChainLong ? " · زنجیرهٔ طولانی" : ""}`}
      </Row>
      {redirectKind === "documented" && v.redirectHops.length > 1 && (
        <ul className="space-y-1 text-[12px] font-medium leading-6 text-mist">
          {v.redirectHops.map((h, i) => (
            <li key={`${h.url}-${i}`}>
              {faNum(h.status)} → <ExternalHref href={h.url}>{prettyPath(h.url)}</ExternalHref>
            </li>
          ))}
        </ul>
      )}
      {v.canonicalDetail.value && (
        <Row label="آدرس کانونیکال" field={v.canonicalDetail}>
          {v.canonicalDetail.value.hrefs.map((h) => prettyPath(h)).join(" · ") || "—"}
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
        <ul className="space-y-1.5 text-[12px] font-bold leading-6 text-gold-deep">
          {v.issues.map((x) => (
            <li key={x.id}>• {x.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section dir="rtl" className="text-start">
      <h5 className="text-[12.5px] font-black text-navy-deep">{title}</h5>
      {subtitle ? <p className="mt-0.5 text-[11.5px] font-medium leading-6 text-mist">{subtitle}</p> : null}
      <div className="mt-2 space-y-2">{children}</div>
    </section>
  );
}

export function BrokenLinkCheckPanel({
  field,
  onRefresh,
  refreshing,
  disabled,
  autoOnly,
}: {
  field?: SeoBrokenLinkCheckField | null;
  onRefresh?: () => void;
  refreshing?: boolean;
  disabled?: boolean;
  /** فقط نمایش؛ دریافت خودکار از کشف */
  autoOnly?: boolean;
}) {
  const pending = refreshing && !field?.value;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[10.5px] font-black tracking-wide text-mist">لینک‌های خراب (نمونه)</h4>
        {!autoOnly && onRefresh && field?.value && (
          <button
            type="button"
            disabled={disabled || refreshing}
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded-lg border border-navy/12 bg-surface px-2.5 py-1.5 text-[10px] font-extrabold text-navy hover:border-vio/30 disabled:opacity-50"
          >
            {refreshing ? "…" : "به‌روزرسانی"}
          </button>
        )}
      </div>
      {!autoOnly ? (
        <p className="text-[9.5px] font-bold leading-5 text-mist">۵ لینک نمونه از صفحهٔ اصلی — خودکار با باز کردن جزئیات.</p>
      ) : null}
      {pending && (
        <p className="flex items-center gap-2 text-[10.5px] font-bold text-vio">
          <span className="size-3 animate-spin rounded-full border-2 border-vio/30 border-t-vio" aria-hidden />
          در حال بررسی لینک‌های نمونه…
        </p>
      )}
      {!field?.value && !pending && !refreshing && <p className="text-[10.5px] font-bold text-mist">در صف دریافت خودکار است.</p>}
      {field && <BrokenLinkCheckBlock check={field} />}
    </div>
  );
}

export function OpenPageScorePanel({
  field,
  onRefresh,
  refreshing,
  disabled,
  autoOnly,
}: {
  field?: SeoOpenPageScoreField | null;
  onRefresh?: () => void;
  refreshing?: boolean;
  disabled?: boolean;
  autoOnly?: boolean;
}) {
  const v = field?.value;
  const showScore = v?.status === "ok";
  const irDomains = v?.referringDomains.samples.filter((s) => s.domain.endsWith(".ir")) ?? [];
  const otherSamples = v?.referringDomains.samples.filter((s) => !s.domain.endsWith(".ir")) ?? [];
  const pending = refreshing && !v;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[10.5px] font-black tracking-wide text-mist">اعتبار دامنه (OPS)</h4>
        {!autoOnly && onRefresh && v && (
          <button
            type="button"
            disabled={disabled || refreshing}
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded-lg border border-navy/12 bg-surface px-2.5 py-1.5 text-[10px] font-extrabold text-navy hover:border-vio/30 disabled:opacity-50"
          >
            {refreshing ? "…" : "به‌روزرسانی"}
          </button>
        )}
      </div>
      {!autoOnly ? <p className="text-[9.5px] font-bold leading-5 text-mist">از گراف عمومی وب — خودکار پر می‌شود.</p> : null}
      <div dir="rtl" className="space-y-2 text-start">
        {pending && (
          <p className="flex items-center gap-2 py-2 text-[10.5px] font-bold text-vio">
            <span className="size-3 animate-spin rounded-full border-2 border-vio/30 border-t-vio" aria-hidden />
            در حال دریافت دادهٔ اعتبار دامنه…
          </p>
        )}
        {!field && !pending && !refreshing && <p className="py-2 text-[10.5px] font-bold text-mist">در صف دریافت خودکار است.</p>}
        {field && !v && !pending && <p className="py-2 text-[10.5px] font-bold text-mist">{field.note ?? "—"}</p>}
        {v && (
          <>
            <Row label="منبع" field={{ value: OPS_SOURCE_LABEL, kind: "inferred" }} />
            <Row label="وضعیت داده" field={field} hint="اگر در گراف اخیر نباشد، امتیاز صفر یا خالی است">
              {v.status === "not_found" ? "در گراف اخیر یافت نشد" : showScore ? "موجود (تخمینی)" : "—"}
            </Row>
            {showScore && (
              <>
                <Row label="OpenPageScore (میانگین)" field={{ value: v.aggregated.openpageScore, kind: "inferred" }} hint="میانگین ۴ انتشار اخیر؛ عدد بالاتر ≈ دامنه‌های بیشتر لینک داده‌اند">
                  {v.aggregated.openpageScore != null ? `${faNum(v.aggregated.openpageScore)} از ۱۰۰` : "—"}
                </Row>
                <Row label="آخرین انتشار" field={{ value: v.latest.openpageScore, kind: "inferred" }}>
                  {v.latest.openpageScore != null ? `${faNum(v.latest.openpageScore)} از ۱۰۰` : "—"}
                </Row>
                <Row label="تعداد دامنهٔ لینک‌دهنده" field={{ value: v.latest.domainsIn, kind: "inferred" }} hint="تخمین از آخرین انتشار OPS">
                  {v.latest.domainsIn != null ? faNum(v.latest.domainsIn) : "—"}
                </Row>
                <Row label="نسخه دیتاست" field={{ value: v.datasetVersion, kind: "inferred" }}>{v.datasetVersion ?? "—"}</Row>
                <Row label="آخرین دریافت" field={{ value: v.fetchedAt, kind: "inferred" }}>
                  {v.fetchedAt ? new Date(v.fetchedAt).toLocaleString("fa-IR") : "—"}
                </Row>
                {v.referringDomains.samples.length > 0 && (
                  <div className="border-t border-navy/8 py-2">
                    <p className="text-[10px] font-black text-mist">نمونه دامنه‌های لینک‌دهنده (قدرت‌مند در گراف)</p>
                    <ul className="mt-1 space-y-1 text-[9.5px] font-bold text-navy/90">
                      {[...irDomains, ...otherSamples].slice(0, 12).map((s) => (
                        <li key={s.domain}>
                          <ExternalHref href={`https://${s.domain}`}>{s.domain}</ExternalHref>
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
                    <p className="text-[10px] font-black text-mist">روند تعداد لینک‌دهنده</p>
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

export function SeoAnalysisPanel({
  report,
  note,
  siteDomain,
  compact,
  part,
}: {
  report: SeoAnalysisReport | null | undefined;
  note?: string | null;
  /** دامنهٔ فروشگاه برای ساخت لینک کلیکی به صفحات داخلی */
  siteDomain?: string | null;
  compact?: boolean;
  part?: "on_page" | "technical";
}) {
  const origin = siteOrigin(siteDomain);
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
  const headingsHint =
    h?.multipleH1
      ? "چند تیتر H1 دیده شد — برای سئو معمولاً یک H1 اصلی توصیه می‌شود؛ ممکن است بخشی از اسکریپت یا بنر سایت باشد."
      : h?.missingH1
        ? "تیتر H1 در HTML دیده نشد — ممکن است با جاوااسکریپت ساخته شود."
        : undefined;
  return (
    <div dir="rtl" className="space-y-4 text-start">
      {!part && !compact && <h4 className="text-[12px] font-black text-navy-deep">تحلیل سئو</h4>}
      {report.reason && <p className="text-[10px] font-bold text-gold-deep">{report.reason}</p>}
      {part !== "technical" && <Section title="سئوی داخلی" subtitle={compact ? undefined : "صفحهٔ اصلی در زمان کشف"}>
        <Row compact={compact} label="عنوان (Title)" field={report.internal.title} />
        <Row compact={compact} label="توضیح متا" field={report.internal.metaDescription} />
        <Row compact={compact} label="تیترهای صفحه" field={report.internal.headings} hint={headingsHint}>
          {h ? (
            <span className="block space-y-1">
              <span className="block">H1: {h.h1.length ? h.h1.join(" · ") : "ندارد"}</span>
              {h.h2.length > 0 && <span className="block text-[11.5px] font-bold leading-5 text-navy/80">H2: {h.h2.slice(0, 4).join(" · ")}</span>}
              {h.h3Count ? <span className="block text-[11px] font-medium text-mist">H3: {faNum(h.h3Count)}</span> : null}
            </span>
          ) : "—"}
        </Row>
        <Row compact={compact} label="حجم متن" field={report.internal.wordCount}>
          {report.internal.wordCount.value != null ? faNum(report.internal.wordCount.value) : "—"}
        </Row>
        <Row compact={compact} label="لینک داخلی" field={report.internal.internalLinks}>{report.internal.internalLinks.value != null ? faNum(report.internal.internalLinks.value) : "—"}</Row>
        <Row compact={compact} label="لینک خارجی" field={report.internal.externalLinks}>{report.internal.externalLinks.value != null ? faNum(report.internal.externalLinks.value) : "—"}</Row>
        {(report.internal.commercialPaths.value?.length ?? 0) > 0 && (
          <PathGroup label="صفحات تجاری (مسیر)">
            <PathLinkList origin={origin} paths={report.internal.commercialPaths.value!} />
          </PathGroup>
        )}
        {(report.internal.productPaths.value?.length ?? 0) > 0 && (
          <PathGroup label="صفحات محصول (مسیر)">
            <PathLinkList origin={origin} paths={report.internal.productPaths.value!} />
          </PathGroup>
        )}
        {(report.internal.servicePaths.value?.length ?? 0) > 0 && (
          <PathGroup label="صفحات خدمات (مسیر)">
            <PathLinkList origin={origin} paths={report.internal.servicePaths.value!} />
          </PathGroup>
        )}
      </Section>}
      {part === "on_page" ? null : compact ? (
        <details className="rounded-xl border border-navy/8 bg-surface/40 px-3 py-1">
          <summary className="cursor-pointer py-2 text-[10.5px] font-black text-navy-deep">تکنیکال، گوگل و خارجی</summary>
          <div className="space-y-3 border-t border-navy/6 pt-2 pb-1">
      <Section title="تکنیکال" subtitle={compact ? undefined : "سرور و تگ‌های صفحهٔ اصلی"}>
        <Row compact={compact} label="کد HTTP" field={report.technical.httpStatus}>{report.technical.httpStatus.value != null ? faNum(report.technical.httpStatus.value) : "—"}</Row>
        <Row compact={compact} label="زمان HTML" field={report.technical.htmlFetchMs}>{report.technical.htmlFetchMs.value != null ? `${faNum(report.technical.htmlFetchMs.value)} ms` : "—"}</Row>
        <Row compact={compact} label="robots.txt" field={report.technical.robotsTxt}>
          {report.technical.robotsTxt.value
            ? (report.technical.robotsTxt.value.disallowRoot ? "Disallow: / (کل سایت برای ربات‌ها بسته)" : "محدودیت کل سطح ریشه دیده نشد")
            : "—"}
        </Row>
        <Row compact={compact} label="Sitemap" field={report.technical.sitemap}>
          {report.technical.sitemap.value?.url ? (
            report.technical.sitemap.value.reachable ? (
              <ExternalHref href={report.technical.sitemap.value.url}>{prettyPath(report.technical.sitemap.value.url)}</ExternalHref>
            ) : (
              <span>{prettyPath(report.technical.sitemap.value.url)} (در دسترس نبود)</span>
            )
          ) : "یافت نشد"}
        </Row>
        <Row compact={compact} label="Canonical" field={report.technical.canonical}>
          {report.technical.canonical.value ? (
            absoluteUrl(origin, report.technical.canonical.value)
              ? <ExternalHref href={absoluteUrl(origin, report.technical.canonical.value)!}>{prettyPath(report.technical.canonical.value)}</ExternalHref>
              : prettyPath(report.technical.canonical.value)
          ) : "—"}
        </Row>
        <Row compact={compact} label="Schema" field={report.technical.schemaTypes}>{report.technical.schemaTypes.value?.length ? report.technical.schemaTypes.value.join("، ") : "—"}</Row>
        <Row compact={compact} label="Viewport" field={report.technical.mobileViewport}>{report.technical.mobileViewport.value === true ? "بله" : report.technical.mobileViewport.value === false ? "خیر" : "—"}</Row>
        {report.technical.technicalEnhance && <TechnicalEnhanceBlock enhance={report.technical.technicalEnhance} />}
      </Section>
      <Section title="گوگل" subtitle={compact ? undefined : "رتبهٔ کلمات استخراج‌شده از نیاز"}>
        {report.google.keywords.length === 0 ? (
          <p className="py-2 text-[10.5px] font-bold text-mist">کلمهٔ تجاری استخراج نشد یا جست‌وجو انجام نشد.</p>
        ) : (
          <ul className="space-y-2 py-1">
            {report.google.keywords.map((k) => (
              <li key={k.keyword} className="text-[10.5px] font-bold leading-5">
                <span className="text-navy-deep">{k.keyword}</span>
                {" · "}
                <span className={KIND_CLASS[k.kind]}>
                  {k.outcome === "ranked" ? `رتبهٔ مشاهده‌شده: ${faNum(k.observedPosition!)}` : k.outcome === "not_in_serp" ? "در ۱۰ نتیجهٔ اول نبود" : "بررسی نشد"}
                </span>
                <p className="text-[9.5px] font-bold text-mist">{k.note}</p>
              </li>
            ))}
          </ul>
        )}
        {compact ? null : <Row label="ترافیک ارگانیک" field={report.google.organicTraffic} />}
      </Section>
      <Section title="خارجی" subtitle={compact ? undefined : "بک‌لینک و رپورتاژ از جست‌وجو"}>
        <Row compact={compact} label="لینک‌دهنده" field={report.external.referringHosts}>{report.external.referringHosts.value != null ? faNum(report.external.referringHosts.value) : "—"}</Row>
        <Row compact={compact} label="رپورتاژ" field={report.external.reportageHosts}>{report.external.reportageHosts.value != null ? faNum(report.external.reportageHosts.value) : "—"}</Row>
        <Row compact={compact} label="دنبال‌شونده" field={report.external.followedHosts}>{report.external.followedHosts.value != null ? faNum(report.external.followedHosts.value) : "—"}</Row>
        {report.external.documented.length > 0 && (
          <ul className="mt-2 space-y-1.5 text-[10px] font-bold text-navy/85">
            {report.external.documented.map((x) => (
              <li key={x.label}>
                {x.label}
                {x.url ? <> · <ExternalHref href={x.url}>باز کردن</ExternalHref></> : null}
              </li>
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
        {report.external.brandMention.value && <Row compact={compact} label="برند" field={report.external.brandMention}>{report.external.brandMention.value.note}</Row>}
      </Section>
          </div>
        </details>
      ) : (
        <>
      <Section title="تکنیکال" subtitle="سرور و تگ‌های صفحهٔ اصلی">
        <Row label="کد HTTP" field={report.technical.httpStatus}>{report.technical.httpStatus.value != null ? faNum(report.technical.httpStatus.value) : "—"}</Row>
        <Row label="زمان HTML" field={report.technical.htmlFetchMs}>{report.technical.htmlFetchMs.value != null ? `${faNum(report.technical.htmlFetchMs.value)} ms` : "—"}</Row>
        <Row label="robots.txt" field={report.technical.robotsTxt}>
          {report.technical.robotsTxt.value
            ? (report.technical.robotsTxt.value.disallowRoot ? "Disallow: / (کل سایت برای ربات‌ها بسته)" : "محدودیت کل سطح ریشه دیده نشد")
            : "—"}
        </Row>
        <Row label="Sitemap" field={report.technical.sitemap}>
          {report.technical.sitemap.value?.url ? (
            report.technical.sitemap.value.reachable ? (
              <ExternalHref href={report.technical.sitemap.value.url}>{prettyPath(report.technical.sitemap.value.url)}</ExternalHref>
            ) : (
              <span>{prettyPath(report.technical.sitemap.value.url)} (در دسترس نبود)</span>
            )
          ) : "یافت نشد"}
        </Row>
        <Row label="Canonical" field={report.technical.canonical}>
          {report.technical.canonical.value ? (
            absoluteUrl(origin, report.technical.canonical.value)
              ? <ExternalHref href={absoluteUrl(origin, report.technical.canonical.value)!}>{prettyPath(report.technical.canonical.value)}</ExternalHref>
              : prettyPath(report.technical.canonical.value)
          ) : "—"}
        </Row>
        <Row label="Schema" field={report.technical.schemaTypes}>{report.technical.schemaTypes.value?.length ? report.technical.schemaTypes.value.join("، ") : "—"}</Row>
        <Row label="Viewport" field={report.technical.mobileViewport}>{report.technical.mobileViewport.value === true ? "بله" : report.technical.mobileViewport.value === false ? "خیر" : "—"}</Row>
        {report.technical.pageSpeedReady?.note && <Row label="PageSpeed / CrUX" field={report.technical.pageSpeedReady}>{report.technical.pageSpeedReady.note}</Row>}
        {report.technical.technicalEnhance && <TechnicalEnhanceBlock enhance={report.technical.technicalEnhance} />}
      </Section>
      {!part && <>
      <Section title="گوگل" subtitle="رتبهٔ کلمات استخراج‌شده از نیاز">
        {report.google.keywords.length === 0 ? (
          <p className="py-2 text-[10.5px] font-bold text-mist">کلمهٔ تجاری استخراج نشد یا جست‌وجو انجام نشد.</p>
        ) : (
          <ul className="space-y-2 py-1">
            {report.google.keywords.map((k) => (
              <li key={k.keyword} className="text-[10.5px] font-bold leading-5">
                <span className="text-navy-deep">{k.keyword}</span>
                {" · "}
                <span className={KIND_CLASS[k.kind]}>
                  {k.outcome === "ranked" ? `رتبهٔ مشاهده‌شده: ${faNum(k.observedPosition!)}` : k.outcome === "not_in_serp" ? "در ۱۰ نتیجهٔ اول نبود" : "بررسی نشد"}
                </span>
                <p className="text-[9.5px] font-bold text-mist">{k.note}</p>
              </li>
            ))}
          </ul>
        )}
        <Row label="ترافیک ارگانیک" field={report.google.organicTraffic} />
      </Section>
      <Section title="خارجی" subtitle="بک‌لینک و رپورتاژ از جست‌وجو">
        <Row label="لینک‌دهنده" field={report.external.referringHosts}>{report.external.referringHosts.value != null ? faNum(report.external.referringHosts.value) : "—"}</Row>
        <Row label="رپورتاژ" field={report.external.reportageHosts}>{report.external.reportageHosts.value != null ? faNum(report.external.reportageHosts.value) : "—"}</Row>
        <Row label="دنبال‌شونده" field={report.external.followedHosts}>{report.external.followedHosts.value != null ? faNum(report.external.followedHosts.value) : "—"}</Row>
        {report.external.documented.length > 0 && (
          <ul className="mt-2 space-y-1.5 text-[10px] font-bold text-navy/85">
            {report.external.documented.map((x) => (
              <li key={x.label}>
                {x.label}
                {x.url ? <> · <ExternalHref href={x.url}>باز کردن</ExternalHref></> : null}
              </li>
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
        {report.external.brandMention.value && <Row label="برند" field={report.external.brandMention}>{report.external.brandMention.value.note}</Row>}
      </Section>
      </>}
        </>
      )}
      {!compact && part !== "technical" && (
      <Section title="ابزارهای شناسایی‌شده">
        {(report.technologies.value?.length ?? 0) === 0 ? (
          <p className="py-2 text-[10.5px] font-bold text-mist">ابزار شناخته‌شده‌ای در HTML دیده نشد.</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5 py-2">
            {report.technologies.value!.map((t) => (
              <li key={t.name} className="rounded-full bg-surface px-2.5 py-1 text-[11.5px] font-extrabold text-navy">
                {t.name} <span className="text-mist">({t.category})</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      )}
    </div>
  );
}

function PathGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div dir="rtl" className="rounded-xl bg-surface/70 px-3.5 py-2.5 text-start">
      <p className="text-[11px] font-bold text-mist">{label}</p>
      {children}
    </div>
  );
}