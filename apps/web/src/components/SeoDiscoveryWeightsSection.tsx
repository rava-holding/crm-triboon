import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Save } from "lucide-react";
import {
  DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
  SEO_DISCOVERY_CRITERION_META,
  SEO_DISCOVERY_WEIGHT_SETTING_KEY,
  faNum,
  parseSeoDiscoveryScoreWeights,
  seoDiscoveryWeightShares,
  type SeoDiscoveryScoreWeights,
  type SettingDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { Field, HoverTip } from "./ui";
import { RangeField } from "./controls";

function WeightRow({ label, tip, value, disabled, onChange }: { label: string; tip: string; value: number; disabled: boolean; onChange: (v: number) => void }) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-navy/8 bg-panel/40 p-2.5">
      <HoverTip text={tip}>
        <span className="flex min-w-[140px] flex-1 cursor-help items-center gap-1 text-[11.5px] font-extrabold text-navy-deep">
          <Info size={12} className="shrink-0 text-mist" aria-hidden />
          {label}
        </span>
      </HoverTip>
      <div className="w-full min-w-[160px] flex-1 sm:max-w-xs">
        <RangeField label={label} value={pct} min={5} max={50} step={5} disabled={disabled} onChange={(v) => onChange(v / 100)} />
      </div>
    </div>
  );
}

export function SeoDiscoveryWeightsSection({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api<SettingDto[]>("/settings") });
  const raw = q.data?.find((s) => s.def.key === SEO_DISCOVERY_WEIGHT_SETTING_KEY)?.value;
  const server = useMemo(() => parseSeoDiscoveryScoreWeights(typeof raw === "string" ? raw : JSON.stringify(DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS)), [raw]);
  const [local, setLocal] = useState<SeoDiscoveryScoreWeights>(server);
  useEffect(() => setLocal(server), [server]);
  const dirty = JSON.stringify(local) !== JSON.stringify(server);
  const shares = seoDiscoveryWeightShares(local);

  const save = useMutation({
    mutationFn: () => api(`/settings/${SEO_DISCOVERY_WEIGHT_SETTING_KEY}`, { method: "PUT", body: { value: JSON.stringify(local) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["settings"] }); toast("وزن‌های فاز ۲ ذخیره شد؛ فقط کشف/امتیازدهی دوبارهٔ بعدی اعمال می‌شود.", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
  });

  const patchHealth = (key: keyof SeoDiscoveryScoreWeights["seoHealth"], v: number) =>
    setLocal((w) => ({ ...w, seoHealth: { ...w.seoHealth, [key]: v } }));
  const patchSales = (key: keyof SeoDiscoveryScoreWeights["salesOpportunity"], v: number) =>
    setLocal((w) => ({ ...w, salesOpportunity: { ...w.salesOpportunity, [key]: v } }));

  const metaTip = (key: string) => {
    const m = SEO_DISCOVERY_CRITERION_META.find((x) => x.key === key);
    if (!m) return "";
    return `${m.what}\n\nچرا: ${m.why}\n\nمنبع: ${m.source}\n\nتأثیر وزن: ${m.impact}\n\nداده ناموجود: ${m.missingData}`;
  };

  return (
    <section className="glass space-y-4 rounded-3xl p-5">
      <header>
        <h3 className="text-[14px] font-black text-navy-deep">امتیاز سئو و فرصت فروش (فاز ۲)</h3>
        <p className="mt-1 text-[10.5px] font-bold leading-5 text-mist">
          وزن‌ها نسبی‌اند و بین معیارهای دارای داده نرمال می‌شوند. امتیاز ذخیره‌شده snapshot وزن را نگه می‌دارد؛ تغییر وزن توضیح نتایج قدیمی را خراب نمی‌کند تا وقتی دوباره امتیازدهی کنید.
        </p>
      </header>
      <Field label="سلامت سئو" hint={`سهم نرمال‌شده: داخلی ${faNum(Math.round((shares.seoHealth.internal ?? 0) * 100))}٪ · تکنیکال ${faNum(Math.round((shares.seoHealth.technical ?? 0) * 100))}٪ · خارجی ${faNum(Math.round((shares.seoHealth.external ?? 0) * 100))}٪ · گوگل ${faNum(Math.round((shares.seoHealth.google ?? 0) * 100))}٪`}>
        <WeightGap>
          {(["internal", "technical", "external", "google"] as const).map((k) => (
            <WeightRow key={k} label={SEO_DISCOVERY_CRITERION_META.find((m) => m.key === k)?.label ?? k} tip={metaTip(k)}
              value={local.seoHealth[k]} disabled={!canEdit} onChange={(v) => patchHealth(k, v)} />
          ))}
        </WeightGap>
      </Field>
      <Field label="فرصت فروش" hint={`سهم نرمال‌شده پس از حذف معیارهای بدون داده محاسبه می‌شود.`}>
        <WeightGap>
          {(["advertising", "commercial", "tribuneServiceGap", "needFit", "purchaseContext"] as const).map((k) => (
            <WeightRow key={k} label={SEO_DISCOVERY_CRITERION_META.find((m) => m.key === k)?.label ?? k} tip={metaTip(k)}
              value={local.salesOpportunity[k] ?? 0.25} disabled={!canEdit} onChange={(v) => patchSales(k, v)} />
          ))}
        </WeightGap>
      </Field>
      {canEdit && (
        <div className="flex justify-end">
          <button type="button" onClick={() => save.mutate()} disabled={!dirty || save.isPending} className="btn-triboon px-4 py-2 text-[12px] disabled:opacity-50">
            <Save size={14} /> ذخیره وزن‌های فاز ۲
          </button>
        </div>
      )}
    </section>
  );
}

function WeightGap({ children }: { children: ReactNode }) {
  return <div className="space-y-2">{children}</div>;
}