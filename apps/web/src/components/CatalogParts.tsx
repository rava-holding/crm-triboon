import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { faNum, type CatalogCategoryDto, type CatalogTreeDto, type ProductLinkSource, type ProductSuggestionDto } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { Combobox, HoverTip, Select, type SelectOption } from "./ui";

export type ProductLite = { id: number; name: string; categoryId?: number | null };

/** فهرست محصولات کاتالوگ (برای همهٔ نقش‌هایی که نیاز ثبت می‌کنند). */
export const useCatalogProducts = () =>
  useQuery({ queryKey: ["catalog", "products"], queryFn: () => api<{ id: number; name: string; categoryId: number | null }[]>("/catalog/products"), staleTime: 10 * 60_000 });

/** درخت کاتالوگ؛ فقط برای نقش‌های دارای catalog.manage. */
export const useCatalogTree = (enabled = true) =>
  useQuery({ queryKey: ["catalog", "tree"], queryFn: () => api<CatalogTreeDto>("/catalog/tree"), staleTime: 60_000, enabled });

/** گزینه‌های دسته: سطح‌اول‌ها و زیردسته‌ها به‌صورت «والد › زیردسته». */
export function categoryOptions(cats: Pick<CatalogCategoryDto, "id" | "name" | "parentId">[], opts: { onlyTop?: boolean; exclude?: number } = {}): SelectOption[] {
  const top = cats.filter((c) => c.parentId == null && c.id !== opts.exclude);
  const out: SelectOption[] = [];
  for (const t of top) {
    out.push({ value: String(t.id), label: t.name });
    if (!opts.onlyTop) for (const s of cats.filter((c) => c.parentId === t.id)) out.push({ value: String(s.id), label: `${t.name} › ${s.name}` });
  }
  return out;
}

