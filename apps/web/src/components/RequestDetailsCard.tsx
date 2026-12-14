import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useConfirm } from "./ConfirmDialog";
import { Link2, Pencil, Save, SquarePen } from "lucide-react";
import { PRIORITY_LABELS, REQUEST_KIND_LABELS, faNum, fmtInput, formatJalali, isoToJalali, parseToman, type Priority, type RequestDetailDto, type RequestKind, type SupplierFiltersDto } from "@triboon/shared";
import { api, ApiError, uploadFile } from "../lib/api";
import { useRequestCatalogSuggest } from "../lib/use-request-catalog-suggest";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { type ProductLite } from "./CatalogParts";
import { RequestModalLayout } from "./RequestModalLayout";
import { RequestNeedFormFields } from "./RequestNeedFormFields";
import { Chip, FormActions, Modal, PRIORITY_TONE } from "./ui";
import { AttachmentGrid, FilePicker, PendingFiles, type LinkItem } from "./RequestExtras";

export type RequestDetailsCardHandle = { start: () => void };

/** آیا بخش نمایش مشخصات (زیر جداکننده) باید دیده شود؟ */
export function requestDetailsVisible(r: RequestDetailDto) {
  const empty = !r.description && r.links.length === 0 && r.attachments.length === 0;
  return r.canEdit || !empty;
}

