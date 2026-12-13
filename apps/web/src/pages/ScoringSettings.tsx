import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Copy, FlaskConical, Globe, Layers, Lock, Plus, Save, Star, Trash2, Undo2 } from "lucide-react";
import {
  CRITERION_EDITOR_META,
  CRITERION_KIND_HINTS,
  CRITERION_KIND_LABELS,
  HALF_LIFE_DAYS,
  KEYWORD_SCOPES,
  SITE_SIGNALS,
  SITE_SIGNAL_LABELS,
  UNKNOWN_AS_EDITOR_HINT,
  criterionDataSourceText,
  faNum,
  makeCriterion,
  weightShares,
  type Criterion, type CriterionKind, type CriterionMode, type KeywordScope, type RequestItemDto, type ScoringConfig, type ScoringProfile,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { useProfiles, useScoringCatalog, type DomainPreview, type PreviewCandidate, type ScoringCatalog } from "../lib/scoring";
import { Chip, Combobox, EmptyHint, Field, HoverTip, Modal, ScoreRing, Select } from "../components/ui";
import { RangeField, Switch, TagInput } from "../components/controls";
import { COMING_SOON, SOON_CHANNELS } from "../components/ScoringRunPanel";
import { DiscoveryStats } from "../components/DiscoveryStats";
import { SeoDiscoveryWeightsSection } from "../components/SeoDiscoveryWeightsSection";
import { ScoreExplain } from "../components/ScoreExplain";
import { ModelPicker } from "../components/ModelPicker";
import { useConfirm } from "../components/ConfirmDialog";

const MODE_LABELS: Record<CriterionMode, string> = { bonus: "امتیاز", required: "شرط الزامی", penalty: "جریمه" };
const MODE_HINTS: Record<CriterionMode, string> = {
  bonus: "هر چه بیشتر برقرار باشد امتیاز بیشتر می‌گیرد.",
  required: "اگر برقرار نباشد، کاندید کنار گذاشته می‌شود.",
  penalty: "اگر برقرار باشد، از امتیاز کم می‌شود.",
};
const SCOPE_LABELS: Record<KeywordScope, string> = { name: "نام", domain: "دامنه", evidence: "شاهد جست‌وجو", site: "متن سایت" };
const SOURCE_LABELS = { ai: "جست‌وجوی هوش مصنوعی (مدل‌ها با وب‌سرچ)", torob: "ترب", emalls: "ایمالز", google: "گوگل", web: "جست‌وجوی وب (Exa)", custom: "منبع سفارشی" } as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** تنظیمات کشف و امتیازدهی: پروفایل‌ها، معیارهای دلخواه با وزن، منابع، فیلترها و آزمایشگاه. */
export function ScoringTab() {
  const can = useCan();
  const canEdit = can("discovery.configure");
  const qc = useQueryClient();
  const { toast } = useApp();
  const confirm = useConfirm();
  const profiles = useProfiles();
  const catalog = useScoringCatalog();
  const [sel, setSel] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);

  const list = profiles.data ?? [];
  useEffect(() => { if (list.length && (sel === null || !list.some((p) => p.id === sel))) setSel(list.find((p) => p.isDefault)?.id ?? list[0].id); }, [list, sel]);
  const current = list.find((p) => p.id === sel);
  const refresh = () => qc.invalidateQueries({ queryKey: ["scoring", "profiles"] });
  const onError = (e: unknown) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger");

  const dup = useMutation({ mutationFn: (id: number) => api<ScoringProfile>(`/scoring/profiles/${id}/duplicate`, { method: "POST", body: {} }), onSuccess: (p) => { refresh(); setSel(p.id); toast("کپی ساخته شد", "success"); }, onError });
  const makeDefault = useMutation({ mutationFn: (id: number) => api(`/scoring/profiles/${id}/default`, { method: "POST", body: {} }), onSuccess: () => { refresh(); toast("پروفایل پیش‌فرض عوض شد", "success"); }, onError });
  const remove = useMutation({ mutationFn: (id: number) => api(`/scoring/profiles/${id}`, { method: "DELETE", body: {} }), onSuccess: () => { refresh(); setSel(null); toast("پروفایل حذف شد", "success"); }, onError });

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[300px_minmax(0,1fr)] [&>*]:min-w-0">
      <aside className="glass h-fit space-y-3 rounded-3xl p-4">
        <header className="flex items-center gap-2">
          <Layers size={16} className="text-vio" />
          <h3 className="text-[14px] font-black text-navy-deep">پروفایل‌های امتیازدهی</h3>
          {canEdit && <button onClick={() => setCreating(true)} className="btn-triboon ms-auto px-3 py-1.5 text-[11.5px]"><Plus size={13} /> تازه</button>}
        </header>
        <p className="text-[10.5px] font-bold leading-5 text-mist">هر پروفایل مشخص می‌کند چه چیزی برای شما مهم است و کشف و جست‌وجوی تأمین‌کننده چطور امتیاز بدهد. هنگام کشف می‌توانید پروفایل را انتخاب یا فقط برای همان بار تغییر دهید.</p>
        <ul className="space-y-2">
          {list.map((p) => (
            <li key={p.id}>
              <button onClick={() => setSel(p.id)} className={`w-full rounded-2xl border p-3 text-start transition ${sel === p.id ? "border-mint/50 bg-mint/[0.06]" : "border-navy/10 hover:border-mint/30"}`}>
                <div className="flex items-center gap-2">
                  <span className="min-w-0 truncate text-[12.5px] font-black text-navy-deep">{p.name}</span>
                  {p.isDefault && <Chip tone="growth"><Star size={10} /> پیش‌فرض</Chip>}
                </div>
                <p className="mt-1 text-[10.5px] font-bold text-mist">{faNum(p.config.criteria.filter((c) => c.enabled).length)} معیار فعال · نسخهٔ {faNum(p.version)}</p>
                {p.description && <p className="mt-1 line-clamp-2 text-[10.5px] font-bold text-mist">{p.description}</p>}
              </button>
            </li>
          ))}
        </ul>
        {canEdit && current && (
          <div className="flex flex-wrap gap-1.5 border-t border-navy/8 pt-3">
            <button onClick={() => dup.mutate(current.id)} className="btn-ghost px-3 py-1.5 text-[11px]"><Copy size={12} /> کپی</button>
            {!current.isDefault && <button onClick={() => makeDefault.mutate(current.id)} className="btn-ghost px-3 py-1.5 text-[11px]"><Star size={12} /> پیش‌فرض شود</button>}
            {!current.isDefault && <button onClick={async () => { if (await confirm.yes({ title: `پروفایل «${current.name}» حذف شود؟`, message: "کشف‌های بعدیِ نیازهایی که این پروفایل را داشتند با پروفایل پیش‌فرض امتیاز می‌گیرند.", confirmLabel: "حذف پروفایل", danger: true })) remove.mutate(current.id); }} className="btn-ghost px-3 py-1.5 text-[11px] text-rose-soft"><Trash2 size={12} /> حذف</button>}
          </div>
        )}
      </aside>

      {current && catalog.data ? <ProfileEditor key={`${current.id}-${current.version}`} profile={current} catalog={catalog.data} canEdit={canEdit} onSaved={refresh} />
        : <EmptyHint icon={<Layers size={22} />} text={profiles.isPending ? "در حال بارگذاری…" : "پروفایلی انتخاب نشده"} />}

      <Modal open={creating} onClose={() => setCreating(false)}>
        {creating && catalog.data && <CreateProfile catalog={catalog.data} onDone={(p) => { setCreating(false); refresh(); setSel(p.id); }} />}
      </Modal>
    </div>
  );
}

