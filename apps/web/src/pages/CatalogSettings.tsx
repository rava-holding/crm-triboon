import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileText, FolderInput, FolderTree, GitMerge, Plus, Search, Store, Trash2 } from "lucide-react";
import { faNum, squashKey, type CatalogCategoryDto, type CatalogProductDto } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { useConfirm } from "../components/ConfirmDialog";
import { categoryOptions, useCatalogTree } from "../components/CatalogParts";
import { Combobox, EmptyHint, HoverTip, ListSkeleton, Select } from "../components/ui";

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
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
      <CategoriesPanel cats={cats} loading={tree.isLoading} act={act} confirm={confirm} />
      <ProductsPanel prods={prods} cats={cats} loading={tree.isLoading} act={act} confirm={confirm} />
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

  const Row = ({ c, sub }: { c: CatalogCategoryDto; sub?: boolean }) => {
    const why = blocked(c);
    const canBeSub = !sub && subsOf(c.id).length === 0;
    return (
      <li className={`flex items-center gap-1.5 py-1.5 ${sub ? "ps-6" : ""}`}>
        <InlineName value={c.name} onSave={(n) => rename(c, n)} max={60} label={sub ? "نام زیردسته" : "نام دسته"} />
        <span className="w-14 shrink-0 text-center text-[11px] font-bold text-mist">{faNum(c.products)} محصول</span>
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
              <ul><Row c={c} /></ul>
              {subOf === c.id && (
                <form onSubmit={(e) => { e.preventDefault(); add(subName, c.id, () => { setSubName(""); setSubOf(null); }); }} className="flex gap-2 pb-2 ps-6">
                  <input value={subName} onChange={(e) => setSubName(e.target.value)} maxLength={60} autoFocus placeholder={`زیردستهٔ «${c.name}»`} aria-label="زیردستهٔ تازه" className="field !py-1.5 text-[12.5px]" />
                  <button aria-label="افزودن زیردسته" disabled={subName.trim().length < 2} className="btn-triboon grid size-9 shrink-0 place-items-center !p-0 disabled:opacity-50"><Plus size={16} /></button>
                </form>
              )}
              <ul className="pb-1">{subsOf(c.id).map((s) => <Row key={s.id} c={s} sub />)}</ul>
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