/** توضیحات، لینک‌ها و پیوست‌های نیاز؛ با دسترسی ویرایش، محصول/شرکت/مقدار هم همین‌جا عوض می‌شود. */
export const RequestDetailsCard = forwardRef<RequestDetailsCardHandle, {
  r: RequestDetailDto;
  embedded?: boolean;
  showEditButton?: boolean;
}>(function RequestDetailsCard({ r, embedded = false, showEditButton = true }, ref) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const can = useCan();
  const ops = can("pipeline.work");
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(r.title);
  const [picked, setPicked] = useState<ProductLite[]>(r.products);
  const [categoryId, setCategoryId] = useState(r.categoryId ? String(r.categoryId) : "");
  const [orgId, setOrgId] = useState(r.organizationId ? String(r.organizationId) : "");
  const [qty, setQty] = useState(r.quantity ?? "");
  const [value, setValue] = useState(r.estimatedValue ? fmtInput(String(r.estimatedValue)) : "");
  const [priority, setPriority] = useState<Priority>(r.priority);
  const [kind, setKind] = useState<RequestKind | "">(r.kind ?? "");
  const [dueDate, setDueDate] = useState(r.dueDate ?? "");
  const [description, setDescription] = useState(r.description ?? "");
  const [links, setLinks] = useState<LinkItem[]>(r.links);
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState<ApiError | null>(null);
  const [pinnedCategory, setPinnedCategory] = useState<{ value: string; label: string } | null>(null);

  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000, enabled: ops && editing });
  const catalogCats = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => api<{ id: number; name: string; parentId: number | null; keywords?: string[] }[]>("/catalog/categories"),
    staleTime: 10 * 60_000,
    enabled: editing,
  });
  const pinCategoryOption = (id: number | null, label: string | null | undefined) => {
    if (id == null || !label) { setPinnedCategory(null); return; }
    setPinnedCategory({ value: String(id), label });
  };
  const suggestCtl = useRequestCatalogSuggest({
    title, setTitle, kind, setKind, categoryId, setCategoryId, picked, setPicked,
    pinCategoryOption, toast,
  });
  const categoryRows = useMemo(() => {
    const cats = [...(catalogCats.data ?? filters.data?.categories ?? [])];
    if (pinnedCategory && !cats.some((c) => String(c.id) === pinnedCategory.value)) {
      const parts = pinnedCategory.label.split(" › ");
      cats.push({ id: Number(pinnedCategory.value), name: parts[parts.length - 1] ?? pinnedCategory.label, parentId: null });
    }
    return cats;
  }, [filters.data?.categories, catalogCats.data, pinnedCategory]);
  const addProposal = useMutation({
    mutationFn: (p: { name: string; categoryId: number | null }) => api<ProductLite>("/catalog/products", { method: "POST", body: { name: p.name, categoryId: p.categoryId } }),
    onSuccess: (prod) => {
      suggestCtl.pickProducts([...picked.filter((x) => x.id !== prod.id), prod]);
      if (!categoryId && prod.categoryId != null) suggestCtl.onCategoryChange(String(prod.categoryId));
      suggestCtl.setProposal(null);
      toast(`«${prod.name}» به کاتالوگ اضافه و انتخاب شد`, "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "محصول ساخته نشد", "danger"),
  });
  const refresh = () => { for (const k of ["requests", "dashboard", "leads"]) qc.invalidateQueries({ queryKey: [k] }); };

  const [params, setParams] = useSearchParams();
  const start = useCallback(() => {
    setTitle(r.title); setPicked(r.products); setCategoryId(r.categoryId ? String(r.categoryId) : ""); setOrgId(r.organizationId ? String(r.organizationId) : ""); setQty(r.quantity ?? "");
    setValue(r.estimatedValue ? fmtInput(String(r.estimatedValue)) : ""); setDescription(r.description ?? ""); setPriority(r.priority); setKind(r.kind ?? ""); setDueDate(r.dueDate ?? ""); setLinks(r.links); setFiles([]); setErr(null);
    setPinnedCategory(null);
    suggestCtl.resetSuggestState(r.products.length > 0, !!r.categoryId);
    setEditing(true);
  }, [r, suggestCtl]);
  useImperativeHandle(ref, () => ({ start }), [start]);
  useEffect(() => {
    if (params.get("edit") !== "1") return;
    if (r.canEdit) start();
    const next = new URLSearchParams(params); next.delete("edit"); setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const save = useMutation({
    mutationFn: async () => {
      const catNum = categoryId ? Number(categoryId) : null;
      await api(`/requests/${r.id}/details`, { method: "PUT", body: {
        title: title.trim(), description: description.trim() || null, links: links.map((l) => ({ url: l.url, title: l.title })),
        quantity: qty.trim() || null, estimatedValue: parseToman(value) || null, priority, kind: kind || null, dueDate: dueDate || null,
        categoryId: catNum,
        ...(!catNum && suggestCtl.acceptedNewCategory ? { newCategory: suggestCtl.acceptedNewCategory } : {}),
        ...(ops ? { productIds: picked.map((p) => p.id), organizationId: orgId ? Number(orgId) : null } : {}),
      } });
      let failed = 0;
      for (const f of files) { try { await uploadFile(`/requests/${r.id}/attachments`, f); } catch { failed++; } }
      return failed;
    },
    onSuccess: (failed) => { refresh(); setEditing(false); toast("مشخصات نیاز ذخیره شد", "success"); if (failed) toast(`${failed} پیوست آپلود نشد`, "danger"); },
    onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "ذخیره نشد")),
  });
  const del = useMutation({
    mutationFn: (aid: number) => api(`/requests/${r.id}/attachments/${aid}`, { method: "DELETE" }),
    onSuccess: () => { refresh(); toast("پیوست حذف شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "حذف نشد", "danger"),
  });
  const confirm = useConfirm();
  const removeFile = async (id: number) => {
    const f = r.attachments.find((a) => a.id === id);
    if (await confirm.yes({ title: "پیوست حذف شود؟", message: f ? `«${f.filename}» برای همیشه حذف می‌شود.` : undefined, confirmLabel: "حذف پیوست", danger: true })) del.mutate(id);
  };

  const dirty = editing && (title !== r.title || description !== (r.description ?? "") || qty !== (r.quantity ?? "") || priority !== r.priority || kind !== (r.kind ?? "") || dueDate !== (r.dueDate ?? "")
    || categoryId !== (r.categoryId ? String(r.categoryId) : "") || orgId !== (r.organizationId ? String(r.organizationId) : "") || files.length > 0
    || picked.map((x) => x.id).join() !== r.products.map((x) => x.id).join() || JSON.stringify(links) !== JSON.stringify(r.links)
    || value !== (r.estimatedValue ? fmtInput(String(r.estimatedValue)) : ""));
  const closeEdit = async () => {
    if (save.isPending) return;
    if (dirty && !(await confirm.yes({ title: "تغییرها ذخیره نشده‌اند", message: "اگر ببندید، تغییرهای این فرم از بین می‌رود.", confirmLabel: "بله، ببند", danger: true }))) return;
    setEditing(false);
  };

  const createOrg = async (name: string) => {
    const o = await api<{ id: number; name: string }>("/catalog/organizations", { method: "POST", body: { name } });
    await qc.invalidateQueries({ queryKey: ["suppliers", "filters"] });
    return { value: String(o.id), label: o.name };
  };

  if (!requestDetailsVisible(r)) return null;

  const readBody = (
    <div className="space-y-4">
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-[12px] font-bold">
        <div className="flex items-center gap-1.5"><dt className="text-mist">اولویت:</dt><dd><Chip tone={PRIORITY_TONE[r.priority]}>{PRIORITY_LABELS[r.priority]}</Chip></dd></div>
        <div className="flex items-center gap-1.5"><dt className="text-mist">نوع:</dt><dd className="text-navy">{r.kind ? REQUEST_KIND_LABELS[r.kind] : "—"}</dd></div>
        <div className="flex items-center gap-1.5"><dt className="text-mist">مهلت تحویل:</dt><dd className="text-navy">{r.dueDate ? faNum(formatJalali(isoToJalali(r.dueDate))) : "—"}</dd></div>
      </dl>
      <div>
        <div className="mb-1 text-[11px] font-black text-mist">توضیحات</div>
        {r.description ? <p className="whitespace-pre-wrap text-[12.5px] font-bold leading-7 text-navy">{r.description}</p> : <p className="text-[11.5px] font-bold text-mist">توضیحاتی ثبت نشده.</p>}
      </div>
      {r.links.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11px] font-black text-mist">لینک کالا در سایت نمونه</div>
          <ul className="space-y-1.5">
            {r.links.map((l) => (
              <li key={l.url} className="flex items-center gap-2 text-[12px] font-bold">
                <Link2 size={14} className="shrink-0 text-mist" />
                <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" className="min-w-0 truncate text-navy hover:text-mint-deep">{l.title || l.url}</a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.attachments.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11px] font-black text-mist">پیوست‌ها</div>
          <AttachmentGrid items={r.attachments} canDelete={r.canEdit} onDelete={removeFile} />
        </div>
      )}
    </div>
  );

  const editModal = (
    <Modal open={editing} onClose={() => void closeEdit()} wide fixedChrome label="ویرایش مشخصات نیاز">
      <form onSubmit={(e) => { e.preventDefault(); if (!save.isPending && !suggestCtl.isAnalyzing && title.trim().length >= 2) save.mutate(); }} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <RequestModalLayout
          title="ویرایش مشخصات نیاز"
          subtitle={<>نیاز <span className="text-navy-deep">«{r.title}»</span></>}
          icon={<SquarePen size={18} />}
          onClose={() => void closeEdit()}
          footer={(
            <FormActions fixed>
              <button type="submit" data-testid="request-form-submit" disabled={save.isPending || suggestCtl.isAnalyzing || title.trim().length < 2} className="btn-triboon min-h-11 flex-1 justify-center gap-1.5 py-2.5 text-[12.5px] disabled:opacity-50">
                <Save size={14} /> {save.isPending ? "در حال ذخیره…" : "ذخیره"}
              </button>
              <button type="button" onClick={() => void closeEdit()} className="btn-ghost min-h-11 flex-1 px-4 py-2.5 text-[12px] sm:max-w-[9.5rem] sm:flex-none">انصراف</button>
            </FormActions>
          )}
        >
          <RequestNeedFormFields
            mode="edit"
            ops={ops}
            title={title}
            titleError={err?.fields?.title}
            kind={kind}
            priority={priority}
            picked={picked}
            categoryId={categoryId}
            categories={categoryRows}
            qty={qty}
            value={value}
            dueDate={dueDate}
            description={description}
            links={links}
            files={files}
            orgId={orgId}
            orgOptions={(filters.data?.organizations ?? []).map((o) => ({ value: String(o.id), label: o.name }))}
            onOrgChange={setOrgId}
            onCreateOrg={createOrg}
            suggestCtl={suggestCtl}
            onPriorityChange={setPriority}
            onPickProducts={suggestCtl.pickProducts}
            onQtyChange={setQty}
            onValueChange={(v) => setValue(fmtInput(v))}
            onDueDateChange={setDueDate}
            onDescriptionChange={setDescription}
            onLinksChange={setLinks}
            onFilesAdd={(f) => setFiles((x) => [...x, ...f])}
            onFileRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))}
            addProposal={addProposal}
            globalError={err}
            attachmentsExtra={(
              <>
                <AttachmentGrid items={r.attachments} canDelete onDelete={removeFile} />
                <FilePicker files={[...files, ...Array(r.attachments.length) as File[]]} onAdd={(f) => setFiles((x) => [...x, ...f])} busy={save.isPending} />
                <PendingFiles files={files} onRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))} />
              </>
            )}
          />
        </RequestModalLayout>
      </form>
    </Modal>
  );

  if (embedded) {
    return (
      <>
        {readBody}
        {editModal}
      </>
    );
  }

  return (
    <section className="glass rounded-3xl p-5">
      <header className="mb-3 flex items-center gap-2">
        <h3 className="text-[14px] font-black text-navy-deep">مشخصات و پیوست‌ها</h3>
        {r.canEdit && showEditButton && <button type="button" onClick={start} className="btn-ghost ms-auto px-3.5 py-1.5 text-[11.5px]"><Pencil size={13} /> ویرایش</button>}
      </header>
      {readBody}
      {editModal}
    </section>
  );
});