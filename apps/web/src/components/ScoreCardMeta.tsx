import { faNum, scoreCoverageFromBreakdown, type BreakdownItem } from "@triboon/shared";

/** خط کوتاه زیر/کنار امتیاز روی کارت — بدون نمایش confidence به‌عنوان اطمینان هوش مصنوعی */
export function ScoreCardMeta({ breakdown, className = "" }: { breakdown: BreakdownItem[] | null | undefined; className?: string }) {
  if (!breakdown?.length) return null;
  const { computedBonusCount, activeBonusCount, weightCoverage, lowData } = scoreCoverageFromBreakdown(breakdown);
  const pct = Math.round(weightCoverage * 100);
  return (
    <p className={`text-[9.5px] font-bold leading-snug text-mist ${className}`}>
      <span className="text-navy/80">{faNum(computedBonusCount)} از {faNum(activeBonusCount)} معیار</span>
      <span aria-hidden> · </span>
      <span>پوشش وزنی {faNum(pct)}٪</span>
      {lowData && (
        <>
          <span aria-hidden> · </span>
          <span className="text-gold-deep">ارزیابی با داده محدود</span>
        </>
      )}
    </p>
  );
}