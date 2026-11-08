import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import type { CatalogCategoryDto, CatalogTreeDto } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { Combobox, Select, type SelectOption } from "./ui";

export type ProductLite = { id: number; name: string; categoryId?: number | null };

/** فهرست محصولات کاتالوگ (برای همهٔ نقش‌هایی که نیاز ثبت می‌کنند). */
export const useCatalogProducts = () =>
  useQuery({ queryKey: ["catalog", "products"], queryFn: () => api<{ id: number; name: string; categoryId: number | null }[]>("/catalog/products"), staleTime: 10 * 60_000 });

/** درخت کاتالوگ؛ فقط برای نقش‌های دارای catalog.manage. */
export const useCatalogTree = (enabled = true) =>
  useQuery({ queryKey: ["catalog", "tree"], queryFn: () => api<CatalogTreeDto>("/catalog/tree"), staleTime: 60_000, enabled });

/** گزینه‌های دسته: سطح‌اول‌ها و زیردسته‌ها به‌صورت «والد › زیردسته». */
export function categoryOptions(cats: CatalogCategoryDto[], opts: { onlyTop?: boolean; exclude?: number } = {}): SelectOption[] {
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
      <Combobox value="" onChange={add} placeholder={value.length ? "افزودن محصول دیگر" : "انتخاب یا جست‌وجوی محصول"} createNoun="محصول" ariaLabel={ariaLabel}
        options={(products.data ?? []).filter((p) => !taken.has(p.id)).map((p) => ({ value: String(p.id), label: p.name }))} onCreate={create} />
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
    <div className="mt-2">
      <Select value="" onChange={set} ariaLabel="دستهٔ محصول" placeholder="دستهٔ این محصول؟ (برای تطابق هم‌دسته)" options={categoryOptions(tree.data.categories)} />
    </div>
  );
}
