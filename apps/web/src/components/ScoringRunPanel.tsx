import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, RotateCcw, SlidersHorizontal, Trash2 } from "lucide-react";
import { applyOverrides, faNum, weightShares, type CriterionMode, type ScoringConfig, type ScoringOverrides, type ScoringProfile } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { useProfiles, useScoringCatalog } from "../lib/scoring";
import { Field, Modal, Select } from "./ui";
import { SourceLogo } from "./SourceLogos";
import { ModelPicker } from "./ModelPicker";
import { RangeField, Switch, TagInput } from "./controls";

export const emptyOverrides: ScoringOverrides = {};
export const hasOverrides = (o: ScoringOverrides) =>
  !!(Object.keys(o.weights ?? {}).length || o.disable?.length || o.extraKeywords?.length || o.extraQueries?.length || Object.keys(o.sources ?? {}).length || o.minScore != null || o.excludeDomains?.length || o.fetchSites != null);

/** پروفایل فعلی + تنظیمات «فقط برای همین جست‌وجو». */
export function useEffectiveConfig(profileId: number | null, overrides: ScoringOverrides) {
  const profiles = useProfiles();
  const list = profiles.data ?? [];
  const profile = list.find((p) => p.id === profileId) ?? list.find((p) => p.isDefault) ?? list[0];
  const config = useMemo(() => (profile ? applyOverrides(profile.config, overrides) : null), [profile, overrides]);
  return { profile, config, profiles: list, loading: profiles.isPending };
}

const SOURCE_DEFS = [
  ["ai", "جست‌وجوی هوش مصنوعی", "یک یا چند مدل هوش مصنوعی هرکدام جدا با وب‌سرچ دنبال فروشگاه می‌گردند؛ مدل‌ها را خودتان انتخاب می‌کنید"],
  ["google", "گوگل", "جست‌وجوی گوگل با عبارت‌های نیاز"],
  ["torob", "ترب", "فروشگاه‌های فروشندهٔ محصول در ترب"],
  ["emalls", "ایمالز", "فروشگاه‌های فروشندهٔ محصول در ایمالز"],
  ["web", "جست‌وجوی هوشمند", "یک موتور جست‌وجوی دیگر (Exa) که نتیجه‌هایش گاهی با گوگل فرق دارد"],
  ["custom", "منبع اضافه", "یک سایت جست‌وجوی دیگر که مدیر در تنظیمات اضافه کرده"],
] as const;

const MODE_HINTS: Record<CriterionMode, string> = {
  bonus: "هر فروشگاهی که این کلمه را دارد امتیاز بیشتری می‌گیرد.",
  required: "فروشگاهی که این کلمه را نداشته باشد کنار گذاشته می‌شود.",
  penalty: "فروشگاهی که این کلمه را دارد امتیازش کم می‌شود.",
};

