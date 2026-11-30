import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Info, RotateCcw, SlidersHorizontal } from "lucide-react";
import { applyOverrides, CRITERION_KIND_HINTS, faNum, weightShares, type ScoringConfig, type ScoringOverrides, type ScoringProfile } from "@triboon/shared";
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
  !!(Object.keys(o.weights ?? {}).length || o.disable?.length || o.extraKeywords?.length || o.extraQueries?.length || Object.keys(o.sources ?? {}).length || o.minScore != null || o.excludeDomains?.length || o.fetchSites != null);

/** پروفایل فعلی + تنظیمات «فقط برای همین جست‌وجو». */
export function useEffectiveConfig(profileId: number | null, overrides: ScoringOverrides) {
  const profiles = useProfiles();
  const list = profiles.data ?? [];
  const profile = list.find((p) => p.id === profileId) ?? list.find((p) => p.isDefault) ?? list[0];
  const config = useMemo(() => (profile ? applyOverrides(profile.config, overrides) : null), [profile, overrides]);
  return { profile, config, profiles: list, loading: profiles.isPending };
}

/** منبع‌هایی که فعلاً غیرفعال و «به‌زودی»اند (در مودال و تنظیمات روشن نمی‌شوند). */
export const COMING_SOON: readonly string[] = ["torob", "emalls"];
/** کانال‌هایی که هنوز پشتیبانی نمی‌شوند و فقط «به‌زودی» نشان داده می‌شوند (کاندید بعداً فقط وب نیست). */
export const SOON_CHANNELS = [["instagram", "اینستاگرام", "پیدا کردن فروشنده‌های پیج‌محور در اینستاگرام"], ["telegram", "تلگرام", "پیدا کردن کانال‌ها و گروه‌های فروش در تلگرام"]] as const;

