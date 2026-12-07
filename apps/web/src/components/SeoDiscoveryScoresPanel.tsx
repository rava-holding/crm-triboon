import { BARTER_ELIGIBILITY_LABEL, faNum, formatDiscoverySubscoreDisplay, type SeoDiscoveryScores } from "@triboon/shared";
import { barterChipTone } from "../lib/barter-chip-tone";
import { SeoDiscoveryScoreExplain } from "./SeoDiscoveryScoreExplain";
import { Chip } from "./ui";

const fmtScore = (v: number | null, status: string, familyStatus?: import("@triboon/shared").ScoreFamilyStatus) =>
  formatDiscoverySubscoreDisplay(v, status as import("@triboon/shared").DiscoveryScoreAvailability, familyStatus);

export function SeoDiscoveryScoresSummary({ scores }: { scores: SeoDiscoveryScores }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {(scores.salesOpportunityScore != null || scores.scoreFamilies?.salesOpportunity.status === "insufficient_evidence") && (
        <Chip tone="vio">شاخص فرصت فروش {fmtScore(scores.salesOpportunityScore, scores.salesOpportunityStatus, scores.scoreFamilies?.salesOpportunity.status)}</Chip>
      )}
      <Chip tone={barterChipTone(scores.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[scores.barterEligibility]}</Chip>
    </div>
  );
}

export function SeoDiscoveryScoresPanel({ scores }: { scores: SeoDiscoveryScores }) {
  const p = scores.tribunePurchases;
  return (
    <div className="space-y-3 rounded-xl bg-surface/80 p-3 ring-1 ring-navy/8">
      <h4 className="text-[10.5px] font-black tracking-wide text-mist">شاخص‌های سئو و فروش (جدا از امتیاز تطابق نیاز)</h4>
      <p className="text-[10px] font-bold leading-5 text-mist">حلقهٔ بالای صفحه «امتیاز تطابق نیاز» است؛ اعداد زیر فقط برای اولویت تماس و تهاتر.</p>
      <dl className="grid grid-cols-2 gap-2 text-[11px] font-bold text-navy/85">
        <div><dt className="text-mist">شاخص سلامت سئو</dt><dd>{fmtScore(scores.seoHealthScore, scores.seoHealthStatus, scores.scoreFamilies?.seoHealth.status)}</dd></div>
        <div><dt className="text-mist">شاخص فرصت فروش</dt><dd>{fmtScore(scores.salesOpportunityScore, scores.salesOpportunityStatus, scores.scoreFamilies?.salesOpportunity.status)}</dd></div>
        <div><dt className="text-mist">پوشش تحلیل</dt><dd>{faNum(Math.round(scores.analysisCoverage * 100))}٪</dd></div>
        <div><dt className="text-mist">اطمینان</dt><dd>{faNum(Math.round(scores.analysisConfidence * 100))}٪</dd></div>
      </dl>
      <div>
        <div className="text-[10px] font-black text-mist">صلاحیت تهاتر</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <Chip tone={barterChipTone(scores.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[scores.barterEligibility]}</Chip>
          <span className="text-[10.5px] font-bold text-navy/75">{scores.barterReason}</span>
        </div>
        {scores.barterEligibility !== "allowed" && (
          <p className="mt-1.5 text-[10px] font-bold leading-5 text-gold-deep">
            {scores.barterEligibility === "unknown"
              ? "وضعیت نامشخص به‌معنی مجاز بودن تهاتر نیست؛ قبل از هر توافق، قوانین مالی را بررسی کنید."
              : "صلاحیت غیرمجاز یا نیازمند مدیر به‌تنهایی اجازهٔ انجام تهاتر نمی‌دهد."}
          </p>
        )}
      </div>
      <div>
        <div className="text-[10px] font-black text-mist">سوابق خرید تریبون</div>
        <p className="mt-1 text-[10.5px] font-bold leading-5 text-navy/80">
          {p.status === "unknown" && "نامشخص — اتصال API خرید هنوز فعال یا تأیید نشده"}
          {p.status === "none" && "بدون خرید ثبت‌شده از تریبون (تأییدشده از CRM)"}
          {p.status === "known" && (
            <>
              {faNum(p.purchaseCount ?? 0)} خرید
              {p.totalAmountRials != null ? ` · ${faNum(p.totalAmountRials)} ریال` : ""}
              {p.lastPurchaseAt ? ` · آخرین: ${p.lastPurchaseAt.slice(0, 10)}` : ""}
              {p.serviceTypes.length ? ` · خدمات: ${p.serviceTypes.join("، ")}` : ""}
            </>
          )}
        </p>
      </div>
      <div>
        <h4 className="mb-2 text-[11px] font-black text-navy-deep">چرا این شاخص‌ها؟</h4>
        <SeoDiscoveryScoreExplain scores={scores} compact />
      </div>
    </div>
  );
}