const MODES: { id: CriterionMode; label: string }[] = [{ id: "bonus", label: "امتیاز مثبت" }, { id: "required", label: "الزامی" }, { id: "penalty", label: "جریمه" }];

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
  const [word, setWord] = useState("");
  const [wordMode, setWordMode] = useState<CriterionMode>("bonus");
  const [wordWeight, setWordWeight] = useState(25);
  const [saving, setSaving] = useState(false);
  const [saveName, setSaveName] = useState("");
  const base = profile?.config;
  const shares = useMemo(() => (config ? weightShares(config) : {}), [config]);
  const dirty = hasOverrides(overrides);
  const criteriaChips = config
    ? config.criteria.filter((c) => c.enabled && (shares[c.id] || c.mode !== "bonus")).sort((a, b) => (shares[b.id] ?? 0) - (shares[a.id] ?? 0))
    : [];
  const set = (p: Partial<ScoringOverrides>) => onOverrides({ ...overrides, ...p });

  const saveAs = useMutation({
    mutationFn: () => api<ScoringProfile>("/scoring/profiles", { method: "POST", body: { name: saveName.trim(), config: config as ScoringConfig } }),
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: ["scoring", "profiles"] }); onProfile(p.id); onOverrides(emptyOverrides); setSaving(false); toast("به‌عنوان پروفایل جدید ذخیره شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
  });

  if (!profile || !base || !config) return null;
  const src = config.sources;
  const addWord = () => {
    const w = word.trim();
    if (!w) return;
    set({ extraKeywords: [...(overrides.extraKeywords ?? []), { word: w, weight: wordWeight, mode: wordMode }] });
    setWord("");
  };

  return (
    <section className="glass space-y-3 rounded-3xl p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-3">
        <span className="grid size-8 place-items-center rounded-xl bg-mint/10 text-mint"><SlidersHorizontal size={16} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-black text-navy-deep">امتیازدهی این جست‌وجو</h3>
          <p className="text-[10.5px] font-bold text-mist">{`${faNum(criteriaChips.length)} معیار فعال${dirty ? " · با تغییر برای همین جست‌وجو" : ""}`}</p>
        </div>
        <div className="w-52"><Select pill value={String(profile.id)} onChange={(v) => { onProfile(Number(v)); onOverrides(emptyOverrides); }} ariaLabel="پروفایل امتیازدهی" options={profiles.map((p) => ({ value: String(p.id), label: p.isDefault ? `${p.name} (پیش‌فرض)` : p.name }))} /></div>
        <button onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" className={`btn-ghost px-4 py-2 text-[12px] ${dirty ? "border-mint/50 text-mint-deep" : ""}`}>
          سفارشی‌سازی{dirty ? " ●" : ""} <SlidersHorizontal size={13} />
        </button>
      </header>


      <Modal open={open} onClose={() => setOpen(false)} wide label="سفارشی‌سازی امتیازدهی">
        <h3 className="text-[16px] font-black text-navy-deep">سفارشی‌سازی امتیازدهی</h3>
        <p className="mt-1 text-[11px] font-bold text-mist">فقط برای همین جست‌وجو اعمال می‌شود، مگر آن را به‌عنوان پروفایل ذخیره کنید.</p>
        <div className="mt-3">
      <div className="flex flex-wrap gap-1.5">
        {criteriaChips.map((c) => (
          <span key={c.id} className={`rounded-full px-2.5 py-1 text-[10.5px] font-extrabold ${c.mode === "penalty" ? "bg-rose-soft/10 text-rose-deep" : c.mode === "required" ? "bg-gold/15 text-gold-deep" : "bg-surface text-navy/80"}`}>
            {c.mode === "required" ? "🔒 " : c.mode === "penalty" ? "− " : ""}{c.label}{c.mode === "bonus" ? ` ${faNum(Math.round(shares[c.id] ?? 0))}٪` : ""}
          </span>
        ))}
        {config.minScore > 0 && <span className="rounded-full bg-surface px-2.5 py-1 text-[10.5px] font-extrabold text-mist">حداقل امتیاز {faNum(config.minScore)}</span>}
        {dirty && <button onClick={() => onOverrides(emptyOverrides)} className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-extrabold text-rose-soft hover:bg-rose-soft/10"><RotateCcw size={11} /> برگرداندن به پروفایل</button>}
      </div>
        </div>
        <div className="mt-4 space-y-5 border-t border-navy/8 pt-4">
          <div className="space-y-4">
            <div><h4 className="text-[12.5px] font-black text-navy-deep">اهمیت معیارها</h4><p className="mt-0.5 text-[10.5px] font-bold text-mist">با لغزنده بگویید هر معیار چقدر مهم باشد؛ «سهم» نسبت آن به مجموع است.</p></div>
            {base.criteria.filter((c) => c.mode === "bonus").map((c) => {
              const off = overrides.disable?.includes(c.id);
              const w = overrides.weights?.[c.id] ?? c.weight;
              return (
                <div key={c.id} className={off || !c.enabled ? "opacity-50" : ""}>
                  <div className="mb-1 flex items-center gap-2 text-[11.5px] font-extrabold text-navy">
                    <Switch on={c.enabled && !off} disabled={!c.enabled} label={c.label} onChange={(v) => set({ disable: v ? (overrides.disable ?? []).filter((x) => x !== c.id) : [...(overrides.disable ?? []), c.id] })} />
                    {c.label}{c.kind === "ai" && !aiAvailable && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[9.5px] font-extrabold text-gold-deep" title="مدل زبانی تنظیم نیست؛ فقط با ایجنت MCP کار می‌کند">نیازمند مدل یا ایجنت</span>}<span className="ms-auto text-[10px] font-bold text-mist">{!off && c.enabled ? `${faNum(Math.round(shares[c.id] ?? 0))}٪ سهم` : "خاموش"}</span>
                  </div>
                  <RangeField label={`وزن ${c.label}`} value={w} disabled={off || !c.enabled} onChange={(v) => set({ weights: { ...(overrides.weights ?? {}), [c.id]: v } })} />
                </div>
              );
            })}
          </div>

          <div className="space-y-5 border-t border-navy/8 pt-5">
            <div>
              <h4 className="text-[12.5px] font-black text-navy-deep">کلمه‌ها و عبارت‌ها</h4>
              <h5 className="mb-2 mt-3 text-[11.5px] font-extrabold text-navy">کلمهٔ مهم برای این جست‌وجو</h5>
              <div className="flex flex-wrap gap-2">
                <input value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addWord(); } }} placeholder="مثلاً: گارانتی، عمده، اینماد" aria-label="کلمهٔ مهم" className="field min-w-[160px] flex-1 text-[12.5px]" />
                <div className="w-36"><Select value={wordMode} onChange={(v) => setWordMode(v as CriterionMode)} ariaLabel="نقش کلمه" options={MODES.map((m) => ({ value: m.id, label: m.label }))} /></div>
                <button onClick={addWord} disabled={!word.trim()} className="btn-ghost px-3.5 text-[12px] disabled:opacity-50"><Plus size={14} /> افزودن</button>
              </div>
              <p className="mt-1.5 text-[10.5px] font-bold text-mist">{MODE_HINTS[wordMode]}</p>
              {wordMode !== "required" && <div className="mt-2"><div className="mb-0.5 text-[10.5px] font-extrabold text-navy">وزن این کلمه</div><RangeField label="وزن کلمه" value={wordWeight} onChange={setWordWeight} /></div>}
              <p className="mt-1 text-[10px] font-bold leading-5 text-mist">در نام، شاهد جست‌وجو و متن صفحهٔ اصلی سایت‌ها دنبال می‌شود (خواندن سایت‌ها خودکار روشن می‌شود).</p>
              {(overrides.extraKeywords ?? []).length > 0 && (
                <ul className="mt-2 space-y-1">
                  {overrides.extraKeywords!.map((k, i) => (
                    <li key={`${k.word}-${i}`} className="flex items-center gap-2 rounded-xl bg-surface/60 px-3 py-1.5 text-[11.5px] font-extrabold text-navy">
                      {k.word}<span className="text-[10px] text-mist">{MODES.find((m) => m.id === (k.mode ?? "bonus"))?.label}{k.mode !== "required" ? ` · وزن ${faNum(k.weight ?? 15)}` : ""}</span>
                      <button className="ms-auto grid size-7 place-items-center rounded-full text-mist transition hover:bg-rose-soft/10 hover:text-rose-soft" aria-label={`حذف کلیدواژهٔ ${k.word}`} onClick={() => set({ extraKeywords: overrides.extraKeywords!.filter((_, j) => j !== i) })}><Trash2 size={13} /></button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Field label="عبارت جست‌وجوی اضافه" hint="برای نام محصول بنویسید: {product}"><TagInput tags={overrides.extraQueries ?? []} max={10} onChange={(t) => set({ extraQueries: t })} placeholder="مثلاً: عمده {product}" /></Field>
            <div className="border-t border-navy/8 pt-5">
              <h4 className="text-[12.5px] font-black text-navy-deep">منبع‌ها و فیلترها</h4>
              <h5 className="mb-2 mt-3 text-[11.5px] font-extrabold text-navy">کاندیدها از کجا پیدا شوند؟</h5>
              <div className="flex flex-wrap gap-1.5">
                {SOURCE_DEFS.filter(([k]) => available[k]).map(([k, label, tip]) => (
                  <button key={k} aria-pressed={src[k]} title={tip} onClick={() => set({ sources: { ...(overrides.sources ?? {}), [k]: !src[k] } })}
                    className={`inline-flex items-center gap-1.5 rounded-full border py-1 pe-3 text-[11px] font-extrabold transition ${["google", "torob", "emalls", "ai"].includes(k) ? "ps-1.5" : "ps-3"} ${src[k] ? "border-vio bg-vio text-ink" : "border-navy/12 text-mist hover:text-navy"}`}><SourceLogo source={k} size={18} />{label}</button>
                ))}
              </div>
              {src.ai && available.ai && (
                <div className="mt-3 rounded-2xl border border-vio/20 bg-vio/5 p-3">
                  <h5 className="mb-2 text-[11.5px] font-extrabold text-navy">مدل‌های جست‌وجو</h5>
                  <ModelPicker value={src.aiModels} onChange={(m) => set({ sources: { ...(overrides.sources ?? {}), aiModels: m } })} />
                  {src.aiModels.length === 0 && <p className="mt-2 text-[10.5px] font-bold text-gold-deep">حداقل یک مدل انتخاب کنید، وگرنه این منبع کاری نمی‌کند.</p>}
                </div>
              )}
              {SOURCE_DEFS.some(([k]) => !available[k]) && (
                <p className="mt-2 text-[10.5px] font-bold leading-5 text-mist">
                  غیرفعال: {SOURCE_DEFS.filter(([k]) => !available[k]).map(([, label]) => label).join("، ")}. {can("discovery.configure") ? "از تنظیمات کشف تأمین‌کننده روشن می‌شوند." : "مدیر باید در تنظیمات روشنشان کند."}
                </p>
              )}
            </div>
            <Field label="حداقل امتیاز برای نمایش" hint="مقدار صفر یعنی همه نشان داده شوند؛ هرچه بالاتر، فقط کاندیدهای قوی‌تر می‌مانند."><RangeField label="حداقل امتیاز" value={overrides.minScore ?? base.minScore} onChange={(v) => set({ minScore: v })} /></Field>
            <Field label="دامنه‌هایی که نمی‌خواهیم" hint="دامنه را بنویسید و Enter بزنید؛ این سایت‌ها در نتیجه‌ها نمی‌آیند."><TagInput ltr tags={overrides.excludeDomains ?? []} max={100} onChange={(t) => set({ excludeDomains: t })} placeholder="example.ir" /></Field>
            <div>
              <div className="flex items-center justify-between gap-3 text-[12px] font-extrabold text-navy">
                خواندن صفحهٔ اصلی سایت‌ها
                <Switch on={config.fetchSites} label="خواندن سایت‌ها" onChange={(v) => set({ fetchSites: v })} />
              </div>
              <p className="mt-1 text-[10.5px] font-bold leading-5 text-mist">کلمه‌ها در متن خود سایت هم جست‌وجو می‌شوند؛ نتیجه دقیق‌تر ولی کشف کندتر است.</p>
            </div>
          </div>

          {can("discovery.configure") && dirty && (
            <div><button onClick={() => { setSaveName(`${profile.name} (سفارشی)`); setSaving(true); }} className="btn-ghost px-4 py-2 text-[12px]">ذخیرهٔ این تنظیمات به‌عنوان پروفایل جدید</button></div>
          )}
        </div>
        <div className="sticky -bottom-5 -mx-5 mt-5 border-t border-navy/8 bg-panel px-5 pb-1 pt-3 sm:-bottom-6 sm:-mx-6 sm:px-6"><button onClick={() => setOpen(false)} className="btn-triboon w-full justify-center py-3 text-[13px]">تأیید و بستن</button></div>
      </Modal>

      <Modal open={saving} onClose={() => setSaving(false)}>
        {saving && (
          <form onSubmit={(e) => { e.preventDefault(); saveAs.mutate(); }} className="space-y-4 p-6">
            <h3 className="text-[16px] font-black text-navy-deep">ذخیره به‌عنوان پروفایل</h3>
            <Field label="نام پروفایل"><input value={saveName} onChange={(e) => setSaveName(e.target.value)} className="field" autoFocus /></Field>
            <button disabled={saveAs.isPending || saveName.trim().length < 2} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">ذخیره</button>
          </form>
        )}
      </Modal>
    </section>
  );
}