const SOURCE_DEFS = [
  ["ai", "جست‌وجوی هوش مصنوعی", "یک یا چند مدل هوش مصنوعی هرکدام جدا با وب‌سرچ دنبال فروشگاه می‌گردند؛ مدل‌ها را خودتان انتخاب می‌کنید"],
  ["google", "گوگل", "جست‌وجوی گوگل با عبارت‌های نیاز"],
  ["torob", "ترب", "فروشگاه‌های فروشندهٔ محصول در ترب"],
  ["emalls", "ایمالز", "فروشگاه‌های فروشندهٔ محصول در ایمالز"],
  ["web", "جست‌وجوی هوشمند", "یک موتور جست‌وجوی دیگر (Exa) که نتیجه‌هایش گاهی با گوگل فرق دارد"],
  ["custom", "منبع اضافه", "یک سایت جست‌وجوی دیگر که مدیر در تنظیمات اضافه کرده"],
] as const;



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
  const [saveNameDraft, setSaveNameDraft] = useState<string | null>(null);
  const base = profile?.config;
  const shares = useMemo(() => (config ? weightShares(config) : {}), [config]);
  const dirty = hasOverrides(overrides);
  const saveName = saveNameDraft ?? "";
  // تغییر بدون نام‌گذاری نباید ماندگار بماند: تا نام ندهد و ذخیره نکند (یا به پروفایل برنگردد) مودال بسته نمی‌شود
  const locked = dirty && can("discovery.configure");
  const [needName, setNeedName] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const tryClose = () => { if (locked) { setNeedName(true); nameRef.current?.focus(); return; } setOpen(false); };
  const criteriaChips = config
    ? config.criteria.filter((c) => c.enabled && (shares[c.id] || c.mode !== "bonus")).sort((a, b) => (shares[b.id] ?? 0) - (shares[a.id] ?? 0))
    : [];
  // تغییری که مقدارش با خود پروفایل یکی است «تغییر» حساب نمی‌شود (وگرنه برگرداندن اسلایدر هم مدیر را مجبور به ذخیره می‌کرد)
  const set = (p: Partial<ScoringOverrides>) => {
    const next: ScoringOverrides = { ...overrides, ...p };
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

  const saveAs = useMutation({
    mutationFn: () => api<ScoringProfile>("/scoring/profiles", { method: "POST", body: { name: saveName.trim(), config: config as ScoringConfig } }),
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: ["scoring", "profiles"] }); onProfile(p.id); onOverrides(emptyOverrides); setSaveNameDraft(null); setNeedName(false); setOpen(false); toast("به‌عنوان پروفایل جدید ذخیره شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
  });

  if (!profile || !base || !config) return null;
  const src = config.sources;

  return (
    <>
      <HoverTip align="end" text={`امتیازدهی: ${profile.name} · ${faNum(criteriaChips.length)} معیار فعال${dirty ? " (با تغییر برای همین جست‌وجو)" : ""}`}>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-label="امتیازدهی این جست‌وجو"
          className={`relative grid size-9 place-items-center rounded-full transition ${dirty ? "bg-mint/10 text-mint-deep" : "bg-surface text-mist hover:bg-vio hover:text-ink"}`}>
          <SlidersHorizontal size={15} />
          {dirty && <span aria-hidden className="absolute -end-0.5 -top-0.5 size-2.5 rounded-full bg-mint ring-2 ring-panel" />}
        </button>
      </HoverTip>

      <Modal open={open} onClose={tryClose} wide label="سفارشی‌سازی امتیازدهی">
        <h3 className="text-[16px] font-black text-navy-deep">سفارشی‌سازی امتیازدهی</h3>
        <p className="mt-1 text-[11px] font-bold text-mist">{can("discovery.configure") ? "هر تغییر باید با یک نام ذخیره شود، یا به پروفایل برگردد." : "تغییرها فقط برای همین اجرا اعمال می‌شود."}</p>
        {/* پروفایل، نام سفارشی‌سازی جدید، ذخیره و بازگشت، همه در یک ردیف */}
        <form onSubmit={(e) => { e.preventDefault(); if (locked && saveName.trim().length >= 2) saveAs.mutate(); }} className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11.5px] font-extrabold text-mist">پروفایل</span>
            <div className="w-48">
              <Select pill value={dirty ? "custom" : String(profile.id)} onChange={(v) => { if (v === "custom") return; onProfile(Number(v)); onOverrides(emptyOverrides); }} ariaLabel="پروفایل امتیازدهی"
                options={[...(dirty ? [{ value: "custom", label: "سفارشی‌سازی جدید" }] : []), ...profiles.map((p) => ({ value: String(p.id), label: p.isDefault ? `${p.name} (پیش‌فرض)` : p.name }))]} />
            </div>
            {locked && (
              <>
                <input ref={nameRef} value={saveName} onChange={(e) => { setSaveNameDraft(e.target.value); setNeedName(false); }} aria-label="نام سفارشی‌سازی جدید" aria-invalid={needName} placeholder="نام سفارشی‌سازی…" maxLength={60}
                  className={`field min-w-[120px] flex-1 rounded-full! py-2! text-[12px] ${needName ? "border-rose-soft/70!" : ""}`} />
                <button disabled={saveAs.isPending || saveName.trim().length < 2} className="btn-triboon shrink-0 px-4 py-2 text-[12px] disabled:opacity-50">{saveAs.isPending ? "…" : "ذخیره"}</button>
              </>
            )}
            {dirty && (
              <HoverTip align="end" text="برگرداندن به پروفایل (حذف تغییرها)">
                <button type="button" onClick={() => onOverrides(emptyOverrides)} aria-label="برگرداندن به پروفایل" className="grid size-8 shrink-0 place-items-center rounded-full text-rose-soft transition hover:bg-rose-soft/10"><RotateCcw size={14} /></button>
              </HoverTip>
            )}
          </div>
          {needName && locked && <p className="mt-1.5 px-1 text-[10.5px] font-bold text-rose-soft">برای بستن، نام بدهید و ذخیره کنید؛ یا تغییرها را برگردانید.</p>}
        </form>
        <div className="mt-4 space-y-5 border-t border-navy/8 pt-4">
          <div className="space-y-4">
            <div><h4 className="text-[12.5px] font-black text-navy-deep">اهمیت معیارها</h4><p className="mt-0.5 text-[10.5px] font-bold text-mist">«سهم» = وزن در کل پروفایل. در هر امتیاز واقعی فقط معیارهای دارای داده در میانگین می‌آیند (سهم مؤثر جداست).</p></div>
            {base.criteria.filter((c) => c.mode === "bonus").map((c) => {
              const off = overrides.disable?.includes(c.id);
              const w = overrides.weights?.[c.id] ?? c.weight;
              return (
                <div key={c.id} className={off || !c.enabled ? "opacity-50" : ""}>
                  <div className="mb-1 flex items-center gap-2 text-[11.5px] font-extrabold text-navy">
                    <Switch on={c.enabled && !off} disabled={!c.enabled} label={c.label} onChange={(v) => set({ disable: v ? (overrides.disable ?? []).filter((x) => x !== c.id) : [...(overrides.disable ?? []), c.id] })} />
                    {c.label}
                    {CRITERION_KIND_HINTS[c.kind] && (
                      <HoverTip text={CRITERION_KIND_HINTS[c.kind]}>
                        <button type="button" aria-label={`توضیح ${c.label}`} className="grid size-5 place-items-center rounded-full text-mist hover:text-navy"><Info size={13} /></button>
                      </HoverTip>
                    )}
                    {c.kind === "ai" && !aiAvailable && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[9.5px] font-extrabold text-gold-deep" title="مدل زبانی تنظیم نیست؛ فقط با ایجنت MCP کار می‌کند">نیازمند مدل یا ایجنت</span>}<span className="ms-auto text-[10px] font-bold text-mist">{!off && c.enabled ? `${faNum(Math.round(shares[c.id] ?? 0))}٪ سهم` : "خاموش"}</span>
                  </div>
                  <RangeField label={`وزن ${c.label}`} value={w} disabled={off || !c.enabled} onChange={(v) => set({ weights: { ...(overrides.weights ?? {}), [c.id]: v } })} />
                </div>
              );
            })}
          </div>

          <div className="space-y-5 border-t border-navy/8 pt-5">
            <div>
              <h4 className="text-[12.5px] font-black text-navy-deep">منبع‌ها و فیلترها</h4>
              <h5 className="mb-2 mt-3 text-[11.5px] font-extrabold text-navy">کاندیدها از کجا پیدا شوند؟</h5>
              <div className="flex flex-wrap gap-1.5">
                {SOURCE_DEFS.filter(([k]) => available[k] || COMING_SOON.includes(k)).map(([k, label, tip]) => {
                  const soon = COMING_SOON.includes(k);
                  return (
                    <button key={k} type="button" aria-pressed={!soon && src[k]} aria-disabled={soon} disabled={soon} title={soon ? `${label}: به‌زودی فعال می‌شود` : tip}
                      onClick={() => set({ sources: { ...(overrides.sources ?? {}), [k]: !src[k] } })}
                      className={`inline-flex items-center gap-1.5 rounded-full border py-1 pe-3 text-[11px] font-extrabold transition ${["google", "torob", "emalls", "ai"].includes(k) ? "ps-1.5" : "ps-3"} ${soon ? "cursor-not-allowed border-dashed border-navy/15 text-mist/70" : src[k] ? "border-vio bg-vio text-ink" : "border-navy/12 text-mist hover:text-navy"}`}>
                      <span className={soon ? "opacity-50 grayscale" : ""}><SourceLogo source={k} size={18} /></span>{label}
                      {soon && <span className="rounded-full bg-gold/15 px-1.5 py-0.5 text-[9px] font-extrabold text-gold-deep">به‌زودی</span>}
                    </button>
                  );
                })}
                {SOON_CHANNELS.map(([k, label, tip]) => (
                  <span key={k} aria-disabled="true" title={`${tip}: به‌زودی فعال می‌شود`} className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-full border border-dashed border-navy/15 px-3 py-1 text-[11px] font-extrabold text-mist/70">
                    {label}<span className="rounded-full bg-gold/15 px-1.5 py-0.5 text-[9px] font-extrabold text-gold-deep">به‌زودی</span>
                  </span>
                ))}
              </div>
              {src.ai && available.ai && (
                <div className="mt-3 rounded-2xl border border-vio/20 bg-vio/5 p-3">
                  <h5 className="mb-2 text-[11.5px] font-extrabold text-navy">مدل‌های جست‌وجو</h5>
                  <ModelPicker value={src.aiModels} onChange={(m) => set({ sources: { ...(overrides.sources ?? {}), aiModels: m } })} />
                  {src.aiModels.length === 0 && <p className="mt-2 text-[10.5px] font-bold text-gold-deep">حداقل یک مدل انتخاب کنید، وگرنه این منبع کاری نمی‌کند.</p>}
                </div>
              )}
              {SOURCE_DEFS.some(([k]) => !available[k] && !COMING_SOON.includes(k)) && (
                <p className="mt-2 text-[10.5px] font-bold leading-5 text-mist">
                  غیرفعال: {SOURCE_DEFS.filter(([k]) => !available[k] && !COMING_SOON.includes(k)).map(([, label]) => label).join("، ")}. {can("discovery.configure") ? "از تنظیمات کشف تأمین‌کننده روشن می‌شوند." : "مدیر سیستم باید در تنظیمات روشن‌شان کند."}
                </p>
              )}
            </div>
            <Field label="حداقل امتیاز برای نمایش" hint="کاندیدهای با امتیاز کمتر از این عدد (از ۱۰۰) نمایش داده نمی‌شوند. صفر = همه."><RangeField label="حداقل امتیاز" value={overrides.minScore ?? base.minScore} onChange={(v) => set({ minScore: v })} /></Field>
            <div>
              <div className="flex items-center justify-between gap-3 text-[12px] font-extrabold text-navy">
                خواندن صفحهٔ اصلی سایت‌ها
                <Switch on={config.fetchSites} label="خواندن سایت‌ها" onChange={(v) => set({ fetchSites: v })} />
              </div>
              <p className="mt-1 text-[10.5px] font-bold leading-5 text-mist">کلمه‌ها در متن خود سایت هم جست‌وجو می‌شوند؛ نتیجه دقیق‌تر ولی کشف کندتر است.</p>
            </div>
          </div>

        </div>
        <div className="sticky -bottom-5 -mx-5 mt-5 border-t border-navy/8 bg-panel px-5 pb-1 pt-3 sm:-bottom-6 sm:-mx-6 sm:px-6">{locked
          ? <button onClick={() => (saveName.trim().length >= 2 ? saveAs.mutate() : tryClose())} disabled={saveAs.isPending} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">ذخیره و بستن</button>
          : <button onClick={() => setOpen(false)} className="btn-triboon w-full justify-center py-3 text-[13px]">تأیید و بستن</button>}</div>
      </Modal>

    </>
  );
}
