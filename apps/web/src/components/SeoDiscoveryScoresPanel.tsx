import { BARTER_ELIGIBILITY_LABEL, faNum, type SeoDiscoveryScores } from "@triboon/shared";
import { SeoDiscoveryScoreExplain } from "./SeoDiscoveryScoreExplain";
import { Chip } from "./ui";

const toneForBarter = (s: SeoDiscoveryScores["barterEligibility"]) => {
  if (s === "allowed") return "mint" as const;
  if (s === "manager_review") return "gold" as const;
  if (s === "disallowed") return "gold" as const;
  return "mist" as const;
};

const fmtScore = (v: number | null, status: string) => (v == null ? (status === "provisional" ? "موقت" : "نامشخص") : faNum(v));

export function SeoDiscoveryScoresSummary({ scores }: { scores: SeoDiscoveryScores }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {scores.salesOpportunityScore != null && (
        <Chip tone="vio">فرصت فروش {fmtScore(scores.salesOpportunityScore, scores.salesOpportunityStatus)}</Chip>
      )}
      <Chip tone={toneForBarter(scores.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[scores.barterEligibility]}</Chip>
    </div>
  );
}

export function SeoDiscoveryScoresPanel({ scores }: { scores: SeoDiscoveryScores }) {
  const p = scores.tribunePurchases;
  return (
    <div className="space-y-3 rounded-xl bg-surface/80 p-3 ring-1 ring-navy/8">
      <h4 className="text-[10.5px] font-black tracking-wide text-mist">امتیازدهی کشف (فاز ۲)</h4>
      <dl className="grid grid-cols-2 gap-2 text-[11px] font-bold text-navy/85">
        <div><dt className="text-mist">سلامت سئو</dt><dd>{fmtScore(scores.seoHealthScore, scores.seoHealthStatus)}</dd></div>
        <div><dt className="text-mist">فرصت فروش</dt><dd>{fmtScore(scores.salesOpportunityScore, scores.salesOpportunityStatus)}</dd></div>
        <div><dt className="text-mist">پوشش تحلیل</dt><dd>{faNum(Math.round(scores.analysisCoverage * 100))}٪</dd></div>
        <div><dt className="text-mist">اطمینان</dt><dd>{faNum(Math.round(scores.analysisConfidence * 100))}٪</dd></div>
      </dl>
      <div>
        <div className="text-[10px] font-black text-mist">صلاحیت تهاتر</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <Chip tone={toneForBarter(scores.barterEligibility)}>{BARTER_ELIGIBILITY_LABEL[scores.barterEligibility]}</Chip>
          <span className="text-[10.5px] font-bold text-navy/75">{scores.barterReason}</span>
        </div>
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
        <h4 className="mb-2 text-[11px] font-black text-navy-deep">چرا این امتیاز؟ (سئو و فرصت فروش)</h4>
        <SeoDiscoveryScoreExplain scores={scores} compact />
      </div>
    </div>
  );
}