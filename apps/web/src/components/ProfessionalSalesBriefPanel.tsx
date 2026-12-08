import type { ProfessionalSalesBrief } from "@triboon/shared";
import { faNum } from "@triboon/shared";
import { Chip } from "./ui";

export function ProfessionalSalesBriefPanel({ brief }: { brief: ProfessionalSalesBrief }) {
  return (
    <section className="space-y-4 rounded-2xl border border-vio/15 bg-vio/5 p-4">
      <header>
        <h4 className="text-[12px] font-black text-navy-deep">گزارش تخصصی فروش و SEO</h4>
        <p className="mt-1 text-[10.5px] font-bold leading-5 text-mist">{brief.businessSummary}</p>
      </header>

      {brief.seoStrengths.length > 0 && (
        <hgroup>
          <h5 className="text-[10.5px] font-black text-mist">نقاط قوت سایت</h5>
          <ul className="mt-1.5 list-disc space-y-1 ps-4 text-[11px] font-bold text-navy/90">
            {brief.seoStrengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </hgroup>
      )}

      {brief.topIssues.length > 0 && (
        <hgroup>
          <h5 className="text-[10.5px] font-black text-mist">مشکلات مشاهده‌شده</h5>
          <ul className="mt-2 space-y-2">
            {brief.topIssues.map((row, i) => (
              <li key={i} className="rounded-xl bg-panel/70 p-2.5 text-[10.5px] font-bold leading-5 text-navy">
                <p className="font-black text-navy-deep">{row.issue}</p>
                <p className="mt-0.5 text-mist">{row.evidence}</p>
                {row.url && (
                  <a href={row.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="mt-1 block break-all text-vio hover:underline">
                    {row.url}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </hgroup>
      )}

      {brief.opportunities.length > 0 && (
        <hgroup>
          <h5 className="text-[10.5px] font-black text-mist">فرصت‌های بهبود</h5>
          <ul className="mt-1.5 list-disc space-y-1 ps-4 text-[11px] font-bold text-navy/90">
            {brief.opportunities.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </hgroup>
      )}

      {brief.tribuneServices.length > 0 && (
        <hgroup>
          <h5 className="text-[10.5px] font-black text-mist">خدمات پیشنهادی تریبون</h5>
          <ul className="mt-2 space-y-2">
            {brief.tribuneServices.map((row) => (
              <li key={row.service} className="rounded-xl bg-surface/70 p-2.5 text-[10.5px] font-bold leading-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-black text-navy-deep">{row.service}</span>
                  <Chip tone={row.priority === "high" ? "rose" : row.priority === "medium" ? "gold" : "mist"}>
                    {row.priority === "high" ? "اولویت بالا" : row.priority === "medium" ? "متوسط" : "کم"}
                  </Chip>
                </div>
                <p className="mt-1 text-navy/85">{row.rationale}</p>
                <p className="mt-0.5 text-mist">شاهد: {row.evidence}</p>
              </li>
            ))}
          </ul>
        </hgroup>
      )}

      {brief.needsConfirmation.length > 0 && (
        <hgroup>
          <h5 className="text-[10.5px] font-black text-gold-deep">نیازمند تأیید</h5>
          <ul className="mt-1.5 list-disc space-y-1 ps-4 text-[11px] font-bold text-gold-deep">
            {brief.needsConfirmation.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </hgroup>
      )}

      {brief.limitations.length > 0 && (
        <p className="text-[10px] font-bold leading-5 text-mist">
          محدودیت‌ها: {brief.limitations.join(" · ")}
        </p>
      )}

      <p className="text-[10px] font-bold text-mist">
        موتور: {brief.aiMock.note} · نسخهٔ قواعد {faNum(brief.ruleVersion)}
      </p>
    </section>
  );
}