function CreateProfile({ catalog, onDone }: { catalog: ScoringCatalog; onDone: (p: ScoringProfile) => void }) {
  const { toast } = useApp();
  const [name, setName] = useState("");
  const [tpl, setTpl] = useState("balanced");
  const create = useMutation({
    mutationFn: () => api<ScoringProfile>("/scoring/profiles", { method: "POST", body: { name: name.trim(), templateKey: tpl } }),
    onSuccess: (p) => { toast("پروفایل ساخته شد", "success"); onDone(p); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ساخته نشد", "danger"),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-4 p-6">
      <h3 className="text-[16px] font-black text-navy-deep">پروفایل امتیازدهی تازه</h3>
      <Field label="نام" required><input value={name} onChange={(e) => setName(e.target.value)} className="field" placeholder="مثلاً: عمده‌فروشان معتبر" autoFocus /></Field>
      <Field label="شروع از قالب" hint="بعد از ساخت همه‌چیز قابل‌ویرایش است">
        <div className="space-y-2">
          {catalog.templates.map((t) => (
            <label key={t.key} className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition ${tpl === t.key ? "border-mint/50 bg-mint/[0.06]" : "border-navy/10"}`}>
              <input type="radio" name="tpl" checked={tpl === t.key} onChange={() => setTpl(t.key)} className="mt-1 accent-[#c8193f]" />
              <span><b className="text-[12.5px] text-navy-deep">{t.name}</b><span className="mt-0.5 block text-[10.5px] font-bold leading-5 text-mist">{t.description}</span></span>
            </label>
          ))}
        </div>
      </Field>
      <button disabled={create.isPending || name.trim().length < 2} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">ساخت پروفایل</button>
    </form>
  );
}

/* ---------- ویرایشگر ---------- */
function ProfileEditor({ profile, catalog, canEdit, onSaved }: { profile: ScoringProfile; catalog: ScoringCatalog; canEdit: boolean; onSaved: () => void }) {
  const { toast } = useApp();
  const [name, setName] = useState(profile.name);
  const [desc, setDesc] = useState(profile.description);
  const [cfg, setCfg] = useState<ScoringConfig>(profile.config);
  const dirty = name !== profile.name || desc !== profile.description || !same(cfg, profile.config);
  const shares = useMemo(() => weightShares(cfg), [cfg]);
  const patch = (p: Partial<ScoringConfig>) => setCfg((c) => ({ ...c, ...p }));
  const setCrit = (id: string, p: Partial<Criterion>) => patch({ criteria: cfg.criteria.map((c) => (c.id === id ? { ...c, ...p } : c)) });

  const save = useMutation({
    mutationFn: () => api<ScoringProfile>(`/scoring/profiles/${profile.id}`, { method: "PUT", body: { name: name.trim(), description: desc.trim(), config: cfg } }),
    onSuccess: () => { toast("پروفایل ذخیره شد", "success"); onSaved(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
  });

  const addKind = (kind: CriterionKind) => patch({ criteria: [...cfg.criteria, makeCriterion(kind)] });
  const addPreset = (key: string) => { const p = catalog.presets.find((x) => x.key === key); if (p) patch({ criteria: [...cfg.criteria, { ...p.criterion, id: makeCriterion("keyword").id }], ...(p.criterion.kind === "site_signal" || p.criterion.params.scopes?.includes("site") ? { fetchSites: true } : {}) }); };
  const bonusTotal = cfg.criteria.filter((c) => c.enabled && c.mode === "bonus").reduce((n, c) => n + c.weight, 0);

  return (
    <div className="space-y-5">
      <section className="glass space-y-4 rounded-3xl p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="نام پروفایل"><input value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} className="field" /></Field>
          <Field label="توضیح کوتاه"><input value={desc} onChange={(e) => setDesc(e.target.value)} disabled={!canEdit} className="field" placeholder="برای چه کارهایی مناسب است؟" /></Field>
        </div>
        {!canEdit && <p className="flex items-center gap-1.5 text-[11px] font-bold text-mist"><Lock size={12} /> فقط مدیر می‌تواند پروفایل‌ها را ویرایش کند؛ شما می‌توانید هنگام کشف برای همان بار تنظیم را تغییر دهید.</p>}
      </section>

      <section className="glass space-y-4 rounded-3xl p-5">
        <header className="flex flex-wrap items-center gap-2">
          <h3 className="text-[14px] font-black text-navy-deep">معیارهای امتیاز</h3>
          <span className="text-[10.5px] font-bold text-mist">وزن‌ها نسبی‌اند؛ مجموعشان لازم نیست ۱۰۰ باشد، خودکار به درصد تبدیل می‌شود.</span>
          {canEdit && (
            <AddCriterionMenu catalog={catalog} onPreset={addPreset} onKind={addKind} />
          )}
        </header>

        {bonusTotal > 0 && (
          <div>
            <div className="flex h-3 overflow-hidden rounded-full bg-surface" role="img" aria-label="سهم هر معیار از امتیاز">
              {cfg.criteria.filter((c) => shares[c.id]).map((c, i) => <span key={c.id} title={`${c.label}: ${faNum(shares[c.id])}٪`} style={{ width: `${shares[c.id]}%`, background: ["#c8193f", "#0b3d59", "var(--color-gold-deep)", "var(--color-growth)", "#6d4ab5", "#3d6b8c", "#94a3b8"][i % 7] }} />)}
            </div>
            <p className="mt-1 text-[10px] font-bold text-mist">سهم هر معیار از ۱۰۰ امتیاز (نوار بالا)؛ رنگ هر معیار در ردیف زیر هم تکرار می‌شود.</p>
          </div>
        )}

        <ul className="space-y-2.5">
          {cfg.criteria.map((c, i) => (
            <CriterionRow key={c.id} c={c} color={["#c8193f", "#0b3d59", "var(--color-gold-deep)", "var(--color-growth)", "#6d4ab5", "#3d6b8c", "#94a3b8"][cfg.criteria.filter((x) => shares[x.id]).findIndex((x) => x.id === c.id) % 7] ?? "#94a3b8"}
              share={shares[c.id]} readOnly={!canEdit} onChange={(p) => setCrit(c.id, p)}
              onRemove={() => patch({ criteria: cfg.criteria.filter((x) => x.id !== c.id) })}
              onMove={(d) => { const a = [...cfg.criteria]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; patch({ criteria: a }); }} />
          ))}
          {cfg.criteria.length === 0 && <EmptyHint icon={<Layers size={20} />} text="هنوز معیاری نیست؛ «افزودن معیار» را بزنید." />}
        </ul>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="glass space-y-4 rounded-3xl p-5">
          <h3 className="flex items-center gap-2 text-[14px] font-black text-navy-deep"><Globe size={15} className="text-vio" /> منابع و جست‌وجو</h3>
          <div className="space-y-2.5">
            {(Object.keys(SOURCE_LABELS) as (keyof typeof SOURCE_LABELS)[]).map((k) => (
              <div key={k} className="flex items-center justify-between gap-3 text-[12.5px] font-extrabold text-navy">
                {SOURCE_LABELS[k]}{COMING_SOON.includes(k) && <span className="ms-2 rounded-full bg-gold/15 px-1.5 py-0.5 text-[9px] font-extrabold text-gold-deep">به‌زودی</span>}
                <Switch on={COMING_SOON.includes(k) ? false : cfg.sources[k]} disabled={!canEdit || COMING_SOON.includes(k)} label={SOURCE_LABELS[k]} onChange={(v) => patch({ sources: { ...cfg.sources, [k]: v } })} />
              </div>
            ))}
            {SOON_CHANNELS.map(([k, label]) => (
              <div key={k} className="flex items-center justify-between gap-3 text-[12.5px] font-extrabold text-mist/80">
                <span>{label}<span className="ms-2 rounded-full bg-gold/15 px-1.5 py-0.5 text-[9px] font-extrabold text-gold-deep">به‌زودی</span></span>
                <Switch on={false} disabled label={label} onChange={() => undefined} />
              </div>
            ))}
          </div>
          {cfg.sources.ai && (
            <div className="rounded-2xl border border-vio/20 bg-vio/5 p-3">
              <h5 className="mb-2 text-[11.5px] font-extrabold text-navy">مدل‌های جست‌وجوی هوش مصنوعی</h5>
              <ModelPicker disabled={!canEdit} value={cfg.sources.aiModels} onChange={(m) => patch({ sources: { ...cfg.sources, aiModels: m } })} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="محصول در ترب/ایمالز" hint="خالی = تنظیم عمومی"><input type="number" min={1} max={20} disabled={!canEdit} value={cfg.sources.products ?? ""} onChange={(e) => patch({ sources: { ...cfg.sources, products: e.target.value ? Number(e.target.value) : undefined } })} className="field" /></Field>
            <Field label="فروشگاه از هر محصول"><input type="number" min={1} max={40} disabled={!canEdit} value={cfg.sources.shopsPerProduct ?? ""} onChange={(e) => patch({ sources: { ...cfg.sources, shopsPerProduct: e.target.value ? Number(e.target.value) : undefined } })} className="field" /></Field>
          </div>
          <Field label="عبارت‌های جست‌وجوی اضافه" hint="برای هر کدام گوگل و جست‌وجوی وب جداگانه اجرا می‌شود. {product} = نام محصول">
            <TagInput tags={cfg.extraQueries} disabled={!canEdit} max={10} onChange={(t) => patch({ extraQueries: t })} placeholder="مثلاً: عمده {product}" />
          </Field>
          <div className="flex items-start justify-between gap-3">
            <div><div className="text-[12.5px] font-extrabold text-navy">خواندن صفحهٔ اصلی سایت‌ها</div><p className="text-[10.5px] font-bold leading-5 text-mist">برای معیارهای «نشانه در سایت» و کلیدواژهٔ «متن سایت» لازم است؛ کشف کندتر می‌شود.</p></div>
            <Switch on={cfg.fetchSites} disabled={!canEdit} label="خواندن سایت‌ها" onChange={(v) => patch({ fetchSites: v })} />
          </div>
        </section>

        <section className="glass space-y-4 rounded-3xl p-5">
          <h3 className="text-[14px] font-black text-navy-deep">فیلترها</h3>
          <Field label="حداقل امتیاز برای نمایش" hint="کاندیدهای با امتیاز کمتر از این عدد (از ۱۰۰) نمایش داده نمی‌شوند. صفر = همه."><RangeField label="حداقل امتیاز" value={cfg.minScore} onChange={(v) => patch({ minScore: v })} disabled={!canEdit} /></Field>
          <div className="flex items-start justify-between gap-3">
            <div><div className="text-[12.5px] font-extrabold text-navy">تطابق محصول شرط لازم است</div><p className="mt-1 text-[10.5px] font-bold leading-5 text-mist">کاندیدی که هیچ ربطی به محصول، دستهٔ نیاز یا متن آن ندارد، هر قدر هم پاسخ‌دهی یا سابقهٔ توافق داشته باشد نمایش داده نمی‌شود (مگر مدل هوشمند ارتباطش را تأیید کرده باشد).</p></div>
            <Switch on={cfg.requireProductMatch !== false} disabled={!canEdit} label="تطابق محصول شرط لازم" onChange={(v) => patch({ requireProductMatch: v })} />
          </div>
          <Field label="حداکثر تعداد نتیجه"><RangeField label="حداکثر نتیجه" value={cfg.maxResults} min={5} max={200} step={5} onChange={(v) => patch({ maxResults: v })} disabled={!canEdit} /></Field>
          <Field label="دامنه‌های حذف‌شده" hint="این دامنه‌ها (و زیردامنه‌هایشان) هرگز کاندید نمی‌شوند">
            <TagInput ltr tags={cfg.excludeDomains} disabled={!canEdit} max={200} onChange={(t) => patch({ excludeDomains: t })} placeholder="example.ir" />
          </Field>
          <Field label="کلمه‌های ممنوع در نام یا دامنه">
            <TagInput tags={cfg.excludeKeywords} disabled={!canEdit} max={100} onChange={(t) => patch({ excludeKeywords: t })} placeholder="مثلاً: قمار" />
          </Field>
          <p className="text-[10.5px] font-bold leading-5 text-mist">بازارچه‌ها (دیجی‌کالا، باسلام، دیوار…) همیشه کنار گذاشته می‌شوند.</p>
        </section>
      </div>

      <DiscoveryStats />

      <SeoDiscoveryWeightsSection canEdit={canEdit} />

      <Lab cfg={cfg} />

      {canEdit && (
        <div className="sticky bottom-20 z-20 flex items-center justify-between gap-3 rounded-2xl border border-navy/12 bg-panel/95 p-3 shadow-xl backdrop-blur lg:bottom-4">
          <span className="text-[11.5px] font-extrabold text-navy">{dirty ? "تغییرات ذخیره‌نشده دارید" : `نسخهٔ ${faNum(profile.version)} · ذخیره‌شده`}</span>
          <div className="flex gap-2">
            {dirty && <button onClick={() => { setName(profile.name); setDesc(profile.description); setCfg(profile.config); }} className="btn-ghost px-3.5 py-2 text-[12px]"><Undo2 size={13} /> بازگردانی</button>}
            <button onClick={() => save.mutate()} disabled={!dirty || save.isPending || name.trim().length < 2} className="btn-triboon px-5 py-2 text-[12px] disabled:opacity-50"><Save size={14} /> ذخیره</button>
          </div>
        </div>
      )}
    </div>
  );
}

function CriterionRow({ c, color, share, readOnly, onChange, onRemove, onMove }: {
  c: Criterion; color: string; share?: number; readOnly: boolean; onChange: (p: Partial<Criterion>) => void; onRemove: () => void; onMove: (dir: -1 | 1) => void;
}) {
  const [open, setOpen] = useState(false);
  const confirm = useConfirm();
  const p = c.params;
  const setP = (x: Partial<Criterion["params"]>) => onChange({ params: { ...p, ...x } });
  const hasParams = ["keyword", "site_signal", "city", "recency", "answer_rate", "cooperation", "source_rank", "multi_source", "ai"].includes(c.kind);
  const criterionTip = CRITERION_EDITOR_META[c.kind]
    ? `${CRITERION_KIND_HINTS[c.kind]}\n\nمنبع: ${criterionDataSourceText(c.kind)}\n${CRITERION_EDITOR_META[c.kind]!.noData}\n${CRITERION_EDITOR_META[c.kind]!.weightHint}`
    : CRITERION_KIND_HINTS[c.kind];
  return (
    <li className={`rounded-2xl border p-3.5 transition ${c.enabled ? "border-navy/10 bg-panel" : "border-navy/8 bg-surface/40 opacity-70"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="size-3 shrink-0 rounded-full" style={{ background: c.enabled && c.mode === "bonus" && share ? color : "#cbd5e1" }} />
        <Switch on={c.enabled} disabled={readOnly} label={`فعال بودن ${c.label}`} onChange={(v) => onChange({ enabled: v })} />
        <input value={c.label} disabled={readOnly} onChange={(e) => onChange({ label: e.target.value })} aria-label="عنوان معیار" className="min-w-[100px] flex-1 bg-transparent text-[13px] font-black text-navy-deep outline-none focus:underline" />
        <HoverTip text={criterionTip}>
          <Chip tone="mist" className="cursor-help">{CRITERION_KIND_LABELS[c.kind]}</Chip>
        </HoverTip>
        <div className="flex rounded-full border border-navy/12 p-0.5" role="group" aria-label="نقش معیار">
          {(["bonus", "required", "penalty"] as const).map((m) => (
            <button key={m} disabled={readOnly} title={MODE_HINTS[m]} onClick={() => onChange({ mode: m })} aria-pressed={c.mode === m}
              className={`rounded-full px-2.5 py-1 text-[10.5px] font-extrabold transition ${c.mode === m ? (m === "penalty" ? "bg-rose-soft text-white" : m === "required" ? "bg-gold text-white" : "bg-navy-deep text-ink") : "text-mist hover:text-navy"}`}>{MODE_LABELS[m]}</button>
          ))}
        </div>
        {hasParams && <button onClick={() => setOpen((o) => !o)} className="text-[11px] font-extrabold text-vio hover:underline">{open ? "بستن تنظیمات" : "تنظیمات"}</button>}
        {!readOnly && (
          <span className="flex items-center gap-1 text-mist">
            <button onClick={() => onMove(-1)} aria-label={`انتقال «${c.label}» به بالا`} title="بالا" className="grid size-8 place-items-center rounded-full transition text-[14px] hover:bg-surface hover:text-navy">↑</button>
            <button onClick={() => onMove(1)} aria-label={`انتقال «${c.label}» به پایین`} title="پایین" className="grid size-8 place-items-center rounded-full transition text-[14px] hover:bg-surface hover:text-navy">↓</button>
            <button onClick={async () => { if (await confirm.yes({ title: `معیار «${c.label}» حذف شود؟`, message: "تا وقتی «ذخیره» را نزنید، تغییر اعمال نمی‌شود.", confirmLabel: "حذف معیار", danger: true })) onRemove(); }} aria-label={`حذف معیار «${c.label}»`} title="حذف معیار" className="grid size-8 place-items-center rounded-full transition hover:bg-rose-soft/10 hover:text-rose-soft"><Trash2 size={14} /></button>
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-center gap-3">
        <span className="w-9 shrink-0 text-[10px] font-black text-mist">وزن</span>
        <div className="min-w-0 flex-1"><RangeField label={`وزن ${c.label}`} value={c.weight} onChange={(v) => onChange({ weight: v })} disabled={readOnly || !c.enabled} /></div>
        <span className="w-16 shrink-0 text-end text-[10.5px] font-black text-mist" title="سهم وزن در کل پروفایل؛ سهم مؤثر در هر امتیاز فقط بین معیارهای دارای داده است">
          {c.mode === "bonus" && c.enabled ? `${faNum(share ?? 0)}٪ پروفایل` : c.mode === "penalty" ? "کسر از امتیاز" : c.mode === "required" ? "شرط" : ""}
        </span>
      </div>
      {open && (
        <div className="mt-3 space-y-3 border-t border-navy/8 pt-3">
          <div className="rounded-xl bg-surface/50 px-3 py-2 text-[10.5px] font-bold leading-5 text-mist">
            <p>{CRITERION_KIND_HINTS[c.kind]}</p>
            {CRITERION_EDITOR_META[c.kind] && (
              <ul className="mt-2 list-disc space-y-1 ps-4 text-[10px]">
                <li>منبع داده: {criterionDataSourceText(c.kind)}</li>
                <li>بدون داده: {CRITERION_EDITOR_META[c.kind]!.noData}</li>
                <li>تأثیر وزن: {CRITERION_EDITOR_META[c.kind]!.weightHint}</li>
                <li>هزینه احتمالی: {CRITERION_EDITOR_META[c.kind]!.cost}</li>
                {CRITERION_EDITOR_META[c.kind]!.overlapNote && <li>{CRITERION_EDITOR_META[c.kind]!.overlapNote}</li>}
              </ul>
            )}
          </div>
          {c.kind === "keyword" && (
            <>
              <Field label="کلمه‌ها" hint="با Enter یا ویرگول جدا کنید؛ حروف عربی/فارسی یکسان فرض می‌شوند"><TagInput tags={p.keywords ?? []} disabled={readOnly} onChange={(t) => setP({ keywords: t })} placeholder="مثلاً: عمده، گارانتی" /></Field>
              <Field label="کجا دنبالش بگردیم؟">
                <div className="flex flex-wrap gap-1.5">
                  {KEYWORD_SCOPES.map((s) => {
                    const on = (p.scopes ?? []).includes(s);
                    return <button key={s} disabled={readOnly} onClick={() => setP({ scopes: on ? (p.scopes ?? []).filter((x) => x !== s) : [...(p.scopes ?? []), s] })} aria-pressed={on}
                      className={`rounded-full border px-3 py-1 text-[11px] font-extrabold transition ${on ? "border-vio bg-vio text-ink" : "border-navy/12 text-mist hover:text-navy"}`}>{SCOPE_LABELS[s]}</button>;
                  })}
                </div>
              </Field>
              <Field label="شرط تطبیق">
                <Select value={p.match ?? "any"} onChange={(v) => setP({ match: v as "any" | "all" | "count" })} disabled={readOnly}
                  options={[{ value: "any", label: "هر یک از کلمه‌ها کافی است" }, { value: "all", label: "همهٔ کلمه‌ها باید باشند" }, { value: "count", label: "هر چه کلمهٔ بیشتر، امتیاز بیشتر" }]} />
              </Field>
            </>
          )}
          {c.kind === "site_signal" && (
            <Field label="نشانه">
              <Select value={p.signal ?? "enamad"} onChange={(v) => onChange({ params: { ...p, signal: v as never }, label: SITE_SIGNAL_LABELS[v as keyof typeof SITE_SIGNAL_LABELS] ?? c.label })} disabled={readOnly}
                options={SITE_SIGNALS.map((s) => ({ value: s, label: SITE_SIGNAL_LABELS[s] }))} />
            </Field>
          )}
          {c.kind === "city" && <Field label="شهرهای مطلوب"><TagInput tags={p.cities ?? []} disabled={readOnly} onChange={(t) => setP({ cities: t })} placeholder="تهران، کرج…" /></Field>}
          {c.kind === "recency" && <Field label="اگر در این چند روز اخیر تماس گرفته شده، ارزش کم شود"><RangeField label="روز" value={p.days ?? 30} min={1} max={180} onChange={(v) => setP({ days: v })} suffix=" روز" disabled={readOnly} /></Field>}
          {(c.kind === "answer_rate" || c.kind === "cooperation") && <Field label="نیمه‌عمر تماس‌ها" hint="بعد از این چند روز، اثر یک تماس در امتیاز نصف می‌شود"><RangeField label="نیمه‌عمر" value={p.halfLifeDays ?? HALF_LIFE_DAYS} min={30} max={365} onChange={(v) => setP({ halfLifeDays: v })} suffix=" روز" disabled={readOnly} /></Field>}
          {c.kind === "source_rank" && <Field label="تا چه رتبه‌ای ارزش دارد"><RangeField label="رتبه" value={p.span ?? 20} min={3} max={100} onChange={(v) => setP({ span: v })} disabled={readOnly} /></Field>}
          {c.kind === "multi_source" && <Field label="در چند منبع باشد تا امتیاز کامل بگیرد"><RangeField label="منبع" value={p.target ?? 3} min={2} max={6} onChange={(v) => setP({ target: v })} disabled={readOnly} /></Field>}
          {c.kind === "ai" && <Field label="پرسش" hint="پاسخ ۰ تا ۱ را مدل زبانی سرور یا ایجنت شما (از طریق MCP) می‌دهد"><textarea rows={2} value={p.prompt ?? ""} disabled={readOnly} onChange={(e) => setP({ prompt: e.target.value })} className="field resize-y text-[12.5px]" placeholder="مثلاً: آیا مستقیماً به مشتری نهایی می‌فروشد؟" /></Field>}
          <Field label="وقتی دادهٔ این معیار نیست" hint={UNKNOWN_AS_EDITOR_HINT}>
            <RangeField label="دادهٔ ناموجود" value={Math.round(c.unknownAs * 100)} onChange={(v) => onChange({ unknownAs: v / 100 })} suffix="٪" disabled={readOnly} />
          </Field>
        </div>
      )}
    </li>
  );
}

/* ---------- آزمایشگاه: اثر تنظیمات را روی داده‌های واقعی ببینید (بدون ذخیره) ---------- */
function Lab({ cfg }: { cfg: ScoringConfig }) {
  const { toast } = useApp();
  const requests = useQuery({ queryKey: ["requests", "picker", "all"], queryFn: () => api<RequestItemDto[]>("/requests?limit=500") });
  const [reqId, setReqId] = useState("");
  const [domain, setDomain] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const rid = Number(reqId || requests.data?.[0]?.id || 0);
  const [rows, setRows] = useState<PreviewCandidate[] | null>(null);
  const [one, setOne] = useState<DomainPreview | null>(null);

  const run = useMutation({
    mutationFn: () => api<PreviewCandidate[]>("/scoring/preview", { method: "POST", body: { requestId: rid, config: cfg } }),
    onSuccess: setRows, onError: (e) => toast(e instanceof ApiError ? e.message : "اجرا نشد", "danger"),
  });
  const test = useMutation({
    mutationFn: () => api<DomainPreview>("/scoring/preview-domain", { method: "POST", body: { requestId: rid, config: cfg, domain } }),
    onSuccess: setOne, onError: (e) => toast(e instanceof ApiError ? e.message : "بررسی نشد", "danger"),
  });

  return (
    <section className="glass space-y-4 rounded-3xl p-5">
      <header className="flex flex-wrap items-center gap-2">
        <FlaskConical size={16} className="text-mint" />
        <h3 className="text-[14px] font-black text-navy-deep">آزمایشگاه</h3>
        <span className="text-[10.5px] font-bold text-mist">با همین تنظیمات (حتی ذخیره‌نشده) ببینید چه کسانی بالا می‌آیند.</span>
      </header>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] max-w-sm flex-1">
          <Field label="روی کدام نیاز؟">
            <Combobox value={String(rid || "")} onChange={(v) => v && setReqId(v)} ariaLabel="نیاز" placeholder="انتخاب نیاز"
              options={(requests.data ?? []).map((r) => ({ value: String(r.id), label: r.title }))} />
          </Field>
        </div>
        <button onClick={() => run.mutate()} disabled={!rid || run.isPending} className="btn-triboon px-5 py-2.5 text-[12px] disabled:opacity-50">{run.isPending ? "در حال محاسبه…" : "امتیاز تأمین‌کننده‌های داخلی"}</button>
        <div className="flex flex-1 gap-2 sm:max-w-md">
          <input value={domain} onChange={(e) => setDomain(e.target.value)} dir="ltr" placeholder="یک سایت را امتحان کنید: example.ir" className="field flex-1 text-left" aria-label="دامنه" />
          <button onClick={() => test.mutate()} disabled={!rid || domain.trim().length < 3 || test.isPending} className="btn-ghost shrink-0 px-4 text-[12px] disabled:opacity-50">{test.isPending ? "…" : "بررسی"}</button>
        </div>
      </div>

      {one && (
        <div className="light-inset rounded-2xl p-4">
          <div className="mb-3 flex items-center gap-3">
            <ScoreRing score={one.score} size={48} />
            <div><div className="text-[13px] font-black text-navy-deep" dir="ltr">{one.domain}</div>
              <p className="text-[10.5px] font-bold text-mist">{one.existing ? "در سیستم موجود است" : "تأمین‌کنندهٔ تازه"} · {one.siteRead ? "متن سایت خوانده شد" : "متن سایت خوانده نشد"}{one.excluded ? ` · رد می‌شود: ${one.excludedReason}` : ""}</p></div>
          </div>
          <ScoreExplain score={one.score} breakdown={one.breakdown as never} compact />
        </div>
      )}

      {rows && (
        rows.length === 0 ? <EmptyHint icon={<FlaskConical size={20} />} text="با این تنظیمات تأمین‌کنندهٔ داخلی‌ای نمی‌ماند" /> : (
          <ul className="grid gap-2 lg:grid-cols-2">
            {rows.slice(0, 20).map((r) => (
              <li key={r.supplierId} className="light-inset rounded-2xl p-3">
                <button className="flex w-full items-center gap-3 text-start" onClick={() => setOpen(open === r.supplierId ? null : r.supplierId)}>
                  <ScoreRing score={r.score} size={40} stroke={3.5} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-right text-[12.5px] font-black text-navy-deep" dir="auto">{r.name}</span><span className="text-[10.5px] font-bold text-mist">{r.calls ? `${faNum(r.answered)} از ${faNum(r.calls)} تماس پاسخ` : "بدون سابقهٔ تماس"}{r.deals ? ` · ${faNum(r.deals)} توافق` : ""}</span></span>
                  <ChevronDown size={14} className={`text-mist transition-transform ${open === r.supplierId ? "rotate-180" : ""}`} />
                </button>
                {open === r.supplierId && (
                  <div className="mt-3 border-t border-navy/8 pt-3">
                    {r.scoreBreakdown?.length ? <ScoreExplain score={r.score} breakdown={r.scoreBreakdown} compact /> : <p className="text-[10px] font-bold text-mist">ریز کامل امتیاز در دسترس نیست؛ صفحه را تازه کنید.</p>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}

function AddCriterionMenu({
  catalog, onPreset, onKind,
}: {
  catalog: { presets: { key: string; title: string }[]; kinds: { kind: CriterionKind; label: string; hint: string }[] };
  onPreset: (key: string) => void;
  onKind: (kind: CriterionKind) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (e.target instanceof Node && wrap.current?.contains(e.target)) return; setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={wrap} className="relative ms-auto">
      <button type="button" onClick={() => setOpen((o) => !o)} className="btn-triboon px-4 py-2 text-[12px]"><Plus size={14} /> افزودن معیار <ChevronDown size={13} /></button>
      {open && (
        <div className="scroll-thin absolute left-0 top-full z-30 mt-2 max-h-96 w-72 overflow-y-auto rounded-2xl border border-navy/14 bg-panel p-2 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.45)]">
          <p className="px-2 pb-1 pt-1 text-[9.5px] font-black text-mist">نمونه‌های آماده</p>
          {catalog.presets.map((p) => <button key={p.key} type="button" onClick={() => { onPreset(p.key); setOpen(false); }} className="block w-full rounded-lg px-2.5 py-1.5 text-start text-[11.5px] font-extrabold text-navy hover:bg-surface/80">{p.title}</button>)}
          <p className="px-2 pb-1 pt-3 text-[9.5px] font-black text-mist">از نوع معیار</p>
          {catalog.kinds.map((k) => <button key={k.kind} type="button" onClick={() => { onKind(k.kind); setOpen(false); }} className="block w-full rounded-lg px-2.5 py-1.5 text-start hover:bg-surface/80"><span className="text-[11.5px] font-extrabold text-navy">{k.label}</span><span className="block text-[9.5px] font-bold leading-4 text-mist">{k.hint}</span></button>)}
        </div>
      )}
    </div>
  );
}
