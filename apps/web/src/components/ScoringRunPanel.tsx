import { useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, Handshake, Info, Scale, ShoppingBag, SlidersHorizontal, Sparkles, Store, X } from "lucide-react";
import {
  applyOverrides,
  CRITERION_KIND_HINTS,
  DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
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

const overridesEqual = (a: ScoringOverrides, b: ScoringOverrides) => JSON.stringify(a) === JSON.stringify(b);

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

const MAIN_GOALS: Exclude<DiscoveryGoalId, "custom">[] = ["balanced", "best_supplier", "sales_opportunity", "cooperation_history"];
const GOAL_CARD_COPY: Record<Exclude<DiscoveryGoalId, "custom">, { title: string; line: string }> = {
  balanced: { title: "کشف متعادل", line: "تعادل بین تطابق نیاز و فرصت فروش" },
  best_supplier: { title: "بهترین تأمین‌کننده", line: "سابقهٔ تماس، توافق و تطابق محصول" },
  sales_opportunity: { title: "بهترین فرصت فروش خدمات تریبون", line: "تحلیل تکمیلی و امتیاز فروش در اولویت" },
  cooperation_history: { title: "مشتریان دارای سابقه همکاری", line: "تأمین‌کنندگانی که قبلاً پاسخگو بوده‌اند" },
};
const GOAL_ICON: Record<Exclude<DiscoveryGoalId, "custom">, typeof Scale> = {
  balanced: Scale, best_supplier: Store, sales_opportunity: ShoppingBag, cooperation_history: Handshake,
};
const GOAL_SUGGESTED_RANK: Record<Exclude<DiscoveryGoalId, "custom">, DiscoveryRankBy> = {
  balanced: "balanced", best_supplier: "need_match", sales_opportunity: "sales_opportunity", cooperation_history: "need_match",
};
const NEED_GROUP_IDS = new Set(["need_fit", "google_perf", "cooperation_history"]);
const SALES_GROUP_IDS = new Set(["commercial"]);

/** عناوین ساده در همین مودال؛ کلیدها و منطق امتیازدهی عوض نمی‌شود */
const SEO_UI_LABELS: Partial<Record<string, string>> = {
  commercial: "نشانهٔ فروش و همکاری",
  tribuneServiceGap: "فرصت پیشنهاد خدمات تریبون",
};

function seoDisplayLabel(key: string) {
  return SEO_UI_LABELS[key] ?? SEO_DISCOVERY_CRITERION_META.find((m) => m.key === key)?.label ?? key;
}

const SECTION_CLOSED = { need: false, seo: false, sales: false, advanced: false };

function CollapsibleBlock({ id, title, subtitle, open, onToggle, children }: {
  id: string; title: string; subtitle?: string; open: boolean; onToggle: () => void; children: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-navy/10 bg-panel/40">
      <button type="button" id={`${id}-btn`} aria-expanded={open} aria-controls={`${id}-panel`} onClick={onToggle}
        className="flex w-full items-start gap-3 rounded-2xl px-3.5 py-3 text-start transition hover:bg-surface/60 sm:px-4">
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-black text-navy-deep">{title}</span>
          {subtitle && <span className="mt-0.5 block text-[10.5px] font-bold leading-5 text-mist">{subtitle}</span>}
        </span>
        <ChevronDown size={18} className={`mt-0.5 shrink-0 text-mist transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={`${id}-panel`} role="region" aria-labelledby={`${id}-btn`} className="space-y-4 border-t border-navy/8 px-3.5 pb-4 pt-3 sm:px-4">{children}</div>
      )}
    </div>
  );
}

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
      <div className="flex items-start gap-2.5">
        <Switch on={c.enabled && !off} disabled={!c.enabled || c.mode === "required"} label={c.label}
          onChange={(v) => set({ disable: v ? (overrides.disable ?? []).filter((x) => x !== c.id) : [...(overrides.disable ?? []), c.id] })} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-extrabold leading-5 text-navy">
            <span className="min-w-0 break-words">{c.label}</span>
            {hint && (
              <HoverTip text={hint}>
                <button type="button" aria-label={`توضیح ${c.label}`} className="grid size-5 shrink-0 place-items-center rounded-full text-mist hover:text-navy"><Info size={13} /></button>
              </HoverTip>
            )}
            {c.kind === "ai" && !aiAvailable && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[9.5px] font-extrabold text-gold-deep">نیازمند مدل یا ایجنت</span>}
            <span className="ms-auto shrink-0 text-end text-[10px] font-bold leading-4 text-mist">
              {!off && c.enabled && c.mode === "bonus" ? (
                <>{faNum(w)} <span className="text-mist/80">وزن</span> · {faNum(Math.round(shares[c.id] ?? 0))}٪ <span className="text-mist/80">سهم</span></>
              ) : !off && c.enabled ? `${faNum(Math.round(shares[c.id] ?? 0))}٪ سهم` : c.mode === "required" ? "الزامی" : "خاموش"}
            </span>
          </div>
          {c.mode === "bonus" && (
            <div className="mt-2">
              <RangeField label={`وزن ${c.label}`} value={w} disabled={off || !c.enabled} onChange={(v) => set({ weights: { ...(overrides.weights ?? {}), [c.id]: v } })} />
              {!off && c.enabled && <p className="mt-0.5 text-[9.5px] font-bold text-mist/90">عدد اسلایدر = وزن معیار؛ درصد = سهم از کل معیارهای فعال در امتیاز.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SeoCriterionRow({ metaKey, group, seoLocal, seoShares, disabledSeo, patchSeoWeight, toggleSeoKey }: {
  metaKey: string; group: "seoHealth" | "salesOpportunity"; seoLocal: SeoDiscoveryScoreWeights;
  seoShares: ReturnType<typeof seoDiscoveryWeightShares>; disabledSeo: Set<string>;
  patchSeoWeight: (g: "seoHealth" | "salesOpportunity", key: string, v: number) => void; toggleSeoKey: (key: string, on: boolean) => void;
}) {
  const label = seoDisplayLabel(metaKey);
  const off = disabledSeo.has(metaKey);
  const share = group === "seoHealth" ? seoShares.seoHealth[metaKey as keyof typeof seoShares.seoHealth] : seoShares.salesOpportunity[metaKey as keyof typeof seoShares.salesOpportunity];
  const raw = group === "seoHealth" ? seoLocal.seoHealth[metaKey as keyof typeof seoLocal.seoHealth] : seoLocal.salesOpportunity[metaKey as keyof typeof seoLocal.salesOpportunity];
  const weightPts = Math.round(raw * 100);
  return (
    <div className={off ? "opacity-50" : ""}>
      <div className="flex items-start gap-2.5">
        <Switch on={!off} label={label} onChange={(v) => toggleSeoKey(metaKey, v)} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-extrabold leading-5 text-navy">
            <span className="min-w-0 break-words">{label}</span>
            <HoverTip text={seoMetaTip(metaKey)}>
              <button type="button" aria-label={`توضیح ${label}`} className="grid size-5 shrink-0 place-items-center rounded-full text-mist hover:text-navy"><Info size={12} /></button>
            </HoverTip>
            <span className="ms-auto shrink-0 text-end text-[10px] font-bold leading-4 text-mist">
              {off ? "خاموش" : <>{faNum(weightPts)} <span className="text-mist/80">وزن</span> · {faNum(Math.round((share ?? 0) * 100))}٪ <span className="text-mist/80">سهم</span></>}
            </span>
          </div>
          {!off && (
            <div className="mt-2">
              <RangeField label={label} value={weightPts} min={5} max={50} step={5} onChange={(v) => patchSeoWeight(group, metaKey, v / 100)} />
              <p className="mt-0.5 text-[9.5px] font-bold text-mist/90">عدد اسلایدر = وزن در میانگین این گروه؛ درصد = سهم از معیارهای فعال همان گروه.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ScoringRunPanel({ profileId, onProfile, overrides, onOverrides, requestTitle }: {
  profileId: number | null; onProfile: (id: number) => void; overrides: ScoringOverrides; onOverrides: (o: ScoringOverrides) => void; requestTitle?: string | null;
}) {
  const { profile, profiles } = useEffectiveConfig(profileId, overrides);
  const can = useCan();
  const catalog = useScoringCatalog().data;
  const aiAvailable = catalog?.aiAvailable ?? false;
  const available = catalog?.sourcesAvailable ?? { torob: true, emalls: true, google: true, web: true, custom: true, ai: true };
  const qc = useQueryClient();
  const { toast } = useApp();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ScoringOverrides>(overrides);
  const baselineRef = useRef(overrides);
  const [sectionOpen, setSectionOpen] = useState(SECTION_CLOSED);
  const [saveNameDraft, setSaveNameDraft] = useState("");
  const [savePanelOpen, setSavePanelOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const base = profile?.config;
  const draftConfig = useMemo(() => (base ? applyOverrides(base, draft) : null), [base, draft]);
  const shares = useMemo(() => (draftConfig ? weightShares(draftConfig) : {}), [draftConfig]);
  const appliedDirty = hasOverrides(overrides);
  const sessionDirty = !overridesEqual(draft, baselineRef.current);
  const currentGoal = draft.discoveryRun?.goal ?? draftConfig?.discoveryRun?.goal ?? "balanced";
  const rankBy: DiscoveryRankBy = draft.discoveryRun?.rankBy ?? draftConfig?.discoveryRun?.rankBy ?? "need_match";
  const seoLocal: SeoDiscoveryScoreWeights = useMemo(() => {
    const raw = draft.discoveryRun?.seoDiscoveryWeights ?? draftConfig?.discoveryRun?.seoDiscoveryWeights;
    return raw ? parseSeoDiscoveryScoreWeights(JSON.stringify(raw)) : DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS;
  }, [draft.discoveryRun?.seoDiscoveryWeights, draftConfig?.discoveryRun?.seoDiscoveryWeights]);
  const seoShares = seoDiscoveryWeightShares(seoLocal);
  const disabledSeo = new Set(draft.discoveryRun?.disableSeoDiscovery ?? draftConfig?.discoveryRun?.disableSeoDiscovery ?? []);

  const openModal = () => { baselineRef.current = overrides; setDraft(overrides); setSectionOpen(SECTION_CLOSED); setSavePanelOpen(false); setOpen(true); };
  const cancelModal = () => { setDraft(baselineRef.current); setOpen(false); };
  const confirmModal = () => { onOverrides(draft); baselineRef.current = draft; setOpen(false); };
  const markCustom = (g: DiscoveryGoalId) => (g === "balanced" ? "custom" : g);

  const patchDraft = (p: Partial<ScoringOverrides>) => {
    if (!base) return;
    const next: ScoringOverrides = { ...draft, ...p };
    if (p.discoveryRun) next.discoveryRun = { ...draft.discoveryRun, ...p.discoveryRun };
    const w = Object.fromEntries(Object.entries(next.weights ?? {}).filter(([id, v]) => base.criteria.find((c) => c.id === id)?.weight !== v));
    next.weights = Object.keys(w).length ? w : undefined;
    const dis = (next.disable ?? []).filter((id) => base.criteria.find((c) => c.id === id)?.enabled);
    next.disable = dis.length ? dis : undefined;
    const src = Object.fromEntries(Object.entries(next.sources ?? {}).filter(([k, v]) => JSON.stringify((base.sources as unknown as Record<string, unknown>)[k]) !== JSON.stringify(v)));
    next.sources = Object.keys(src).length ? src : undefined;
    if (next.minScore === base.minScore) next.minScore = undefined;
    if (next.fetchSites === base.fetchSites) next.fetchSites = undefined;
    setDraft(Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as ScoringOverrides);
  };

  const pickGoal = (goal: Exclude<DiscoveryGoalId, "custom">) => { if (base) setDraft(discoveryGoalOverrides(goal, base)); };
  const patchSeoWeight = (group: "seoHealth" | "salesOpportunity", key: string, v: number) => {
    const next = { ...seoLocal, [group]: { ...seoLocal[group], [key]: v } };
    patchDraft(mergeDiscoveryRunIntoOverrides(draft, { seoDiscoveryWeights: next, goal: markCustom(currentGoal) }));
  };
  const toggleSeoKey = (key: string, on: boolean) => {
    const cur = [...(draft.discoveryRun?.disableSeoDiscovery ?? [])];
    const next = on ? cur.filter((k) => k !== key) : [...new Set([...cur, key])];
    patchDraft(mergeDiscoveryRunIntoOverrides(draft, { disableSeoDiscovery: next.length ? next : undefined, goal: markCustom(currentGoal) }));
  };

  const saveAs = useMutation({
    mutationFn: () => api<ScoringProfile>("/scoring/profiles", { method: "POST", body: { name: saveNameDraft.trim(), config: draftConfig as ScoringConfig } }),
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: ["scoring", "profiles"] }); onProfile(p.id); onOverrides(emptyOverrides); setSaveNameDraft(""); setSavePanelOpen(false); setOpen(false); toast("به‌عنوان پروفایل جدید ذخیره شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
  });

  if (!profile || !base || !draftConfig) return null;
  const src = draftConfig.sources;
  const groupedIds = new Set(PROFILE_CRITERION_UI_GROUPS.flatMap((g) => base.criteria.filter((c) => g.kinds.includes(c.kind)).map((c) => c.id)));
  const otherCriteria = base.criteria.filter((c) => !groupedIds.has(c.id));
  const goalLabel = DISCOVERY_GOAL_LABELS[currentGoal as DiscoveryGoalId] ?? DISCOVERY_GOAL_LABELS.balanced;
  const isPresetGoal = MAIN_GOALS.includes(currentGoal as Exclude<DiscoveryGoalId, "custom">);
  const suggestedRank = isPresetGoal ? GOAL_SUGGESTED_RANK[currentGoal as Exclude<DiscoveryGoalId, "custom">] : "balanced";
  /** فقط وقتی کاربر صریحاً rankBy را در overrides گذاشته و با پیشنهاد هدف جور نیست */
  const rankCustomized = isPresetGoal && draft.discoveryRun?.rankBy != null && rankBy !== suggestedRank;
  const triggerGoal = overrides.discoveryRun?.goal ?? profile.config.discoveryRun?.goal ?? "balanced";
  let activeCriteriaCount = base.criteria.filter((c) => c.enabled && !(draft.disable ?? []).includes(c.id)).length + (SEO_DISCOVERY_CRITERION_META.length - disabledSeo.size);
  const renderProfileGroups = (ids: Set<string>) => PROFILE_CRITERION_UI_GROUPS.filter((g) => ids.has(g.id)).map((grp) => {
    const rows = base.criteria.filter((c) => grp.kinds.includes(c.kind));
    if (!rows.length) return null;
    return (
      <div key={grp.id} className="space-y-3">
        <p className="text-[11px] font-extrabold text-mist">{grp.label}</p>
        {rows.map((c) => <CriterionRow key={c.id} c={c} overrides={draft} shares={shares} aiAvailable={aiAvailable} off={!!draft.disable?.includes(c.id)} set={patchDraft} />)}
      </div>
    );
  });

  return (
    <>
      <HoverTip align="end" text={`امتیازدهی: ${DISCOVERY_GOAL_LABELS[triggerGoal as DiscoveryGoalId] ?? profile.name}${appliedDirty ? " · فقط این کشف" : ""}`}>
        <button type="button" onClick={() => (open ? cancelModal() : openModal())} aria-haspopup="dialog" aria-expanded={open} aria-label="امتیازدهی این جست‌وجو"
          className={`relative grid size-9 place-items-center rounded-full transition ${appliedDirty ? "bg-mint/10 text-mint-deep" : "bg-surface text-mist hover:bg-vio hover:text-ink"}`}>
          <SlidersHorizontal size={15} />
          {appliedDirty && <span aria-hidden className="absolute -end-0.5 -top-0.5 size-2.5 rounded-full bg-mint ring-2 ring-panel" />}
        </button>
      </HoverTip>

      <Modal open={open} onClose={cancelModal} wide fixedChrome label="سفارشی‌سازی امتیازدهی">
        <header className="shrink-0 border-b border-navy/8 px-4 pb-3 pt-4 sm:px-5 sm:pt-5">
          <div className="relative flex items-start gap-3 pe-10">
            <div className="grid size-10 shrink-0 place-items-center rounded-2xl bg-vio/12 text-navy-deep"><Sparkles size={18} /></div>
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] font-black leading-6 text-navy-deep sm:text-[16px]">سفارشی‌سازی امتیازدهی</h3>
              <p className="mt-1 text-[11px] font-bold leading-5 text-mist">
                {requestTitle ? <>برای نیاز <span className="text-navy-deep">«{requestTitle}»</span> — تنظیمات فقط روی همین اجرای کشف اعمال می‌شود.</> : <>تنظیمات فقط روی همین اجرای کشف اعمال می‌شود؛ پروفایل عمومی با «ذخیرهٔ پروفایل» عوض می‌شود.</>}
              </p>
            </div>
            <button type="button" onClick={cancelModal} aria-label="انصراف و بستن" className="absolute left-0 top-0 grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:bg-navy/10 hover:text-navy"><X size={16} /></button>
          </div>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          <section aria-labelledby="discovery-goal-heading">
            <h4 id="discovery-goal-heading" className="text-[12.5px] font-black text-navy-deep">هدف کشف</h4>
            <p className="mt-0.5 text-[10.5px] font-bold leading-5 text-mist">پیش‌تنظیم وزن‌ها و ترتیب پیشنهادی؛ جزئیات در بخش‌های بعدی.</p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {MAIN_GOALS.map((g) => {
                const Icon = GOAL_ICON[g];
                const isSelected = currentGoal === g;
                return (
                  <HoverTip key={g} text={DISCOVERY_GOAL_HINTS[g]}>
                    <button type="button" onClick={() => pickGoal(g)} aria-pressed={isSelected}
                      className={`flex min-h-[5.75rem] w-full flex-col rounded-2xl border-2 p-3.5 text-start transition sm:p-4 ${isSelected ? "border-vio bg-vio/10 shadow-sm ring-1 ring-vio/25" : "border-navy/10 bg-surface/30 hover:border-navy/18 hover:bg-surface/50"}`}>
                      <span className="flex w-full items-start gap-3">
                        <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${isSelected ? "bg-vio/20 text-navy-deep" : "bg-navy/6 text-mist"}`}><Icon size={20} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12px] font-black leading-5 text-navy-deep">{GOAL_CARD_COPY[g].title}</span>
                          <span className="mt-1 block text-[10.5px] font-bold leading-5 text-mist">{GOAL_CARD_COPY[g].line}</span>
                        </span>
                        {isSelected && <CheckCircle2 size={20} className="shrink-0 text-mint-deep" aria-hidden />}
                      </span>
                    </button>
                  </HoverTip>
                );
              })}
            </div>
            {currentGoal === "custom" && <p className="mt-2 flex items-center gap-2 rounded-xl bg-gold/10 px-3 py-2 text-[10.5px] font-extrabold text-gold-deep"><SlidersHorizontal size={14} /> {DISCOVERY_GOAL_LABELS.custom}</p>}
          </section>

          <section className="mt-5 rounded-2xl border border-navy/10 bg-surface/35 p-3.5 sm:p-4" aria-labelledby="rank-heading">
            <div className="flex flex-wrap items-center gap-2">
              <h4 id="rank-heading" className="text-[12.5px] font-black text-navy-deep">اولویت مرتب‌سازی نتایج</h4>
              {rankCustomized && <span className="rounded-full bg-gold/12 px-2 py-0.5 text-[9.5px] font-extrabold text-gold-deep">مرتب‌سازی سفارشی</span>}
            </div>
            <p className="mt-1 text-[10.5px] font-bold leading-5 text-mist">فقط ترتیب نمایش در فهرست؛ برای امتیاز، معیارهای بازشوندهٔ پایین را ببینید.</p>
            {isPresetGoal && !rankCustomized && <p className="mt-1 text-[10px] font-bold text-mist/90">پیشنهاد این هدف: {DISCOVERY_RANK_LABELS[suggestedRank]}</p>}
            {isPresetGoal && rankCustomized && <p className="mt-1 text-[10px] font-bold text-gold-deep/90">ترتیب نمایش با پیشنهاد هدف «{GOAL_CARD_COPY[currentGoal as Exclude<DiscoveryGoalId, "custom">].title}» ({DISCOVERY_RANK_LABELS[suggestedRank]}) فرق دارد.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {DISCOVERY_RANK_BY.map((k) => (
                <button key={k} type="button" aria-pressed={rankBy === k}
                  onClick={() => patchDraft(mergeDiscoveryRunIntoOverrides(draft, { rankBy: k, goal: currentGoal === "balanced" ? draft.discoveryRun?.goal : currentGoal }))}
                  className={`rounded-full px-3.5 py-2 text-[10.5px] font-extrabold transition ${rankBy === k ? "bg-vio text-ink shadow-sm" : "bg-panel text-mist hover:text-navy"}`}>{DISCOVERY_RANK_LABELS[k]}</button>
              ))}
            </div>
          </section>

          <aside className="mt-4 rounded-2xl border border-mint/25 bg-mint/5 p-3 sm:p-3.5" aria-label="خلاصهٔ تنظیمات">
            <p className="text-[10px] font-extrabold text-mint-deep">خلاصهٔ انتخاب شما</p>
            <ul className="mt-1.5 space-y-1 text-[11px] font-bold leading-5 text-navy">
              <li><span className="text-mist">هدف:</span> {goalLabel}{currentGoal === "custom" ? " (دستی)" : ""}</li>
              <li><span className="text-mist">مرتب‌سازی:</span> {DISCOVERY_RANK_LABELS[rankBy]}{rankCustomized ? " (سفارشی)" : ""}</li>
              <li><span className="text-mist">معیارهای فعال:</span> {faNum(activeCriteriaCount)}</li>
              <li className="text-[10.5px] text-mist">فقط همین اجرای کشف{requestTitle ? ` · ${requestTitle}` : ""}</li>
              {sessionDirty && <li className="text-mint-deep">تغییرهای تأییدنشده در این پنجره دارید.</li>}
            </ul>
          </aside>

          <div className="mt-5 space-y-3" aria-labelledby="criteria-heading">
            <h4 id="criteria-heading" className="text-[12.5px] font-black text-navy-deep">سفارشی‌سازی معیارها</h4>
            <CollapsibleBlock id="crit-need" title="تطابق نیاز" subtitle="محصول، جست‌وجو، گوگل و سوابق همکاری" open={sectionOpen.need} onToggle={() => setSectionOpen((x) => ({ ...x, need: !x.need }))}>
              {renderProfileGroups(NEED_GROUP_IDS)}
              {otherCriteria.length > 0 && <div className="space-y-3"><p className="text-[11px] font-extrabold text-mist">سایر معیارها</p>{otherCriteria.map((c) => <CriterionRow key={c.id} c={c} overrides={draft} shares={shares} aiAvailable={aiAvailable} off={!!draft.disable?.includes(c.id)} set={patchDraft} />)}</div>}
            </CollapsibleBlock>
            <CollapsibleBlock id="crit-seo" title="سلامت سئو" subtitle="پس از تحلیل تکمیلی سایت، برای کاندیدهای دارای تحلیل" open={sectionOpen.seo} onToggle={() => setSectionOpen((x) => ({ ...x, seo: !x.seo }))}>
              {(["internal", "technical", "external", "google"] as const).map((k) => <SeoCriterionRow key={k} metaKey={k} group="seoHealth" seoLocal={seoLocal} seoShares={seoShares} disabledSeo={disabledSeo} patchSeoWeight={patchSeoWeight} toggleSeoKey={toggleSeoKey} />)}
            </CollapsibleBlock>
            <CollapsibleBlock id="crit-sales" title="معیارهای فرصت فروش" subtitle="ظرفیت فروش در پروفایل و امتیاز فرصت پس از تحلیل تکمیلی" open={sectionOpen.sales} onToggle={() => setSectionOpen((x) => ({ ...x, sales: !x.sales }))}>
              {renderProfileGroups(SALES_GROUP_IDS)}
              {(["needFit", "commercial", "tribuneServiceGap", "purchaseContext"] as const).map((k) => <SeoCriterionRow key={k} metaKey={k} group="salesOpportunity" seoLocal={seoLocal} seoShares={seoShares} disabledSeo={disabledSeo} patchSeoWeight={patchSeoWeight} toggleSeoKey={toggleSeoKey} />)}
            </CollapsibleBlock>
          </div>

          <div className="mt-4">
            <CollapsibleBlock id="crit-advanced" title="تنظیمات پیشرفته" subtitle="منابع، مدل‌ها، فیلترها و پروفایل پایه" open={sectionOpen.advanced} onToggle={() => setSectionOpen((x) => ({ ...x, advanced: !x.advanced }))}>
              <div className="space-y-2">
                <span className="text-[11px] font-extrabold text-navy">پروفایل پایهٔ امتیازدهی</span>
                <Select pill value={hasOverrides(draft) ? "custom" : String(profile.id)} onChange={(v) => { if (v === "custom") return; onProfile(Number(v)); setDraft(emptyOverrides); }} ariaLabel="پروفایل امتیازدهی"
                  options={[...(hasOverrides(draft) ? [{ value: "custom", label: "تنظیم موقت این کشف" }] : []), ...profiles.map((p) => ({ value: String(p.id), label: p.isDefault ? `${p.name} (پیش‌فرض)` : p.name }))]} />
              </div>
              <div>
                <h5 className="mb-2 text-[11.5px] font-extrabold text-navy">کاندیدها از کجا پیدا شوند؟</h5>
                <div className="flex flex-wrap gap-1.5">
                  {SOURCE_DEFS.filter(([k]) => available[k] || COMING_SOON.includes(k)).map(([k, label, tip]) => {
                    const soon = COMING_SOON.includes(k);
                    return (
                      <button key={k} type="button" aria-pressed={!soon && !!src[k as keyof typeof src]} disabled={soon} title={soon ? `${label}: به‌زودی` : tip}
                        onClick={() => patchDraft({ sources: { ...(draft.sources ?? {}), [k]: !src[k as keyof typeof src] } })}
                        className={`inline-flex max-w-full items-center gap-1.5 rounded-full border py-1 pe-3 text-[11px] font-extrabold transition ${["google", "torob", "emalls", "ai"].includes(k) ? "ps-1.5" : "ps-3"} ${soon ? "cursor-not-allowed border-dashed border-navy/15 text-mist/70" : src[k as keyof typeof src] ? "border-vio bg-vio text-ink" : "border-navy/12 text-mist hover:text-navy"}`}>
                        <SourceLogo source={k} size={18} />{label}
                        {soon && <span className="rounded-full bg-gold/15 px-1.5 py-0.5 text-[9px] font-extrabold text-gold-deep">به‌زودی</span>}
                      </button>
                    );
                  })}
                </div>
                {src.ai && available.ai && <div className="mt-3 rounded-2xl border border-vio/20 bg-vio/5 p-3"><h5 className="mb-2 text-[11.5px] font-extrabold text-navy">مدل‌های جست‌وجو</h5><ModelPicker value={src.aiModels} onChange={(m) => patchDraft({ sources: { ...(draft.sources ?? {}), aiModels: m } })} /></div>}
              </div>
              <Field label="حداقل امتیاز برای نمایش" hint="صفر = همه."><RangeField label="حداقل امتیاز" value={draft.minScore ?? base.minScore} onChange={(v) => patchDraft({ minScore: v })} /></Field>
              <div>
                <div className="flex items-center justify-between gap-3 text-[12px] font-extrabold text-navy">خواندن صفحهٔ اصلی سایت‌ها<Switch on={draftConfig.fetchSites} label="خواندن سایت‌ها" onChange={(v) => patchDraft({ fetchSites: v })} /></div>
                <p className="mt-1 text-[10.5px] font-bold leading-5 text-mist">روشن = دقیق‌تر و کندتر.</p>
              </div>
            </CollapsibleBlock>
          </div>

        </div>

        <footer className="shrink-0 border-t border-navy/8 bg-panel px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3">
          {savePanelOpen && can("discovery.configure") && (
            <div className="mb-2 flex flex-wrap items-center gap-2 sm:mb-3">
              <input ref={nameRef} value={saveNameDraft} onChange={(e) => setSaveNameDraft(e.target.value)} aria-label="نام پروفایل جدید" placeholder="نام پروفایل…" maxLength={60} className="field min-w-[120px] flex-1 rounded-full! py-2! text-[12px]" />
              <button type="button" disabled={saveAs.isPending || saveNameDraft.trim().length < 2} onClick={() => saveAs.mutate()} className="shrink-0 rounded-full border border-navy/15 px-3 py-2 text-[11px] font-extrabold text-navy hover:bg-surface disabled:opacity-50">{saveAs.isPending ? "…" : "ثبت"}</button>
              <button type="button" onClick={() => setSavePanelOpen(false)} className="text-[11px] font-extrabold text-mist hover:text-navy">بستن</button>
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={confirmModal} className="btn-triboon min-h-11 flex-1 justify-center py-2.5 text-[12.5px] sm:py-3 sm:text-[13px]">{sessionDirty || appliedDirty ? "تأیید تنظیمات" : "بستن"}</button>
            <button type="button" onClick={cancelModal} className="min-h-11 flex-1 rounded-full border border-navy/12 px-3 py-2.5 text-[12px] font-extrabold text-navy transition hover:bg-surface sm:max-w-[9.5rem]">انصراف</button>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[10.5px] font-extrabold sm:justify-start">
            {can("discovery.configure") && (
              <button type="button" onClick={() => { setSavePanelOpen((o) => !o); if (!savePanelOpen) setTimeout(() => nameRef.current?.focus(), 80); }} className="text-mist transition hover:text-navy">ذخیره به‌عنوان پروفایل</button>
            )}
            <button type="button" onClick={() => setDraft(emptyOverrides)} className="text-mist transition hover:text-navy">بازگشت به پیش‌فرض</button>
          </div>
          <p className="mt-1 hidden text-[10px] font-bold leading-5 text-mist sm:block">تأیید = اعمال برای همین کشف · انصراف = بدون تغییر نسبت به قبل از باز کردن پنجره</p>
        </footer>
      </Modal>
    </>
  );
}
