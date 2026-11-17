import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, ChevronDown, FolderInput, FolderTree, GitMerge, Info, Layers, MoreHorizontal, Pencil, Plus, Search, Sparkles, Store, Tag, Trash2, X } from "lucide-react";
import { faNum, squashKey, type CatalogCategoryDto, type CatalogProductDto, type CatalogSuggestionDto } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { useConfirm } from "../components/ConfirmDialog";
import { categoryOptions, suggestionHint, useCatalogTree, useDecideSuggestion } from "../components/CatalogParts";
import { TagInput } from "../components/controls";
import { Combobox, EmptyHint, HoverTip, ListSkeleton, Popover, Select } from "../components/ui";

const SHOW_MAX = 100;
const EXPLAINER_KEY = "triboon.catalog.explainerClosed";

type Act = (fn: () => Promise<unknown>) => void;
type Confirm = ReturnType<typeof useConfirm>;
type Sel = "all" | "none" | number;

/** تنظیمات «محصولات و دسته‌ها»: درخت دسته‌ها در یک سو و محصولات دستهٔ انتخاب‌شده در سوی دیگر. */
export function CatalogTab() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const confirm = useConfirm();
  const tree = useCatalogTree();
  const [sel, setSel] = useState<Sel>("all");
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["catalog"] }), qc.invalidateQueries({ queryKey: ["suppliers"] })]);
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger");
  const run = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => refresh(),
    onError: (e) => { fail(e); void refresh(); },
  });
  const act: Act = (fn) => run.mutate(fn);

  const cats = tree.data?.categories ?? [];
  const prods = tree.data?.products ?? [];
  // دستهٔ انتخاب‌شده‌ای که حذف شده به «همه» برمی‌گردد
  const selection: Sel = typeof sel === "number" && !cats.some((c) => c.id === sel) ? "all" : sel;

  return (
    <div className="space-y-4">
      <Explainer />
      <SuggestionsPanel />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,9fr)] lg:items-start">
        <CategoriesPanel cats={cats} prods={prods} loading={tree.isLoading} sel={selection} setSel={setSel} act={act} confirm={confirm} />
        <ProductsPanel prods={prods} cats={cats} loading={tree.isLoading} sel={selection} act={act} confirm={confirm} />
      </div>
    </div>
  );
}

/** توضیح کوتاه تفاوت دسته و محصول؛ با یک کلیک بسته می‌شود و بسته‌بودنش در مرورگر می‌ماند. */
function Explainer() {
  const [closed, setClosed] = useState(() => { try { return localStorage.getItem(EXPLAINER_KEY) === "1"; } catch { return false; } });
  if (closed) return null;
  const close = () => { setClosed(true); try { localStorage.setItem(EXPLAINER_KEY, "1"); } catch { /* مرورگر اجازه نداد */ } };
  return (
    <section className="flex items-start gap-3 rounded-3xl border border-mint/25 bg-mint/5 p-4">
      <Info size={17} className="mt-0.5 shrink-0 text-mint-deep" />
      <div className="min-w-0 flex-1 space-y-1.5 text-[12px] font-bold leading-6 text-navy/85">
        <p><b className="text-navy-deep">دسته مثل قفسهٔ فروشگاه است</b> و دو سطح دارد: مثلاً «صوتی و تصویری» و زیر آن «تجهیزات صدا».</p>
        <p><b className="text-navy-deep">محصول خود کالاست</b> و داخل یک دسته می‌نشیند: مثلاً «میکروفون» و «اسپیکر» در «تجهیزات صدا».</p>
        <p>نیازها و تأمین‌کننده‌ها با <b className="text-navy-deep">محصول</b> برچسب می‌خورند. در کشف، تأمین‌کننده‌ای که همان محصول را دارد «تطابق دقیق» است، آن‌که محصولی از همان دسته دارد «هم‌دسته» و آن‌که از همان گروه سطح‌اول دارد «هم‌گروه» حساب می‌شود. نام و کلیدواژهٔ محصول هم عبارت‌های جست‌وجو را می‌سازند.</p>
        <p className="text-mist">برای دیدن محصولات یک دسته، روی آن دسته در ستون کناری بزنید.</p>
      </div>
      <button type="button" onClick={close} aria-label="بستن توضیح" title="بستن" className="grid size-7 shrink-0 place-items-center rounded-full text-mist transition hover:bg-vio hover:text-ink"><X size={14} /></button>
    </section>
  );
}

/* ---------- منوی «⋯» هر ردیف ---------- */

