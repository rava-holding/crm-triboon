import type { SmartSalesRecommendation } from "@triboon/shared";
import { Chip } from "./ui";

const confLabel = { low: "پایین", medium: "متوسط", high: "بالا" } as const;

export function SmartSalesPanel({ rec }: { rec: SmartSalesRecommendation }) {
  return (
    <div className="space-y-3 rounded-xl bg-surface/80 p-3 ring-1 ring-navy/8">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[10.5px] font-black tracking-wide text-mist">پیشنهاد هوشمند فروش</h4>
        <Chip tone="mint">اطمینان: {confLabel[rec.confidence]}</Chip>
      </div>
      <div>
        <div className="text-[10px] font-black text-mist">نیاز اصلی</div>
        <p className="mt-1 text-[11px] font-bold text-navy-deep">{rec.primaryNeed}</p>
      </div>
      <div>
        <div className="text-[10px] font-black text-mist">خدمت پیشنهادی</div>
        <p className="mt-1 text-[11px] font-bold text-vio">{rec.primaryService}</p>
        {rec.complementaryServices.length > 0 && (
          <p className="mt-1 text-[10.5px] font-bold text-navy/75">مکمل: {rec.complementaryServices.join(" · ")}</p>
        )}
      </div>
      <p className="text-[10.5px] font-bold leading-5 text-navy/85">{rec.rationale}</p>
      {rec.deprioritized.length > 0 && (
        <p className="text-[10px] font-bold text-mist">اولویت پایین فعلاً: {rec.deprioritized.join("، ")}</p>
      )}
      <div className="rounded-lg bg-panel/60 p-2.5">
        <div className="text-[10px] font-black text-mist">متن مذاکره (پیش‌نویس)</div>
        <p className="mt-1 text-[11px] font-bold leading-6 text-navy-deep">{rec.pitch.shortText}</p>
        <p className="mt-2 text-[10.5px] font-bold text-mist">سؤال بعدی: {rec.pitch.discoveryQuestion}</p>
      </div>
      {rec.limitations.length > 0 && (
        <ul className="space-y-1 text-[10px] font-bold leading-5 text-gold-deep">
          {rec.limitations.map((l) => <li key={l}>• {l}</li>)}
        </ul>
      )}
      <p className="text-[10px] font-bold text-mist">قدم بعدی: {rec.nextAction}</p>
    </div>
  );
}