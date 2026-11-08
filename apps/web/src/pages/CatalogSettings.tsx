import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, FileText, FolderInput, FolderTree, GitMerge, Plus, Search, Sparkles, Store, Tag, Trash2, X } from "lucide-react";
import { faNum, squashKey, type CatalogCategoryDto, type CatalogProductDto, type CatalogSuggestionDto } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { useConfirm } from "../components/ConfirmDialog";
import { categoryOptions, suggestionHint, useCatalogTree, useDecideSuggestion } from "../components/CatalogParts";
import { TagInput } from "../components/controls";
import { Combobox, EmptyHint, HoverTip, ListSkeleton, Popover, Select } from "../components/ui";

const SHOW_MAX = 100;

/** تنظیمات «محصولات و دسته‌ها»: دسته‌بندی دوسطحی، محصولات با شمار استفاده، ادغام محصول. */
export function CatalogTab() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const confirm = useConfirm();
  const tree = useCatalogTree();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["catalog"] }), qc.invalidateQueries({ queryKey: ["suppliers"] })]);
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger");
  const run = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => refresh(),
    onError: (e) => { fail(e); void refresh(); },
  });
  const act = (fn: () => Promise<unknown>) => run.mutate(fn);

  const cats = tree.data?.categories ?? [];
  const prods = tree.data?.products ?? [];

  return (
    <div className="space-y-4">
      <SuggestionsPanel />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,6fr)_minmax(0,8fr)]">
        <CategoriesPanel cats={cats} loading={tree.isLoading} act={act} confirm={confirm} />
        <ProductsPanel prods={prods} cats={cats} loading={tree.isLoading} act={act} confirm={confirm} />
      </div>
    </div>
  );
}

type Act = (fn: () => Promise<unknown>) => void;
type Confirm = ReturnType<typeof useConfirm>;

/** ورودی نام که با خروج از فیلد یا Enter ذخیره می‌شود (الگوی هدف‌های نیاز). */
function InlineName({ value, onSave, max, label }: { value: string; onSave: (v: string) => void; max: number; label: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => { const t = v.trim(); if (t.length >= 2 && t !== value) onSave(t); else setV(value); };
  return <input value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} maxLength={max} aria-label={label}
    className="field min-w-0 flex-1 !py-1.5 text-[12.5px]" />;
}

/** آیکون برچسب با شمار کلیدواژه؛ پاپ‌اور ویرایش کلیدواژه‌ها (مترادف‌ها). هر تغییر بلافاصله ذخیره می‌شود. */
function KeywordsButton({ keywords, onSave, label, children }: { keywords: string[]; onSave: (k: string[]) => void; label: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const [local, setLocal] = useState(keywords);
  useEffect(() => setLocal(keywords), [keywords]);
  return (
    <>
      <HoverTip text={keywords.length ? `کلیدواژه‌ها: ${keywords.join("، ")}` : "کلیدواژه و مترادف"}>
        <button ref={ref} type="button" onClick={() => setOpen((v) => !v)} aria-label={`کلیدواژه‌های ${label}`} aria-expanded={open}
          className={`inline-flex h-8 shrink-0 items-center justify-center gap-0.5 rounded-full px-1.5 text-[11px] font-extrabold transition hover:bg-vio ${keywords.length ? "text-mint-deep" : "text-mist hover:text-ink"}`}>
          <Tag size={15} />{keywords.length > 0 && faNum(keywords.length)}
        </button>
      </HoverTip>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} width={340} label={`کلیدواژه‌های ${label}`}>
        <p className="mb-2 text-[11.5px] font-extrabold text-navy-deep">کلیدواژه و مترادف «{label}»</p>
        <TagInput tags={local} max={20} placeholder="مثلاً خودکار، مداد…" onChange={(t) => { setLocal(t); onSave(t); }} />
        <p className="mt-2 text-[10.5px] font-bold leading-5 text-mist">در شباهت متنی و عبارت‌های جست‌وجوی کشف به‌کار می‌رود؛ با Enter یا ویرگول اضافه کنید.</p>
        {children}
      </Popover>
    </>
  );
}

