import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Info, RotateCcw, SlidersHorizontal } from "lucide-react";
import {
  applyOverrides,
  CRITERION_KIND_HINTS,
  DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
  DISCOVERY_GOAL_IDS,
  DISCOVERY_GOAL_HINTS,
  DISCOVERY_GOAL_LABELS,
  DISCOVERY_RANK_BY,
  DISCOVERY_RANK_LABELS,
  PROFILE_CRITERION_UI_GROUPS,
  SEO_DISCOVERY_CRITERION_META,
  discoveryGoalOverrides,
  faNum,
  mergeDiscoveryRunIntoOverrides,
  parseSeoDiscoveryScoreWeights,
  seoDiscoveryWeightShares,
  weightShares,
  type DiscoveryGoalId,
  type DiscoveryRankBy,
  type ScoringConfig,
  type ScoringOverrides,
  type ScoringProfile,
  type SeoDiscoveryScoreWeights,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { useProfiles, useScoringCatalog } from "../lib/scoring";
import { Field, HoverTip, Modal, Select } from "./ui";
import { SourceLogo } from "./SourceLogos";
import { ModelPicker } from "./ModelPicker";
import { RangeField, Switch } from "./controls";

export const emptyOverrides: ScoringOverrides = {};
export const hasOverrides = (o: ScoringOverrides) =>
  !!(Object.keys(o.weights ?? {}).length || o.disable?.length || o.extraKeywords?.length || o.extraQueries?.length || Object.keys(o.sources ?? {}).length || o.minScore != null || o.excludeDomains?.length || o.fetchSites != null || o.maxResults != null || (o.discoveryRun && Object.keys(o.discoveryRun).length > 0));

/** پروفایل فعلی + تنظیمات «فقط برای همین جست‌وجو». */
export function useEffectiveConfig(profileId: number | null, overrides: ScoringOverrides) {
  const profiles = useProfiles();
  const list = profiles.data ?? [];
  const profile = list.find((p) => p.id === profileId) ?? list.find((p) => p.isDefault) ?? list[0];
  const config = useMemo(() => (profile ? applyOverrides(profile.config, overrides) : null), [profile, overrides]);
  return { profile, config, profiles: list, loading: profiles.isPending };
}

export const COMING_SOON: readonly string[] = ["torob", "emalls"];
export const SOON_CHANNELS = [["instagram", "اینستاگرام", "پیدا کردن فروشنده‌های پیج‌محور در اینستاگرام"], ["telegram", "تلگرام", "پیدا کردن کانال‌ها و گروه‌های فروش در تلگرام"]] as const;

const SOURCE_DEFS = [
  ["ai", "جست‌وجوی هوش مصنوعی", "مدل‌های انتخابی با وب‌سرچ دنبال فروشگاه می‌گردند"],
  ["google", "گوگل", "جست‌وجوی گوگل با عبارت‌های نیاز"],
  ["torob", "ترب", "فروشگاه‌های فروشندهٔ محصول در ترب"],
  ["emalls", "ایمالز", "فروشگاه‌های فروشندهٔ محصول در ایمالز"],
  ["web", "جست‌وجوی هوشمند", "موتور Exa؛ نتایج گاهی با گوگل فرق دارد"],
  ["custom", "منبع اضافه", "سایت جست‌وجوی تنظیم‌شده توسط مدیر"],
] as const;

function seoMetaTip(key: string) {
  const m = SEO_DISCOVERY_CRITERION_META.find((x) => x.key === key);
  if (!m) return "";
  return `${m.what}\n\nمنبع: ${m.source}\n\nتأثیر: ${m.impact}\n\nمثال: ${m.why}\n\nداده ناموجود: ${m.missingData}`;
}

function CriterionRow({ c, overrides, shares, aiAvailable, off, set }: {
  c: ScoringConfig["criteria"][number];
  overrides: ScoringOverrides;
  shares: Record<string, number>;
  aiAvailable: boolean;
  off: boolean;
  set: (p: Partial<ScoringOverrides>) => void;
}) {
  const w = overrides.weights?.[c.id] ?? c.weight;
  const hint = CRITERION_KIND_HINTS[c.kind];
  return (
    <div className={off || !c.enabled ? "opacity-50" : ""}>
      <div className="mb-1 flex flex-wrap items-center gap-2 text-[11.5px] font-extrabold text-navy">
        <Switch on={c.enabled && !off} disabled={!c.enabled || c.mode === "required"} label={c.label}
          onChange={(v) => set({ disable: v ? (overrides.disable ?? []).filter((x) => x !== c.id) : [...(overrides.disable ?? []), c.id] })} />
        {c.label}
        {hint && (
          <HoverTip text={hint}>
            <button type="button" aria-label={`توضیح ${c.label}`} className="grid size-5 place-items-center rounded-full text-mist hover:text-navy"><Info size={13} /></button>
          </HoverTip>
        )}
        {c.kind === "ai" && !aiAvailable && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[9.5px] font-extrabold text-gold-deep">نیازمند مدل یا ایجنت</span>}
        <span className="ms-auto text-[10px] font-bold text-mist">{!off && c.enabled ? `${faNum(Math.round(shares[c.id] ?? 0))}٪ سهم` : c.mode === "required" ? "الزامی" : "خاموش"}</span>
      </div>
      {c.mode === "bonus" && <RangeField label={`وزن ${c.label}`} value={w} disabled={off || !c.enabled} onChange={(v) => set({ weights: { ...(overrides.weights ?? {}), [c.id]: v } })} />}
    </div>
  );
}

export function ScoringRunPanel({ profileId, onProfile, overrides, onOverrides }: {
  profileId: number | null; onProfile: (id: number) => void; overrides: ScoringOverrides; onOverrides: (o: ScoringOverrides) => void;
}) {
  const { profile, config, profiles } = useEffectiveConfig(profileId, overrides);
  const can = useCan();
  const catalog = useScoringCatalog().data;
  const aiAvailable = catalog?.aiAvailable ?? false;
  const available = catalog?.sourcesAvailable ?? { torob: true, emalls: true, google: true, web: true, custom: true, ai: true };
  const qc = useQueryClient();
  const { toast } = useApp();
  const [open, setOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [saveNameDraft, setSaveNameDraft] = useState("");
  const base = profile?.config;
  const shares = useMemo(() => (config ? weightShares(config) : {}), [config]);
  const dirty = hasOverrides(overrides);
  const currentGoal = overrides.discoveryRun?.goal ?? config?.discoveryRun?.goal ?? "balanced";
  const rankBy: DiscoveryRankBy = overrides.discoveryRun?.rankBy ?? config?.discoveryRun?.rankBy ?? "need_match";
  const seoLocal: SeoDiscoveryScoreWeights = useMemo(() => {
    const raw = overrides.discoveryRun?.seoDiscoveryWeights ?? config?.discoveryRun?.seoDiscoveryWeights;
    return raw ? parseSeoDiscoveryScoreWeights(JSON.stringify(raw)) : DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS;
  }, [overrides.discoveryRun?.seoDiscoveryWeights, config?.discoveryRun?.seoDiscoveryWeights]);
  const seoShares = seoDiscoveryWeightShares(seoLocal);
  const disabledSeo = new Set(overrides.discoveryRun?.disableSeoDiscovery ?? config?.discoveryRun?.disableSeoDiscovery ?? []);
  const nameRef = useRef<HTMLInputElement>(null);

  const set = (p: Partial<ScoringOverrides>) => {
    if (!base) return;
    const next: ScoringOverrides = { ...overrides, ...p };
    if (p.discoveryRun) next.discoveryRun = { ...overrides.discoveryRun, ...p.discoveryRun };
    const w = Object.fromEntries(Object.entries(next.weights ?? {}).filter(([id, v]) => base.criteria.find((c) => c.id === id)?.weight !== v));
    next.weights = Object.keys(w).length ? w : undefined;
    const dis = (next.disable ?? []).filter((id) => base.criteria.find((c) => c.id === id)?.enabled);
    next.disable = dis.length ? dis : undefined;
    const src = Object.fromEntries(Object.entries(next.sources ?? {}).filter(([k, v]) => JSON.stringify((base.sources as unknown as Record<string, unknown>)[k]) !== JSON.stringify(v)));
    next.sources = Object.keys(src).length ? src : undefined;
    if (next.minScore === base.minScore) next.minScore = undefined;
    if (next.fetchSites === base.fetchSites) next.fetchSites = undefined;
    onOverrides(Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as ScoringOverrides);
  };

  const pickGoal = (goal: DiscoveryGoalId) => {
    if (!base) return;
    if (goal === "custom") {
      onOverrides(mergeDiscoveryRunIntoOverrides(overrides, { goal: "custom" }));
      return;
    }
    onOverrides(discoveryGoalOverrides(goal, base));
  };

  const patchSeoWeight = (group: "seoHealth" | "salesOpportunity", key: string, v: number) => {
    const next = { ...seoLocal, [group]: { ...seoLocal[group], [key]: v } };
    set(mergeDiscoveryRunIntoOverrides(overrides, { seoDiscoveryWeights: next, goal: currentGoal === "balanced" ? "custom" : currentGoal }));
  };

  const toggleSeoKey = (key: string, on: boolean) => {
    const cur = [...(overrides.discoveryRun?.disableSeoDiscovery ?? [])];
    const next = on ? cur.filter((k) => k !== key) : [...new Set([...cur, key])];
    set(mergeDiscoveryRunIntoOverrides(overrides, { disableSeoDiscovery: next.length ? next : undefined, goal: currentGoal === "balanced" ? "custom" : currentGoal }));
  };

  const saveAs = useMutation({
    mutationFn: () => api<ScoringProfile>("/scoring/profiles", { method: "POST", body: { name: saveNameDraft.trim(), config: config as ScoringConfig } }),
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: ["scoring", "profiles"] }); onProfile(p.id); onOverrides(emptyOverrides); setSaveNameDraft(""); setOpen(false); toast("به‌عنوان پروفایل جدید ذخیره شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
  });

  if (!profile || !base || !config) return null;
  const src = config.sources;
  const groupedIds = new Set(PROFILE_CRITERION_UI_GROUPS.flatMap((g) => base.criteria.filter((c) => g.kinds.includes(c.kind)).map((c) => c.id)));
  const otherCriteria = base.criteria.filter((c) => !groupedIds.has(c.id));

  return (
    <>
      <HoverTip align="end" text={`امتیازدهی: ${DISCOVERY_GOAL_LABELS[currentGoal as DiscoveryGoalId] ?? profile.name}${dirty ? " · فقط این کشف" : ""}`}>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-label="امتیازدهی این جست‌وجو"
          className={`relative grid size-9 place-items-center rounded-full transition ${dirty ? "bg-mint/10 text-mint-deep" : "bg-surface text-mist hover:bg-vio hover:text-ink"}`}>
          <SlidersHorizontal size={15} />
          {dirty && <span aria-hidden className="absolute -end-0.5 -top-0.5 size-2.5 rounded-full bg-mint ring-2 ring-panel" />}
        </button>
      </HoverTip>

      <Modal open={open} onClose={() => setOpen(false)} wide label="سفارشی‌سازی امتیازدهی">
        <h3 className="text-[16px] font-black text-navy-deep">سفارشی‌سازی امتیازدهی</h3>
        <p className="mt-1 text-[11px] font-bold leading-5 text-mist">تغییرها برای همین کشف اعمال می‌شود و در snapshot همان اجرا ذخیره می‌گردد؛ پروفایل عمومی فقط با «ذخیره پروفایل» عوض می‌شود.</p>

        <section className="mt-4 space-y-2">
          <h4 className="text-[12.5px] font-black text-navy-deep">هدف کشف</h4>
          <div className="flex flex-wrap gap-2">
            {DISCOVERY_GOAL_IDS.map((g) => (
              <HoverTip key={g} text={DISCOVERY_GOAL_HINTS[g]}>
                <button type="button" onClick={() => pickGoal(g)}
                  className={`max-w-full rounded-2xl border px-3 py-2 text-start text-[10.5px] font-extrabold leading-5 transition sm:max-w-[48%] ${currentGoal === g ? "border-vio bg-vio/10 text-navy-deep" : "border-navy/10 text-mist hover:border-navy/20 hover:text-navy"}`}>
                  {DISCOVERY_GOAL_LABELS[g]}
                </button>
              </HoverTip>
            ))}
          </div>
        </section>

        <section className="mt-4 rounded-2xl border border-navy/8 bg-surface/40 p-3">
          <h4 className="text-[12px] font-black text-navy-deep">اولویت مرتب‌سازی نتایج</h4>
          <p className="mt-0.5 text-[10px] font-bold text-mist">فقط ترتیب نمایش را عوض می‌کند؛ برای تغییر امتیاز، وزن معیارها را تنظیم کنید یا امتیازدهی دوباره بزنید.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {DISCOVERY_RANK_BY.map((k) => (
              <button key={k} type="button" onClick={() => set(mergeDiscoveryRunIntoOverrides(overrides, { rankBy: k, goal: currentGoal === "balanced" ? overrides.discoveryRun?.goal : currentGoal }))}
                className={`rounded-full px-3 py-1.5 text-[10.5px] font-extrabold transition ${rankBy === k ? "bg-vio text-ink" : "bg-panel text-mist hover:text-navy"}`}>
                {DISCOVERY_RANK_LABELS[k]}
              </button>
            ))}
          </div>
        </section>

        <form onSubmit={(e) => e.preventDefault()} className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11.5px] font-extrabold text-mist">پایه</span>
          <div className="w-44">
            <Select pill value={dirty ? "custom" : String(profile.id)} onChange={(v) => { if (v === "custom") return; onProfile(Number(v)); onOverrides(emptyOverrides); }} ariaLabel="پروفایل امتیازدهی"
              options={[...(dirty ? [{ value: "custom", label: "تنظیم موقت این کشف" }] : []), ...profiles.map((p) => ({ value: String(p.id), label: p.isDefault ? `${p.name} (پیش‌فرض)` : p.name }))]} />
          </div>
          {dirty && (
            <HoverTip align="end" text="حذف تغییرهای موقت">
              <button type="button" onClick={() => onOverrides(emptyOverrides)} aria-label="بازگشت به پروفایل" className="grid size-8 shrink-0 place-items-center rounded-full text-rose-soft transition hover:bg-rose-soft/10"><RotateCcw size={14} /></button>
            </HoverTip>
          )}
          {can("discovery.configure") && dirty && (
            <>
              <input ref={nameRef} value={saveNameDraft} onChange={(e) => setSaveNameDraft(e.target.value)} aria-label="نام پروفایل جدید" placeholder="نام برای ذخیرهٔ دائمی…" maxLength={60}
                className="field min-w-[120px] flex-1 rounded-full! py-2! text-[12px]" />
              <button type="button" disabled={saveAs.isPending || saveNameDraft.trim().length < 2} onClick={() => saveAs.mutate()} className="shrink-0 rounded-full border border-navy/15 px-3 py-2 text-[11px] font-extrabold text-navy hover:bg-surface disabled:opacity-50">{saveAs.isPending ? "…" : "ذخیره پروفایل"}</button>
            </>
          )}
        </form>

        <div className="mt-4 max-h-[min(52vh,28rem)] space-y-5 overflow-x-hidden overflow-y-auto overscroll-contain border-t border-navy/8 pt-4 pe-1">
          {PROFILE_CRITERION_UI_GROUPS.map((grp) => {
            const rows = base.criteria.filter((c) => grp.kinds.includes(c.kind));
            if (!rows.length) return null;
            return (
              <div key={grp.id} className="space-y-3">
                <h4 className="text-[12px] font-black text-navy-deep">{grp.label}</h4>
                {rows.map((c) => (
                  <CriterionRow key={c.id} c={c} overrides={overrides} shares={shares} aiAvailable={aiAvailable} off={!!overrides.disable?.includes(c.id)} set={set} />
                ))}
              </div>
            );
          })}
          {otherCriteria.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-[12px] font-black text-navy-deep">سایر معیارها</h4>
              {otherCriteria.map((c) => (
                <CriterionRow key={c.id} c={c} overrides={overrides} shares={shares} aiAvailable={aiAvailable} off={!!overrides.disable?.includes(c.id)} set={set} />
              ))}
            </div>
          )}

          <div className="space-y-3 border-t border-navy/8 pt-4">
            <div>
              <h4 className="text-[12px] font-black text-navy-deep">سلامت سئو و فرصت فروش (فاز ۲)</h4>
              <p className="mt-0.5 text-[10px] font-bold leading-5 text-mist">جدا از امتیاز تطابق نیاز؛ فقط روی کاندیدهای دارای تحلیل تکمیلی. غیرفعال = واقعاً خارج از میانگین.</p>
            </div>
            {(["internal", "technical", "external", "google"] as const).map((k) => {
              const meta = SEO_DISCOVERY_CRITERION_META.find((m) => m.key === k)!;
              const off = disabledSeo.has(k);
              return (
                <div key={k} className={off ? "opacity-50" : ""}>
                  <div className="mb-1 flex items-center gap-2 text-[11px] font-extrabold text-navy">
                    <Switch on={!off} label={meta.label} onChange={(v) => toggleSeoKey(k, v)} />
                    <HoverTip text={seoMetaTip(k)}><Info size={12} className="text-mist" /></HoverTip>
                    <span className="ms-auto text-[10px] text-mist">{off ? "خاموش" : `${faNum(Math.round((seoShares.seoHealth[k] ?? 0) * 100))}٪`}</span>
                  </div>
                  {!off && <RangeField label={meta.label} value={Math.round(seoLocal.seoHealth[k] * 100)} min={5} max={50} step={5} onChange={(v) => patchSeoWeight("seoHealth", k, v / 100)} />}
                </div>
              );
            })}
            {(["needFit", "commercial", "tribuneServiceGap", "purchaseContext"] as const).map((k) => {
              const meta = SEO_DISCOVERY_CRITERION_META.find((m) => m.key === k)!;
              const off = disabledSeo.has(k);
              return (
                <div key={k} className={off ? "opacity-50" : ""}>
                  <div className="mb-1 flex items-center gap-2 text-[11px] font-extrabold text-navy">
                    <Switch on={!off} label={meta.label} onChange={(v) => toggleSeoKey(k, v)} />
                    <HoverTip text={seoMetaTip(k)}><Info size={12} className="text-mist" /></HoverTip>
                    <span className="ms-auto text-[10px] text-mist">{off ? "خاموش" : `${faNum(Math.round((seoShares.salesOpportunity[k] ?? 0) * 100))}٪`}</span>
                  </div>
                  {!off && <RangeField label={meta.label} value={Math.round(seoLocal.salesOpportunity[k] * 100)} min={5} max={50} step={5} onChange={(v) => patchSeoWeight("salesOpportunity", k, v / 100)} />}
                </div>
              );
            })}
          </div>

          <button type="button" onClick={() => setAdvancedOpen((o) => !o)} className="flex w-full items-center justify-between rounded-2xl border border-navy/10 bg-panel/50 px-3 py-2.5 text-[11.5px] font-extrabold text-navy-deep">
            تنظیمات پیشرفته (منابع، فیلترها، خواندن سایت)
            <ChevronDown size={16} className={`transition ${advancedOpen ? "rotate-180" : ""}`} />
          </button>
          {advancedOpen && (
            <div className="space-y-4 rounded-2xl border border-navy/8 p-3">
              <div>
                <h5 className="mb-2 text-[11.5px] font-extrabold text-navy">کاندیدها از کجا پیدا شوند؟</h5>
                <div className="flex flex-wrap gap-1.5">
                  {SOURCE_DEFS.filter(([k]) => available[k] || COMING_SOON.includes(k)).map(([k, label, tip]) => {
                    const soon = COMING_SOON.includes(k);
                    return (
                      <button key={k} type="button" aria-pressed={!soon && !!src[k as keyof typeof src]} disabled={soon} title={soon ? `${label}: به‌زودی` : tip}
                        onClick={() => set({ sources: { ...(overrides.sources ?? {}), [k]: !src[k as keyof typeof src] } })}
                        className={`inline-flex items-center gap-1.5 rounded-full border py-1 pe-3 text-[11px] font-extrabold transition ${["google", "torob", "emalls", "ai"].includes(k) ? "ps-1.5" : "ps-3"} ${soon ? "cursor-not-allowed border-dashed border-navy/15 text-mist/70" : src[k as keyof typeof src] ? "border-vio bg-vio text-ink" : "border-navy/12 text-mist hover:text-navy"}`}>
                        <SourceLogo source={k} size={18} />{label}
                        {soon && <span className="rounded-full bg-gold/15 px-1.5 py-0.5 text-[9px] font-extrabold text-gold-deep">به‌زودی</span>}
                      </button>
                    );
                  })}
                </div>
                {src.ai && available.ai && (
                  <div className="mt-3 rounded-2xl border border-vio/20 bg-vio/5 p-3">
                    <h5 className="mb-2 text-[11.5px] font-extrabold text-navy">مدل‌های جست‌وجو</h5>
                    <ModelPicker value={src.aiModels} onChange={(m) => set({ sources: { ...(overrides.sources ?? {}), aiModels: m } })} />
                  </div>
                )}
              </div>
              <Field label="حداقل امتیاز برای نمایش" hint="صفر = همه. روی انتخاب کاندید برای تحلیل سنگین اثر مستقیم ندارد.">
                <RangeField label="حداقل امتیاز" value={overrides.minScore ?? base.minScore} onChange={(v) => set({ minScore: v })} />
              </Field>
              <div>
                <div className="flex items-center justify-between gap-3 text-[12px] font-extrabold text-navy">
                  خواندن صفحهٔ اصلی سایت‌ها
                  <Switch on={config.fetchSites} label="خواندن سایت‌ها" onChange={(v) => set({ fetchSites: v })} />
                </div>
                <p className="mt-1 text-[10.5px] font-bold text-mist">روشن = دقیق‌تر و کندتر؛ معیارهای متن سایت و هوشمند از آن بهره می‌برند.</p>
              </div>
            </div>
          )}
        </div>

        <div className="sticky -bottom-5 -mx-5 mt-5 border-t border-navy/8 bg-panel px-5 pb-1 pt-3 sm:-bottom-6 sm:-mx-6 sm:px-6">
          <button type="button" onClick={() => setOpen(false)} className="btn-triboon w-full justify-center py-3 text-[13px]">{dirty ? "تأیید برای همین کشف" : "بستن"}</button>
        </div>
      </Modal>
    </>
  );
}