import { resolveFamilyMetricDisplay, resolveNeedFitDisplay, type SeoDiscoveryScores } from "@triboon/shared";
import { SupplierMetricRing } from "./SupplierMetricRing";

/** سه خانوادهٔ امتیاز مستقل — کارت کشف و هدر جزئیات */
export function SupplierScoreTriplet({
  discoveryScores,
  legacyScore,
  seoPhase2 = true,
  size = "card",
}: {
  discoveryScores?: SeoDiscoveryScores | null;
  legacyScore: number;
  seoPhase2?: boolean;
  size?: "card" | "drawer";
}) {
  const needFit = resolveNeedFitDisplay(discoveryScores, legacyScore);
  const engVer = discoveryScores?.scoreFamilies?.scoringEngineVersion ?? null;
  const seo = resolveFamilyMetricDisplay(
    discoveryScores?.scoreFamilies?.seoHealth,
    discoveryScores?.seoHealthScore ?? null,
    discoveryScores?.seoHealthStatus ?? "unknown",
    engVer,
  );
  const sales = resolveFamilyMetricDisplay(
    discoveryScores?.scoreFamilies?.salesOpportunity,
    discoveryScores?.salesOpportunityScore ?? null,
    discoveryScores?.salesOpportunityStatus ?? "unknown",
    engVer,
  );
  const ring = size === "drawer" ? { main: 52, sub: 46, stroke: 4 } : { main: 42, sub: 38, stroke: 3.5 };
  const coverageNotes = discoveryScores?.breakdown?.coverageNotes?.filter(Boolean) ?? [];
  const coverageHint = coverageNotes.slice(0, 2).join(" · ");

  return (
    <div
      className={`grid gap-1 rounded-xl border border-navy/8 bg-surface/40 p-2 sm:gap-2 ${seoPhase2 ? "grid-cols-3" : "grid-cols-1"}`}
      role="group"
      aria-label="امتیازهای تأمین‌کننده"
    >
      <div className="flex flex-col items-center gap-0.5 px-0.5">
        <SupplierMetricRing score={needFit.showRing ? needFit.score : null} fallbackLabel={needFit.label} size={ring.main} stroke={ring.stroke} caption="تطابق نیاز" />
      </div>
      {seoPhase2 ? (
        <>
          <div className="flex flex-col items-center gap-0.5 border-x border-navy/6 px-0.5">
            <SupplierMetricRing score={seo.showRing ? seo.score : null} fallbackLabel={seo.label} size={ring.sub} stroke={ring.stroke - 0.5} caption="سلامت سئو" />
            {seo.historicalLegacyNote ? <p className="max-w-[5.5rem] text-center text-[8px] font-semibold leading-3 text-mist/90">{seo.historicalLegacyNote}</p> : null}
          </div>
          <div className="flex flex-col items-center gap-0.5 px-0.5">
            <SupplierMetricRing score={sales.showRing ? sales.score : null} fallbackLabel={sales.label} size={ring.sub} stroke={ring.stroke - 0.5} caption="فرصت فروش" />
            {sales.historicalLegacyNote ? <p className="max-w-[5.5rem] text-center text-[8px] font-semibold leading-3 text-mist/90">{sales.historicalLegacyNote}</p> : null}
          </div>
        </>
      ) : null}
      {coverageHint ? (
        <p className={`text-center text-[9px] font-semibold leading-3.5 text-mist ${seoPhase2 ? "col-span-3" : ""}`}>{coverageHint}</p>
      ) : null}
    </div>
  );
}