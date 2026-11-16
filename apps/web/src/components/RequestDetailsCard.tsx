import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useConfirm } from "./ConfirmDialog";
import { Link2, Pencil, Save } from "lucide-react";
import { PRIORITIES, PRIORITY_LABELS, REQUEST_KINDS, REQUEST_KIND_LABELS, faNum, fmtInput, formatJalali, isoToJalali, parseToman, type Priority, type RequestDetailDto, type RequestKind, type SupplierFiltersDto } from "@triboon/shared";
import { api, ApiError, uploadFile } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { ProductCategoryPick, ProductPicker, categoryOptions, type ProductLite } from "./CatalogParts";
import { Chip, ChipChoice, Combobox, Field, FormActions, Modal, MoneyInput, PRIORITY_TONE, Select } from "./ui";
import { JalaliDateInput } from "./JalaliDateInput";
import { AttachmentGrid, FilePicker, LinksEditor, PendingFiles, type LinkItem } from "./RequestExtras";

/** توضیحات، لینک‌ها و پیوست‌های نیاز؛ با دسترسی ویرایش، محصول/شرکت/مقدار هم همین‌جا عوض می‌شود. */
export function RequestDetailsCard({ r }: { r: RequestDetailDto }) {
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

  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000, enabled: ops && editing });
  const refresh = () => { for (const k of ["requests", "dashboard", "leads"]) qc.invalidateQueries({ queryKey: [k] }); };

  const [params, setParams] = useSearchParams();
  const start = () => {
    setTitle(r.title); setPicked(r.products); setCategoryId(r.categoryId ? String(r.categoryId) : ""); setOrgId(r.organizationId ? String(r.organizationId) : ""); setQty(r.quantity ?? "");
    setValue(r.estimatedValue ? fmtInput(String(r.estimatedValue)) : ""); setDescription(r.description ?? ""); setPriority(r.priority); setKind(r.kind ?? ""); setDueDate(r.dueDate ?? ""); setLinks(r.links); setFiles([]); setErr(null); setEditing(true);
  };
  // لینک «تکمیل مشخصات» (?edit=1) ویرایش را خودکار باز می‌کند و پارامتر را پاک می‌کند
  useEffect(() => {
    if (params.get("edit") !== "1") return;
    if (r.canEdit) start();
    const next = new URLSearchParams(params); next.delete("edit"); setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const save = useMutation({
    mutationFn: async () => {
      await api(`/requests/${r.id}/details`, { method: "PUT", body: {
        title: title.trim(), description: description.trim() || null, links: links.map((l) => ({ url: l.url, title: l.title })),
        quantity: qty.trim() || null, estimatedValue: parseToman(value) || null, priority, kind: kind || null, dueDate: dueDate || null,
        ...(ops ? { productIds: picked.map((p) => p.id), categoryId: categoryId ? Number(categoryId) : null, organizationId: orgId ? Number(orgId) : null } : {}),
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

  // تغییرِ داده‌نشده بدون پرسش بسته می‌شود؛ وگرنه از کاربر تأیید می‌گیریم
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

  const empty = !r.description && r.links.length === 0 && r.attachments.length === 0;
  if (!r.canEdit && empty) return null;

  return (
    <section className="glass rounded-3xl p-5">
      <header className="mb-3 flex items-center gap-2">
        <h3 className="text-[14px] font-black text-navy-deep">مشخصات و پیوست‌ها</h3>
        {r.canEdit && <button onClick={start} className="btn-ghost ms-auto px-3.5 py-1.5 text-[11.5px]"><Pencil size={13} /> ویرایش</button>}
      </header>

      {(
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
      )}

      {/* ویرایش در مودال؛ بستن با پس‌زمینه/Escape اگر تغییری داده شده باشد تأیید می‌گیرد */}
      <Modal open={editing} onClose={() => void closeEdit()} wide label="ویرایش مشخصات نیاز">
        <h3 className="mb-4 text-[15px] font-black text-navy-deep">ویرایش مشخصات نیاز</h3>
        <form onSubmit={(e) => { e.preventDefault(); if (!save.isPending && title.trim().length >= 2) save.mutate(); }} className="space-y-3.5">
          <Field label="نام کالا یا خدمت" error={err?.fields?.title}><input value={title} onChange={(e) => setTitle(e.target.value)} className="field" /></Field>
          {ops && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="محصولات" tip="از کاتالوگ انتخاب کنید تا تأمین‌کننده‌های مرتبط دقیق‌تر پیدا شوند.">
                <ProductPicker value={picked} onChange={setPicked} />
                <ProductCategoryPick productId={picked.at(-1)?.id ?? null} />
              </Field>
              <Field label="دسته">
                <Select value={categoryId} onChange={setCategoryId} ariaLabel="دستهٔ نیاز" placeholder="— بدون دسته —" options={[{ value: "", label: "— بدون دسته —" }, ...categoryOptions(filters.data?.categories ?? [])]} />
              </Field>
              <Field label="شرکت درخواست‌دهنده">
                <Combobox value={orgId} onChange={setOrgId} emptyLabel="— بدون شرکت —" createNoun="شرکت" ariaLabel="شرکت" placeholder="انتخاب یا جست‌وجوی شرکت"
                  options={(filters.data?.organizations ?? []).map((o) => ({ value: String(o.id), label: o.name }))} onCreate={createOrg} />
              </Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="مقدار / حجم"><input value={qty} onChange={(e) => setQty(e.target.value)} className="field" /></Field>
            <Field label="ارزش برآوردی"><MoneyInput value={value} onChange={(e) => setValue(fmtInput(e.target.value))} onPick={(d) => setValue(fmtInput(d))} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="نوع" hint="اختیاری">
              <ChipChoice value={kind} onChange={(v) => setKind(v as RequestKind | "")} ariaLabel="نوع نیاز" allowClear options={REQUEST_KINDS.map((k) => ({ value: k, label: REQUEST_KIND_LABELS[k] }))} />
            </Field>
            <Field label="مهلت تحویل" hint="اختیاری" error={err?.fields?.dueDate}><JalaliDateInput value={dueDate} onChange={setDueDate} showPeriod={false} /></Field>
          </div>
          <Field label="اولویت">
            <ChipChoice value={priority} onChange={(v) => setPriority(v as Priority)} ariaLabel="اولویت نیاز" tone="priority" options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))} />
          </Field>
          <Field label="توضیحات بیشتر" error={err?.fields?.description}>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={4000} className="field resize-y text-[12.5px]" />
          </Field>
          <Field label="لینک کالا در سایت نمونه" tip="لینک همین کالا یا خدمت را از یک سایت یا فروشگاه نمونه بگذارید تا تیم دقیقاً بداند چه چیزی مدنظر است (مدل، مشخصات و قیمت تقریبی)."><LinksEditor links={links} onChange={setLinks} /></Field>
          <Field label="پیوست‌ها">
            <AttachmentGrid items={r.attachments} canDelete onDelete={removeFile} />
            <FilePicker files={[...files, ...Array(r.attachments.length) as File[]]} onAdd={(f) => setFiles((x) => [...x, ...f])} busy={save.isPending} />
            <PendingFiles files={files} onRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))} />
          </Field>
          {err && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}
          <FormActions>
            <button type="submit" disabled={save.isPending || title.trim().length < 2} className="btn-triboon px-5 py-2.5 text-[12.5px] disabled:opacity-50"><Save size={14} /> ذخیره</button>
            <button type="button" onClick={() => void closeEdit()} className="btn-ghost px-4 py-2.5 text-[12.5px]">انصراف</button>
          </FormActions>
        </form>
      </Modal>
    </section>
  );
}
