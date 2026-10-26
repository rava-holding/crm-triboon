import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Inbox, Radar, SquarePen } from "lucide-react";
import {
  PURPOSES, PURPOSE_LABELS, REQUEST_STATUS_LABELS, faNum, fmtDate, fmtInput, fmtShort, parseToman,
  type NewRequestBody, type Purpose, type RequestItemDto, type SupplierFiltersDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { useAssignees } from "../lib/assignees";
import { Chip, EmptyHint, Field, Select } from "../components/ui";
import { useNavigate } from "react-router";

export default function RequestsPage() {
    const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useApp();
  const ops = can("pipeline.work");

  const [title, setTitle] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("");
  const [value, setValue] = useState("");
  const [purpose, setPurpose] = useState<Purpose>("internal_need");
  const [orgId, setOrgId] = useState("");
  const [err, setErr] = useState<ApiError | null>(null);

  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000, enabled: ops });
  const [filter, setFilter] = useState<"all" | "unassigned" | "me">("all");
  const list = useQuery({ queryKey: ["requests", "list", filter], queryFn: () => api<RequestItemDto[]>(`/requests${filter === "all" ? "" : `?assignee=${filter}`}`) });
  const assignees = useAssignees();
  const canAssign = can("requests.assign");
  const assign = useMutation({
    mutationFn: ({ id, assigneeId }: { id: number; assigneeId: string }) => api(`/requests/${id}/assign`, { method: "POST", body: { assigneeId, cascadeLeads: false } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["requests"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); toast("مسئول نیاز تغییر کرد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "اساین نشد", "danger"),
  });

  const create = useMutation({
    mutationFn: (body: NewRequestBody) => api<RequestItemDto>("/requests", { method: "POST", body }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast(`نیاز ${r.code} ثبت شد`, "success");
      setTitle(""); setProductId(""); setQty(""); setValue(""); setErr(null);
      if (ops) navigate(`/discovery?request=${r.id}`);
    },
    onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "ثبت نشد")),
  });

  const pickProduct = (v: string) => {
    setProductId(v);
    const p = filters.data?.products.find((x) => String(x.id) === v);
    if (p && !title.trim()) setTitle(p.name);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    create.mutate({
      title: title.trim(), purpose,
      productId: productId ? Number(productId) : null,
      quantity: qty.trim() || null,
      estimatedValue: parseToman(value) || null,
      organizationId: ops && orgId ? Number(orgId) : null,
    });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_560px]">
      <form onSubmit={submit} className="glass space-y-4 rounded-3xl p-5 sm:p-7">
        <div>
          <h2 className="flex items-center gap-2 text-[17px] font-black text-navy-deep"><SquarePen size={18} className="text-mint" /> ثبت نیاز جدید</h2>
          <p className="mt-1 text-[11.5px] font-bold leading-6 text-mist">
            {ops ? "نیاز را ثبت کنید تا در «کشف تأمین‌کننده» برایش تأمین‌کننده پیدا و به پایپ‌لاین اضافه شود."
              : "نیاز برای سازمان شما ثبت می‌شود و تیم تهاتر تأمین‌کننده را پیدا می‌کند."}
          </p>
        </div>

        <Field label="عنوان نیاز" error={err?.fields?.title}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="field" placeholder="مثلاً: میکروفون برای استودیو" autoFocus />
        </Field>

        {ops && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="محصول" hint="برای امتیازدهی دقیق‌تر کشف">
              <Select value={productId} onChange={pickProduct} placeholder="انتخاب محصول"
                options={[{ value: "", label: "— بدون محصول —" }, ...(filters.data?.products ?? []).map((p) => ({ value: String(p.id), label: p.name }))]} />
            </Field>
            <Field label="شرکت درخواست‌دهنده">
              <Select value={orgId} onChange={setOrgId} placeholder="—"
                options={[{ value: "", label: "—" }, ...(filters.data?.organizations ?? []).map((o) => ({ value: String(o.id), label: o.name }))]} />
            </Field>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="مقدار / حجم" hint="اختیاری"><input value={qty} onChange={(e) => setQty(e.target.value)} className="field" placeholder="مثلاً ۱۲ عدد" /></Field>
          <Field label="ارزش برآوردی (تومان)" hint="اختیاری" error={err?.fields?.estimatedValue}>
            <input value={value} onChange={(e) => setValue(fmtInput(e.target.value))} inputMode="numeric" dir="ltr" className="field text-left" placeholder="۴۵۰٬۰۰۰٬۰۰۰" />
          </Field>
        </div>

        <Field label="هدف">
          <div className="flex flex-wrap gap-1.5">
            {PURPOSES.map((p) => (
              <button key={p} type="button" onClick={() => setPurpose(p)}
                className={`rounded-full border px-3.5 py-1.5 text-[11.5px] font-extrabold transition ${purpose === p ? "border-mint bg-mint text-white" : "border-navy/12 bg-panel text-mist hover:text-navy"}`}>
                {PURPOSE_LABELS[p]}
              </button>
            ))}
          </div>
        </Field>

        {err && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-soft">{err.message}</p>}
        <button disabled={create.isPending || title.trim().length < 2} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">
          {create.isPending ? "در حال ثبت…" : ops ? "ثبت نیاز و رفتن به کشف" : "ثبت نیاز"}
        </button>
      </form>

      <section className="glass rounded-3xl p-5">
        <h3 className="mb-3 flex items-center gap-2 text-[14px] font-black text-navy-deep"><Inbox size={15} /> {ops ? "نیازها" : "نیازهای من"}</h3>
        {ops && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {([["all", "همه"], ["unassigned", "بدون مسئول"], ["me", "مال من"]] as const).map(([id, label]) => (
              <button key={id} onClick={() => setFilter(id)}
                className={`rounded-full px-3.5 py-1.5 text-[11px] font-extrabold transition ${filter === id ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70"}`}>{label}</button>
            ))}
          </div>
        )}
        {list.data?.length === 0 && <EmptyHint icon={<Inbox size={20} />} text="هنوز نیازی ثبت نشده" />}
        <div className="space-y-2">
          {list.data?.slice(0, 30).map((r) => (
            <div key={r.id} className="light-inset flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl p-3">
              <span className="ltr rounded-lg bg-vio/8 px-2 py-1 text-[9.5px] font-black text-vio">{r.code}</span>
              <div className="min-w-[150px] flex-1">
                <button onClick={() => navigate(`/request/${r.id}`)} className="block max-w-full truncate text-start text-[12.5px] font-extrabold text-navy-deep hover:underline">{r.title}</button>
                <div className="mt-0.5 truncate text-[10.5px] font-bold text-mist">
                  {[r.organization, r.quantity, r.estimatedValue ? fmtShort(r.estimatedValue) : null, fmtDate(new Date(r.createdAt))].filter(Boolean).join(" · ")}
                </div>
              </div>
              {ops && (canAssign ? (
                <Select pill value={r.assigneeId ?? ""} ariaLabel="مسئول" placeholder="بدون مسئول"
                  onChange={(v) => v && assign.mutate({ id: r.id, assigneeId: v })}
                  options={[...(r.assigneeId ? [] : [{ value: "", label: "بدون مسئول" }]), ...(assignees.data ?? []).map((a) => ({ value: a.id, label: a.name }))]} />
              ) : r.assignee ? <Chip tone="vio">{r.assignee}</Chip> : <Chip tone="mist">بدون مسئول</Chip>)}
              {(r.status === "done" || r.status === "cancelled") && <Chip tone={r.status === "done" ? "growth" : "rose"}>{REQUEST_STATUS_LABELS[r.status]}</Chip>}
              {r.leads.won > 0 ? <Chip tone="growth">{faNum(r.leads.won)} توافق</Chip>
                : r.leads.active > 0 ? <Chip tone="gold">{faNum(r.leads.active)} در جریان</Chip>
                : <Chip tone="sky">{r.leads.total ? "بسته‌شده" : "در انتظار کشف"}</Chip>}
              <button onClick={() => navigate(`/request/${r.id}`)} aria-label="پیگیری نیاز" title="پیگیری نیاز"
                className="grid size-8 place-items-center rounded-full bg-surface text-mist hover:bg-vio hover:text-white"><ClipboardList size={14} /></button>
              {ops && (
                <button onClick={() => navigate(`/discovery?request=${r.id}`)} aria-label="کشف تأمین‌کننده" title="کشف تأمین‌کننده"
                  className="grid size-8 place-items-center rounded-full bg-surface text-mist hover:bg-mint hover:text-white"><Radar size={14} /></button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