/** انتخاب‌گر چندتایی محصول: چیپ‌های انتخاب‌شده + جست‌وجو و افزودن محصول تازه. */
export function ProductPicker({ value, onChange, ariaLabel = "محصولات" }: { value: ProductLite[]; onChange: (v: ProductLite[]) => void; ariaLabel?: string }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const products = useCatalogProducts();
  const taken = new Set(value.map((p) => p.id));
  const create = async (name: string) => {
    const p = await api<{ id: number; name: string; categoryId: number | null; existing: boolean }>("/catalog/products", { method: "POST", body: { name } });
    await qc.invalidateQueries({ queryKey: ["catalog"] });
    await qc.invalidateQueries({ queryKey: ["suppliers", "filters"] });
    toast(p.existing ? `«${p.name}» از قبل در فهرست بود` : `محصول «${p.name}» اضافه شد`, p.existing ? "info" : "success");
    return { value: String(p.id), label: p.name };
  };
  const add = (v: string, label?: string) => {
    const id = Number(v);
    if (!id || taken.has(id)) return;
    const p = products.data?.find((x) => x.id === id);
    onChange([...value, { id, name: p?.name ?? label ?? String(id), categoryId: p?.categoryId ?? null }]);
  };
  return (
    <div className="space-y-2">
      <Combobox value="" onChange={add} placeholder={value.length ? "افزودن محصول دیگر" : "انتخاب یا جست‌وجوی محصول"} createNoun="محصول" ariaLabel={ariaLabel}
        options={(products.data ?? []).filter((p) => !taken.has(p.id)).map((p) => ({ value: String(p.id), label: p.name }))} onCreate={create} />
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={ariaLabel}>
          {value.map((p) => (
            <li key={p.id} className="inline-flex items-center gap-1 rounded-full bg-mint/10 py-1 ps-3 pe-1.5 text-[12px] font-extrabold text-mint-deep">
              {p.name}
              <button type="button" onClick={() => onChange(value.filter((x) => x.id !== p.id))} aria-label={`حذف ${p.name}`} title="حذف"
                className="grid size-5 place-items-center rounded-full transition hover:bg-mint/20"><X size={12} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** محصولِ بی‌دسته را همان‌جا دسته‌بندی می‌کند (فقط برای کسانی که کاتالوگ را مدیریت می‌کنند). */
export function ProductCategoryPick({ productId }: { productId: number | null }) {
  const can = useCan();
  const qc = useQueryClient();
  const { toast } = useApp();
  const allowed = can("catalog.manage");
  const tree = useCatalogTree(allowed && !!productId);
  const prod = tree.data?.products.find((p) => p.id === productId);
  if (!allowed || !productId || !prod || prod.categoryId != null || !tree.data) return null;
  const set = async (v: string) => {
    try {
      await api(`/catalog/products/${prod.id}`, { method: "PATCH", body: { categoryId: Number(v) } });
      await qc.invalidateQueries({ queryKey: ["catalog"] });
      await qc.invalidateQueries({ queryKey: ["suppliers", "filters"] });
      toast("دستهٔ محصول ذخیره شد", "success");
    } catch (e) { toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"); }
  };
  return (
    <div className="mt-2 space-y-1 rounded-xl border border-dashed border-gold/40 bg-gold/5 p-2">
      <p className="text-[11px] font-bold leading-5 text-gold-deep">«{prod.name}» هنوز دسته ندارد؛ دسته‌اش را در کاتالوگ ثبت کنید.</p>
      <Select value="" onChange={set} ariaLabel={`دستهٔ محصول ${prod.name}`} placeholder="انتخاب دستهٔ محصول" options={categoryOptions(tree.data.categories)} />
    </div>
  );
}

export const LINK_SOURCE_LABEL: Record<ProductLinkSource, string> = { manual: "ثبت دستی", deal: "از توافق", import: "از فایل ورودی", ai: "پیشنهاد هوش مصنوعی (تأییدشده)" };

/** توضیح کوتاه یک پیشنهاد برچسب: منبع، درصد اطمینان و دلیل. */
export const suggestionHint = (sg: Pick<ProductSuggestionDto, "source" | "confidence" | "reason">) =>
  [sg.source === "ai" ? `پیشنهاد هوش مصنوعی${sg.confidence != null ? ` · اطمینان ${faNum(Math.round(sg.confidence * 100))}٪` : ""}` : "پیشنهاد از سرنخ نیاز", sg.reason].filter(Boolean).join(" — ");

/** تأیید یا ردِ پیشنهاد برچسب محصول؛ بعدش تأمین‌کننده‌ها و کاتالوگ تازه می‌شوند. */
export function useDecideSuggestion() {
  const qc = useQueryClient();
  const { toast } = useApp();
  return useMutation({
    mutationFn: (v: { supplierId: string; productId: number; action: "accept" | "reject" }) =>
      api(`/suppliers/${v.supplierId}/product-suggestions/${v.productId}`, { method: "POST", body: { action: v.action } }),
    onSuccess: async (_d, v) => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["suppliers"] }), qc.invalidateQueries({ queryKey: ["catalog"] })]);
      toast(v.action === "accept" ? "برچسب محصول ثبت شد" : "پیشنهاد رد شد", "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
}

/** چیپ کم‌رنگ پیشنهاد با ✓ و ✕ (تأیید/رد با یک کلیک). */
export function SuggestionChip({ supplierId, sg }: { supplierId: string; sg: ProductSuggestionDto }) {
  const decide = useDecideSuggestion();
  const btn = "grid size-5 place-items-center rounded-full transition disabled:opacity-40";
  return (
    <HoverTip text={suggestionHint(sg)}>
      <span className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-sky-soft/50 bg-sky-soft/5 py-0.5 ps-2.5 pe-1 text-[10.5px] font-bold text-sky-soft">
        {sg.name}
        <button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ supplierId, productId: sg.productId, action: "accept" })} aria-label={`تأیید ${sg.name}`} className={`${btn} hover:bg-growth/20 hover:text-growth-deep`}><Check size={12} /></button>
        <button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ supplierId, productId: sg.productId, action: "reject" })} aria-label={`رد ${sg.name}`} className={`${btn} hover:bg-rose-soft/15 hover:text-rose-deep`}><X size={12} /></button>
      </span>
    </HoverTip>
  );
}