/** شناسهٔ دسته در ترب/ایمالز (عدد)؛ نتایج بازار را به همین دسته محدود می‌کند. */
function MarketRefs({ cat, onSave }: { cat: CatalogCategoryDto; onSave: (patch: { torobRef?: string | null; emallsRef?: string | null }) => void }) {
  const field = (key: "torobRef" | "emallsRef", label: string) => (
    <label className="block">
      <span className="text-[10.5px] font-extrabold text-mist">{label}</span>
      <input defaultValue={cat[key] ?? ""} inputMode="numeric" dir="ltr" maxLength={9} aria-label={label} placeholder="مثلاً ۳۴۵۷"
        onBlur={(e) => { const v = e.target.value.trim().replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))); if ((v || null) !== cat[key]) onSave({ [key]: v || null }); }}
        className="field mt-1 !py-1.5 text-[12px]" />
    </label>
  );
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-navy/10 pt-3">
      {field("torobRef", "شناسهٔ دسته در ترب")}
      {field("emallsRef", "شناسهٔ دسته در ایمالز")}
    </div>
  );
}

/** پیشنهادهای برچسب محصول در انتظار تأیید (از سرنخ یا هوش مصنوعی): فهرست فشردهٔ جمع‌شو. */
function SuggestionsPanel() {
  const q = useQuery({ queryKey: ["catalog", "suggestions"], queryFn: () => api<CatalogSuggestionDto[]>("/catalog/suggestions"), staleTime: 30_000 });
  const decide = useDecideSuggestion();
  const [open, setOpen] = useState(false);
  const list = q.data ?? [];
  if (!list.length) return null;
  return (
    <section className="glass p-3 sm:p-4">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 text-start">
        <Sparkles size={15} className="text-mint-deep" />
        <h2 className="text-[13px] font-black text-navy-deep">{faNum(list.length)} پیشنهاد برچسب در انتظار تأیید</h2>
        <span className="text-[11px] font-bold text-mist">تأمین‌کننده ← محصول</span>
        <ChevronDown size={15} className={`ms-auto text-mist transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="mt-2 max-h-72 divide-y divide-navy/8 overflow-y-auto">
          {list.map((x) => (
            <li key={`${x.supplierId}-${x.productId}`} className="flex items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-navy-deep" dir="auto">{x.supplierName}<span className="mx-1.5 text-mist">←</span><span className="text-mint-deep">{x.name}</span></span>
              <HoverTip text={suggestionHint(x)}><span className="shrink-0 text-[10.5px] font-bold text-mist">{x.source === "ai" ? `هوش مصنوعی${x.confidence != null ? ` ${faNum(Math.round(x.confidence * 100))}٪` : ""}` : "سرنخ"}</span></HoverTip>
              <HoverTip text="تأیید"><button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ supplierId: x.supplierId, productId: x.productId, action: "accept" })} aria-label="تأیید" className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-growth/15 hover:text-growth-deep"><Check size={14} /></button></HoverTip>
              <HoverTip text="رد"><button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ supplierId: x.supplierId, productId: x.productId, action: "reject" })} aria-label="رد" className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-rose-soft/15 hover:text-rose-deep"><X size={14} /></button></HoverTip>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const iconBtn = "grid size-8 shrink-0 place-items-center rounded-full text-mist transition hover:bg-vio hover:text-ink disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-mist";

function CategoriesPanel({ cats, loading, act, confirm }: { cats: CatalogCategoryDto[]; loading: boolean; act: Act; confirm: Confirm }) {
  const [name, setName] = useState("");
  const [subOf, setSubOf] = useState<number | null>(null);
  const [subName, setSubName] = useState("");
  const { toast } = useApp();
  const top = cats.filter((c) => c.parentId == null);
  const subsOf = (id: number) => cats.filter((c) => c.parentId === id);
  const add = (n: string, parentId: number | null, done: () => void) => {
    if (n.trim().length < 2) return;
    act(async () => { await api("/catalog/categories", { method: "POST", body: { name: n.trim(), parentId } }); done(); toast(parentId ? "زیردسته افزوده شد" : "دسته افزوده شد", "success"); });
  };
  const remove = async (c: CatalogCategoryDto) => {
    if (await confirm.yes({ title: `«${c.name}» حذف شود؟`, confirmLabel: "حذف", danger: true })) act(() => api(`/catalog/categories/${c.id}`, { method: "DELETE" }));
  };
  const blocked = (c: CatalogCategoryDto) => (subsOf(c.id).length ? "زیردسته دارد" : c.products ? `${faNum(c.products)} محصول دارد` : null);
  const rename = (c: CatalogCategoryDto, n: string) => act(() => api(`/catalog/categories/${c.id}`, { method: "PATCH", body: { name: n } }));

  // تابع ساده (نه کامپوننت) تا با هر ذخیره ردیف از نو ساخته نشود و پاپ‌اور کلیدواژه باز بماند
  const row = (c: CatalogCategoryDto, sub?: boolean) => {
    const why = blocked(c);
    const canBeSub = !sub && subsOf(c.id).length === 0;
    return (
      <li key={c.id} className={`flex items-center gap-1 py-1.5 ${sub ? "ps-6" : ""}`}>
        <InlineName value={c.name} onSave={(n) => rename(c, n)} max={60} label={sub ? "نام زیردسته" : "نام دسته"} />
        <HoverTip text={`${faNum(c.products)} محصول`}><span className="inline-flex w-9 shrink-0 items-center justify-center gap-1 text-[11.5px] font-bold text-mist"><Store size={13} />{faNum(c.products)}</span></HoverTip>
        {!sub && <HoverTip text="افزودن زیردسته"><button type="button" className={iconBtn} aria-label="افزودن زیردسته" onClick={() => { setSubOf(subOf === c.id ? null : c.id); setSubName(""); }}><Plus size={15} /></button></HoverTip>}
        {sub && (
          <HoverTip text="جابه‌جایی به دستهٔ دیگر">
            <span><Select value={String(c.parentId)} onChange={(v) => act(() => api(`/catalog/categories/${c.id}`, { method: "PATCH", body: { parentId: Number(v) } }))} ariaLabel="جابه‌جایی زیردسته"
              options={categoryOptions(cats, { onlyTop: true })} iconTrigger={<FolderInput size={15} />} /></span>
          </HoverTip>
        )}
        {canBeSub && top.length > 1 && (
          <HoverTip text="تبدیل به زیردسته">
            <span><Select value="" onChange={(v) => act(() => api(`/catalog/categories/${c.id}`, { method: "PATCH", body: { parentId: Number(v) } }))} ariaLabel="تبدیل به زیردسته"
              options={categoryOptions(cats, { onlyTop: true, exclude: c.id })} iconTrigger={<FolderInput size={15} />} /></span>
          </HoverTip>
        )}
        <KeywordsButton keywords={c.keywords} label={c.name} onSave={(k) => act(() => api(`/catalog/categories/${c.id}`, { method: "PATCH", body: { keywords: k } }))}>
          <MarketRefs cat={c} onSave={(p) => act(() => api(`/catalog/categories/${c.id}`, { method: "PATCH", body: p }))} />
        </KeywordsButton>
        <HoverTip text={why ? `حذف نمی‌شود: ${why}` : "حذف"}>
          <button type="button" disabled={!!why} onClick={() => void remove(c)} aria-label="حذف" className={`${iconBtn} hover:!bg-rose-soft/10 hover:!text-rose-deep`}><Trash2 size={15} /></button>
        </HoverTip>
      </li>
    );
  };

  return (
    <section className="glass space-y-3 p-4 sm:p-5">
      <header className="flex items-center gap-2">
        <FolderTree size={16} className="text-mist" />
        <h2 className="text-[14px] font-black text-navy-deep">دسته‌ها</h2>
        <span className="text-[11px] font-bold text-mist">دو سطح: دسته ← زیردسته</span>
      </header>
      <form onSubmit={(e) => { e.preventDefault(); add(name, null, () => setName("")); }} className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="دستهٔ تازه، مثلاً «لوازم اداری»" aria-label="دستهٔ تازه" className="field !py-1.5 text-[12.5px]" />
        <HoverTip text="افزودن دسته"><button aria-label="افزودن دسته" disabled={name.trim().length < 2} className="btn-triboon grid size-9 shrink-0 place-items-center !p-0 disabled:opacity-50"><Plus size={16} /></button></HoverTip>
      </form>
      {loading ? <ListSkeleton rows={4} /> : top.length === 0 ? <EmptyHint icon={<FolderTree size={20} />} text="هنوز دسته‌ای نیست" /> : (
        <ul className="divide-y divide-navy/8">
          {top.map((c) => (
            <li key={c.id} className="list-none">
              <ul>{row(c)}</ul>
              {subOf === c.id && (
                <form onSubmit={(e) => { e.preventDefault(); add(subName, c.id, () => { setSubName(""); setSubOf(null); }); }} className="flex gap-2 pb-2 ps-6">
                  <input value={subName} onChange={(e) => setSubName(e.target.value)} maxLength={60} autoFocus placeholder={`زیردستهٔ «${c.name}»`} aria-label="زیردستهٔ تازه" className="field !py-1.5 text-[12.5px]" />
                  <button aria-label="افزودن زیردسته" disabled={subName.trim().length < 2} className="btn-triboon grid size-9 shrink-0 place-items-center !p-0 disabled:opacity-50"><Plus size={16} /></button>
                </form>
              )}
              <ul className="pb-1">{subsOf(c.id).map((s) => row(s, true))}</ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ProductsPanel({ prods, cats, loading, act, confirm }: { prods: CatalogProductDto[]; cats: CatalogCategoryDto[]; loading: boolean; act: Act; confirm: Confirm }) {
  const { toast } = useApp();
  const [q, setQ] = useState("");
  const [uncat, setUncat] = useState(false);
  const catOptions = useMemo(() => [{ value: "", label: "— بدون دسته —" }, ...categoryOptions(cats)], [cats]);
  const key = squashKey(q);
  const list = prods.filter((p) => (!uncat || p.categoryId == null) && (!key || squashKey(p.name).includes(key) || p.aliases.some((a) => squashKey(a).includes(key))));
  const uncatCount = prods.filter((p) => p.categoryId == null).length;

  const merge = async (src: CatalogProductDto, intoId: number) => {
    const dst = prods.find((p) => p.id === intoId);
    if (!dst) return;
    const moves = [src.suppliers && `${faNum(src.suppliers)} تأمین‌کننده`, src.requests && `${faNum(src.requests)} نیاز`].filter(Boolean).join(" و ");
    const ok = await confirm.yes({
      title: `«${src.name}» در «${dst.name}» ادغام شود؟`,
      message: `${moves ? `${moves} به «${dst.name}» منتقل می‌شود. ` : ""}«${src.name}» حذف می‌شود و از این پس هم‌نامِ «${dst.name}» است. این کار برگشت‌پذیر نیست.`,
      confirmLabel: "ادغام",
    });
    if (ok) act(async () => { await api(`/catalog/products/${src.id}/merge`, { method: "POST", body: { intoId } }); toast("محصولات ادغام شدند", "success"); });
  };
  const remove = async (p: CatalogProductDto) => {
    if (await confirm.yes({ title: `«${p.name}» حذف شود؟`, confirmLabel: "حذف", danger: true })) act(() => api(`/catalog/products/${p.id}`, { method: "DELETE" }));
  };

  return (
    <section className="glass space-y-3 p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <Store size={16} className="text-mist" />
        <h2 className="text-[14px] font-black text-navy-deep">محصولات</h2>
        <span className="text-[11px] font-bold text-mist">{faNum(prods.length)} مورد</span>
        <HoverTip text={uncat ? "نمایش همه" : "فقط محصولات بدون دسته"}>
          <button type="button" onClick={() => setUncat((v) => !v)} aria-pressed={uncat}
            className={`ms-auto rounded-full px-3 py-1 text-[11px] font-extrabold transition ${uncat ? "bg-mint text-white" : "bg-surface text-mist hover:text-ink"}`}>
            بدون دسته · {faNum(uncatCount)}
          </button>
        </HoverTip>
      </header>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی محصول" aria-label="جست‌وجوی محصول" className="field !py-1.5 !pr-9 text-[12.5px]" />
      </div>
      {loading ? <ListSkeleton rows={6} /> : list.length === 0 ? <EmptyHint icon={<Store size={20} />} text={prods.length ? "محصولی با این فیلتر نیست" : "هنوز محصولی نیست"} /> : (
        <>
          <ul className="divide-y divide-navy/8">
            {list.slice(0, SHOW_MAX).map((p) => {
              const used = p.suppliers + p.requests > 0;
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 py-2">
                  <div className="min-w-[10rem] flex-1">
                    <InlineName value={p.name} onSave={(n) => act(() => api(`/catalog/products/${p.id}`, { method: "PATCH", body: { name: n } }))} max={80} label="نام محصول" />
                    {p.aliases.length > 0 && <p className="mt-0.5 truncate text-[10.5px] font-bold text-mist" title={p.aliases.join("، ")}>هم‌نام: {p.aliases.join("، ")}</p>}
                  </div>
                  <div className="w-44 shrink-0">
                    <Select pill value={p.categoryId == null ? "" : String(p.categoryId)} ariaLabel="دستهٔ محصول" options={catOptions} placeholder="بدون دسته"
                      onChange={(v) => act(() => api(`/catalog/products/${p.id}`, { method: "PATCH", body: { categoryId: v ? Number(v) : null } }))} />
                  </div>
                  <HoverTip text={`${faNum(p.suppliers)} تأمین‌کننده`}><span className="inline-flex w-10 items-center justify-center gap-1 text-[11.5px] font-bold text-mist"><Store size={13} />{faNum(p.suppliers)}</span></HoverTip>
                  <HoverTip text={`${faNum(p.requests)} نیاز`}><span className="inline-flex w-10 items-center justify-center gap-1 text-[11.5px] font-bold text-mist"><FileText size={13} />{faNum(p.requests)}</span></HoverTip>
                  <KeywordsButton keywords={p.keywords} label={p.name} onSave={(k) => act(() => api(`/catalog/products/${p.id}`, { method: "PATCH", body: { keywords: k } }))} />
                  <HoverTip text="ادغام در محصول دیگر">
                    <span><Combobox value="" onChange={(v) => void merge(p, Number(v))} ariaLabel="ادغام در" placeholder="ادغام در…" iconTrigger={<GitMerge size={15} />}
                      options={prods.filter((x) => x.id !== p.id).map((x) => ({ value: String(x.id), label: x.name }))} /></span>
                  </HoverTip>
                  <HoverTip text={used ? "استفاده‌شده است و حذف نمی‌شود؛ ادغام کنید" : "حذف"}>
                    <button type="button" disabled={used} onClick={() => void remove(p)} aria-label="حذف" className={`${iconBtn} hover:!bg-rose-soft/10 hover:!text-rose-deep`}><Trash2 size={15} /></button>
                  </HoverTip>
                </li>
              );
            })}
          </ul>
          {list.length > SHOW_MAX && <p className="text-center text-[11px] font-bold text-mist">{faNum(SHOW_MAX)} مورد اول نشان داده شد؛ جست‌وجو کنید.</p>}
        </>
      )}
    </section>
  );
}