interface MenuItem { key: string; label: string; icon: ReactNode; danger?: boolean; disabledWhy?: string | null; onSelect?: () => void; view?: (close: () => void) => ReactNode }

/** منوی کارهای یک ردیف با برچسب فارسی؛ بعضی کارها (کلیدواژه، تغییر نام…) صفحهٔ کوچک خودشان را داخل همین پنل باز می‌کنند. */
function RowMenu({ title, items }: { title: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<string | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); setView(null); };
  const current = items.find((i) => i.key === view);
  return (
    <>
      <button ref={ref} type="button" onClick={() => { setOpen((o) => !o); setView(null); }} aria-label={`کارهای «${title}»`} aria-expanded={open} aria-haspopup="menu"
        className={`grid size-8 shrink-0 place-items-center rounded-full text-mist transition hover:bg-vio hover:text-ink ${open ? "bg-vio text-ink" : ""}`}><MoreHorizontal size={16} /></button>
      <Popover open={open} onClose={close} anchor={ref} width={current ? 340 : 240} label={`کارهای ${title}`}>
        {current?.view ? (
          <div>
            <button type="button" onClick={() => setView(null)} className="mb-2 inline-flex items-center gap-1 text-[11px] font-extrabold text-mist hover:text-ink"><ArrowRight size={13} /> بازگشت</button>
            <p className="mb-2 text-[12px] font-extrabold text-navy-deep">{current.label}</p>
            {current.view(close)}
          </div>
        ) : (
          <ul role="menu" className="-m-1 space-y-0.5">
            {items.map((i) => (
              <li key={i.key} role="none">
                <button type="button" role="menuitem" disabled={!!i.disabledWhy}
                  onClick={() => { if (i.view) setView(i.key); else { close(); i.onSelect?.(); } }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start text-[12.5px] font-bold transition hover:bg-vio disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent ${i.danger ? "text-rose-deep" : "text-navy"}`}>
                  <span className="shrink-0 text-mist">{i.icon}</span>
                  <span className="min-w-0 flex-1">{i.label}{i.disabledWhy && <span className="block text-[10.5px] font-medium text-mist">{i.disabledWhy}</span>}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Popover>
    </>
  );
}

/** یک فیلد نام با دکمهٔ ذخیره برای صفحهٔ «تغییر نام». */
function NameForm({ value, onSave, max, placeholder, cta = "ذخیره" }: { value: string; onSave: (v: string) => void; max: number; placeholder?: string; cta?: string }) {
  const [v, setV] = useState(value);
  const ok = v.trim().length >= 2 && v.trim() !== value;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok) onSave(v.trim()); }} className="flex gap-2">
      <input value={v} onChange={(e) => setV(e.target.value)} maxLength={max} autoFocus placeholder={placeholder} aria-label={placeholder ?? "نام"} className="field min-w-0 flex-1 !py-1.5 text-[12.5px]" />
      <button disabled={!ok} className="btn-triboon shrink-0 px-4 py-1.5 text-[12px] disabled:opacity-50">{cta}</button>
    </form>
  );
}

/** کلیدواژه‌ها (و برای دسته، شناسهٔ ترب و ایمالز)؛ هر تغییر بلافاصله ذخیره می‌شود. */
function KeywordsView({ keywords, onSave, children }: { keywords: string[]; onSave: (k: string[]) => void; children?: ReactNode }) {
  const [local, setLocal] = useState(keywords);
  useEffect(() => setLocal(keywords), [keywords]);
  return (
    <div>
      <TagInput tags={local} max={20} placeholder="مثلاً خودکار، مداد…" onChange={(t) => { setLocal(t); onSave(t); }} />
      <p className="mt-2 text-[10.5px] font-bold leading-5 text-mist">مترادف‌ها و نام‌های دیگر؛ در شباهت متنی و عبارت‌های جست‌وجوی کشف به‌کار می‌رود. با Enter یا ویرگول اضافه کنید.</p>
      {children}
    </div>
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

/* ---------- پیشنهاد برچسب ---------- */

/** پیشنهادهای برچسب محصول در انتظار تأیید (از سرنخ یا هوش مصنوعی): فهرست فشردهٔ جمع‌شو. */
function SuggestionsPanel() {
  const q = useQuery({ queryKey: ["catalog", "suggestions"], queryFn: () => api<CatalogSuggestionDto[]>("/catalog/suggestions"), staleTime: 30_000 });
  const decide = useDecideSuggestion();
  const [open, setOpen] = useState(false);
  const list = q.data ?? [];
  if (!list.length) return null;
  return (
    <section className="glass rounded-3xl p-3 sm:p-4">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 text-start">
        <Sparkles size={15} className="text-mint-deep" />
        <h2 className="text-[14px] font-black text-navy-deep">{faNum(list.length)} پیشنهاد برچسب در انتظار تأیید</h2>
        <span className="text-[11px] font-bold text-mist">تأمین‌کننده ← محصول</span>
        <ChevronDown size={15} className={`ms-auto text-mist transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="mt-2 max-h-72 divide-y divide-navy/8 overflow-y-auto">
          {list.map((x) => (
            <li key={`${x.supplierId}-${x.productId}`} className="flex items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-navy-deep" dir="auto">{x.supplierName}<span className="mx-1.5 text-mist">←</span><span className="text-mint-deep">{x.name}</span></span>
              <HoverTip text={suggestionHint(x)}><span className="shrink-0 text-[10.5px] font-bold text-mist">{x.source === "ai" ? `هوش مصنوعی${x.confidence != null ? ` ${faNum(Math.round(x.confidence * 100))}٪` : ""}` : "از سرنخ"}</span></HoverTip>
              <HoverTip text="تأیید"><button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ supplierId: x.supplierId, productId: x.productId, action: "accept" })} aria-label="تأیید" className="grid size-7 place-items-center rounded-full text-mint-deep transition hover:bg-mint/10 disabled:opacity-50"><Check size={15} /></button></HoverTip>
              <HoverTip text="رد"><button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ supplierId: x.supplierId, productId: x.productId, action: "reject" })} aria-label="رد" className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-rose-soft/10 hover:text-rose-deep disabled:opacity-50"><X size={15} /></button></HoverTip>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- درخت دسته‌ها ---------- */

function CategoriesPanel({ cats, prods, loading, sel, setSel, act, confirm }: { cats: CatalogCategoryDto[]; prods: CatalogProductDto[]; loading: boolean; sel: Sel; setSel: (s: Sel) => void; act: Act; confirm: Confirm }) {
  const [adding, setAdding] = useState(false);
  const { toast } = useApp();
  const top = cats.filter((c) => c.parentId == null);
  const subsOf = (id: number) => cats.filter((c) => c.parentId === id);
  const totalOf = (c: CatalogCategoryDto) => c.products + subsOf(c.id).reduce((n, s) => n + s.products, 0);
  const uncat = prods.filter((p) => p.categoryId == null).length;

  const add = (name: string, parentId: number | null, done: () => void) =>
    act(async () => { await api("/catalog/categories", { method: "POST", body: { name, parentId } }); done(); toast(parentId ? "زیردسته افزوده شد" : "دسته افزوده شد", "success"); });
  const patch = (c: CatalogCategoryDto, body: Record<string, unknown>) => act(() => api(`/catalog/categories/${c.id}`, { method: "PATCH", body }));
  const remove = async (c: CatalogCategoryDto) => {
    if (await confirm.yes({ title: `«${c.name}» حذف شود؟`, confirmLabel: "حذف", danger: true })) act(() => api(`/catalog/categories/${c.id}`, { method: "DELETE" }));
  };

  const menuFor = (c: CatalogCategoryDto, sub: boolean): MenuItem[] => {
    const blocked = subsOf(c.id).length ? "زیردسته دارد" : c.products ? `${faNum(c.products)} محصول دارد` : null;
    const canBeSub = !sub && subsOf(c.id).length === 0 && top.length > 1;
    return [
      { key: "rename", label: "تغییر نام", icon: <Pencil size={15} />, view: (close) => <NameForm value={c.name} max={60} onSave={(n) => { patch(c, { name: n }); close(); }} /> },
      ...(!sub ? [{ key: "sub", label: "افزودن زیردسته", icon: <Plus size={15} />, view: (close: () => void) => <NameForm value="" max={60} placeholder={`زیردستهٔ «${c.name}»`} cta="افزودن" onSave={(n) => { add(n, c.id, close); }} /> }] : []),
      { key: "keywords", label: "کلیدواژه‌ها و شناسهٔ بازار", icon: <Tag size={15} />, view: () => <KeywordsView keywords={c.keywords} onSave={(k) => patch(c, { keywords: k })}><MarketRefs cat={c} onSave={(p) => patch(c, p)} /></KeywordsView> },
      ...(sub || canBeSub ? [{ key: "move", label: sub ? "جابه‌جایی به دستهٔ دیگر" : "تبدیل به زیردسته", icon: <FolderInput size={15} />, view: (close: () => void) => (
        <Select value={sub ? String(c.parentId) : ""} onChange={(v) => { patch(c, { parentId: Number(v) }); close(); }} ariaLabel="دستهٔ مقصد" placeholder="انتخاب دستهٔ مقصد"
          options={categoryOptions(cats, { onlyTop: true, exclude: sub ? undefined : c.id })} />
      ) }] : []),
      { key: "delete", label: "حذف", icon: <Trash2 size={15} />, danger: true, disabledWhy: blocked ? `حذف نمی‌شود: ${blocked}` : null, onSelect: () => void remove(c) },
    ];
  };

  const item = (c: CatalogCategoryDto, sub: boolean) => {
    const active = sel === c.id;
    const count = sub ? c.products : totalOf(c);
    return (
      <li key={c.id} className={`group flex items-center gap-1 rounded-xl ${sub ? "ms-0 me-5" : ""} ${active ? "bg-mint/10" : "hover:bg-surface/60"}`}>
        <button type="button" onClick={() => setSel(c.id)} aria-pressed={active}
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2 text-start text-[12.5px] transition ${active ? "font-black text-mint-deep" : "font-bold text-navy"}`}>
          {sub ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-mist/50" /> : <FolderTree size={14} className="shrink-0 text-mist" />}
          <span className="min-w-0 flex-1 truncate">{c.name}</span>
          <span className="shrink-0 text-[11px] font-bold text-mist">{faNum(count)}</span>
        </button>
        <RowMenu title={c.name} items={menuFor(c, sub)} />
      </li>
    );
  };

  const fixed = (key: Sel, label: string, icon: ReactNode, count: number) => (
    <li key={String(key)}>
      <button type="button" onClick={() => setSel(key)} aria-pressed={sel === key}
        className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-[12.5px] transition ${sel === key ? "bg-mint/10 font-black text-mint-deep" : "font-bold text-navy hover:bg-surface/60"}`}>
        <span className="shrink-0 text-mist">{icon}</span>
        <span className="min-w-0 flex-1">{label}</span>
        <span className="shrink-0 text-[11px] font-bold text-mist">{faNum(count)}</span>
      </button>
    </li>
  );

  return (
    <section className="glass rounded-3xl space-y-3 p-3 sm:p-4">
      <header className="flex items-center gap-2 px-1">
        <FolderTree size={16} className="text-mist" />
        <h2 className="text-[14px] font-black text-navy-deep">دسته‌ها</h2>
        <button type="button" onClick={() => setAdding((v) => !v)} aria-expanded={adding} className="btn-ghost ms-auto px-3 py-1 text-[11px]"><Plus size={12} /> دستهٔ جدید</button>
      </header>
      {adding && <NameForm value="" max={60} placeholder="نام دسته، مثلاً «لوازم اداری»" cta="افزودن" onSave={(n) => add(n, null, () => setAdding(false))} />}
      {loading ? <ListSkeleton rows={5} /> : (
        <ul className="space-y-0.5">
          {fixed("all", "همهٔ محصولات", <Layers size={14} />, prods.length)}
          {fixed("none", "بدون دسته", <Store size={14} />, uncat)}
          {top.length === 0 && <li><EmptyHint icon={<FolderTree size={20} />} text="هنوز دسته‌ای نیست" /></li>}
          {top.map((c) => (
            <li key={c.id} className="list-none">
              <ul className="space-y-0.5">{item(c, false)}{subsOf(c.id).map((s) => item(s, true))}</ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- جدول محصولات ---------- */

function ProductsPanel({ prods, cats, loading, sel, act, confirm }: { prods: CatalogProductDto[]; cats: CatalogCategoryDto[]; loading: boolean; sel: Sel; act: Act; confirm: Confirm }) {
  const { toast } = useApp();
  const [q, setQ] = useState("");
  const catOptions = useMemo(() => [{ value: "", label: "— بدون دسته —" }, ...categoryOptions(cats)], [cats]);
  const key = squashKey(q);
  const inScope = useMemo(() => {
    if (sel === "all") return prods;
    if (sel === "none") return prods.filter((p) => p.categoryId == null);
    const ids = new Set([sel, ...cats.filter((c) => c.parentId === sel).map((c) => c.id)]);
    return prods.filter((p) => p.categoryId != null && ids.has(p.categoryId));
  }, [prods, cats, sel]);
  const list = inScope.filter((p) => !key || squashKey(p.name).includes(key) || p.aliases.some((a) => squashKey(a).includes(key)));
  const scopeName = sel === "all" ? "همهٔ محصولات" : sel === "none" ? "محصولات بدون دسته" : cats.find((c) => c.id === sel)?.name ?? "";

  const patch = (p: CatalogProductDto, body: Record<string, unknown>) => act(() => api(`/catalog/products/${p.id}`, { method: "PATCH", body }));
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
  const menuFor = (p: CatalogProductDto): MenuItem[] => {
    const used = p.suppliers + p.requests > 0;
    return [
      { key: "rename", label: "تغییر نام", icon: <Pencil size={15} />, view: (close) => <NameForm value={p.name} max={80} onSave={(n) => { patch(p, { name: n }); close(); }} /> },
      { key: "keywords", label: "کلیدواژه‌ها و هم‌نام‌ها", icon: <Tag size={15} />, view: () => <KeywordsView keywords={p.keywords} onSave={(k) => patch(p, { keywords: k })} /> },
      { key: "merge", label: "ادغام در محصول دیگر", icon: <GitMerge size={15} />, view: (close) => (
        <Combobox value="" onChange={(v) => { close(); void merge(p, Number(v)); }} ariaLabel="محصول مقصد" placeholder="انتخاب محصول مقصد…"
          options={prods.filter((x) => x.id !== p.id).map((x) => ({ value: String(x.id), label: x.name }))} />
      ) },
      { key: "delete", label: "حذف", icon: <Trash2 size={15} />, danger: true, disabledWhy: used ? "استفاده‌شده است؛ به‌جای حذف، ادغام کنید" : null, onSelect: () => void remove(p) },
    ];
  };

  return (
    <section className="glass rounded-3xl space-y-3 p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <Store size={16} className="text-mist" />
        <h2 className="text-[14px] font-black text-navy-deep">{scopeName}</h2>
        <span className="text-[11px] font-bold text-mist">{faNum(inScope.length)} محصول</span>
      </header>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی محصول" aria-label="جست‌وجوی محصول" className="field !py-1.5 !pr-9 text-[12.5px]" />
      </div>
      {loading ? <ListSkeleton rows={6} /> : list.length === 0 ? <EmptyHint icon={<Store size={20} />} text={inScope.length ? "محصولی با این جست‌وجو نیست" : sel === "all" ? "هنوز محصولی نیست؛ محصول‌ها هنگام ثبت نیاز ساخته می‌شوند" : "این دسته هنوز محصولی ندارد"} /> : (
        <>
          <div role="row" className="hidden items-center gap-2 border-b border-navy/8 px-1 pb-1.5 text-[10.5px] font-extrabold text-mist sm:flex">
            <span className="min-w-0 flex-1">محصول</span>
            <span className="w-44 shrink-0">دسته</span>
            <span className="w-16 shrink-0 text-center">تأمین‌کننده</span>
            <span className="w-10 shrink-0 text-center">نیاز</span>
            <span className="w-8 shrink-0" />
          </div>
          <ul className="divide-y divide-navy/8">
            {list.slice(0, SHOW_MAX).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-1 py-2.5">
                <div className="min-w-[10rem] flex-1">
                  <p className="text-[13px] font-extrabold text-navy-deep">{p.name}</p>
                  {p.aliases.length > 0 && <p className="mt-0.5 truncate text-[10.5px] font-bold text-mist" title={p.aliases.join("، ")}>هم‌نام: {p.aliases.join("، ")}</p>}
                </div>
                <div className="w-44 shrink-0">
                  <Select pill value={p.categoryId == null ? "" : String(p.categoryId)} ariaLabel={`دستهٔ ${p.name}`} options={catOptions} placeholder="بدون دسته"
                    onChange={(v) => patch(p, { categoryId: v ? Number(v) : null })} />
                </div>
                <span className="w-16 shrink-0 text-center text-[12px] font-bold text-navy" title="تأمین‌کننده‌هایی که این محصول را دارند">{faNum(p.suppliers)}</span>
                <span className="w-10 shrink-0 text-center text-[12px] font-bold text-navy" title="نیازهایی که این محصول را دارند">{faNum(p.requests)}</span>
                <RowMenu title={p.name} items={menuFor(p)} />
              </li>
            ))}
          </ul>
          {list.length > SHOW_MAX && <p className="text-center text-[11px] font-bold text-mist">{faNum(SHOW_MAX)} مورد اول نشان داده شد؛ جست‌وجو کنید.</p>}
        </>
      )}
    </section>
  );
}
