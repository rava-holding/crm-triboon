import { familyMetricHint, resolveFamilyMetricDisplay, resolveNeedFitDisplay, resolveSalesOpportunityDisplay, type SeoDiscoveryScores } from "@triboon/shared";
import { SupplierMetricRing } from "./SupplierMetricRing";

/** سه خانوادهٔ امتیاز مستقل — کارت کشف و هدر جزئیات */
export function SupplierScoreTriplet({
  discoveryScores,
  legacyScore,
  seoPhase2 = true,
  seoRequested = true,
  size = "card",
  seoNote,
}: {
  discoveryScores?: SeoDiscoveryScores | null;
  legacyScore: number;
  seoPhase2?: boolean;
  seoRequested?: boolean;
  size?: "card" | "drawer";
  seoNote?: string | null;
}) {
  const needFit = resolveNeedFitDisplay(discoveryScores, legacyScore);
  const engVer = discoveryScores?.scoreFamilies?.scoringEngineVersion ?? null;
  const seo = resolveFamilyMetricDisplay(
    discoveryScores?.scoreFamilies?.seoHealth,
    discoveryScores?.seoHealthScore ?? null,
    discoveryScores?.seoHealthStatus ?? "unknown",
    engVer,
  );
  const salesDisplay = resolveSalesOpportunityDisplay(discoveryScores);
  const sales = {
    score: salesDisplay.score,
    label: salesDisplay.label,
    showRing: salesDisplay.showRing,
    historicalLegacyNote: salesDisplay.historicalLegacyNote,
  };
  const ring = size === "drawer" ? { main: 52, sub: 46, stroke: 4 } : { main: 42, sub: 38, stroke: 3.5 };
  const coverageNotes = discoveryScores?.breakdown?.coverageNotes?.filter(Boolean) ?? [];
  const seoFamily = discoveryScores?.scoreFamilies?.seoHealth;
  const salesFamily = discoveryScores?.scoreFamilies?.salesOpportunity;
  const googleOff = (discoveryScores?.weightsSnapshot?.seoHealth?.google ?? 1) <= 0;
  const seoRingHint = familyMetricHint(seoFamily, "seoHealth", { seoNote, googleDisabled: googleOff });
  const salesRingHint = familyMetricHint(salesFamily, "salesOpportunity");
  const noteLine = [coverageNotes.slice(0, 1).join(" · ")].filter(Boolean).join(" · ");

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
            <SupplierMetricRing score={seoRequested && seo.showRing ? seo.score : null} fallbackLabel={seoRequested ? seo.label : "تحلیل نشده"} size={ring.sub} stroke={ring.stroke - 0.5} caption="سلامت سئو" />
            {!seoRequested ? null : seoRingHint ? <p className="max-w-[6.5rem] text-center text-[11px] font-medium leading-5 text-mist">{seoRingHint}</p> : seo.historicalLegacyNote ? <p className="max-w-[5.5rem] text-center text-[11px] font-medium leading-5 text-mist">{seo.historicalLegacyNote}</p> : null}
          </div>
          <div className="flex flex-col items-center gap-0.5 px-0.5">
            <SupplierMetricRing score={sales.showRing ? sales.score : null} fallbackLabel={sales.label} size={ring.sub} stroke={ring.stroke - 0.5} caption="فرصت فروش" />
            {salesRingHint ? <p className="max-w-[6.5rem] text-center text-[11px] font-medium leading-5 text-mist">{salesRingHint}</p> : sales.historicalLegacyNote ? <p className="max-w-[5.5rem] text-center text-[11px] font-medium leading-5 text-mist">{sales.historicalLegacyNote}</p> : null}
          </div>
        </>
      ) : null}
      {noteLine ? (
        <p className={`text-center text-[11px] font-medium leading-5 text-mist ${seoPhase2 ? "col-span-3" : ""}`}>{noteLine}</p>
      ) : null}
    </div>
  );
}