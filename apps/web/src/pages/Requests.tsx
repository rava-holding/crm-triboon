import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ClipboardList, Inbox, Plus, Radar, Search, SquarePen, X } from "lucide-react";
import {
  REQUEST_STATUSES, tehranIsoDate, REQUEST_STATUS_LABELS, faNum, fmtDate, fmtInput, fmtShort, parseToman,
  type NewRequestBody, type Priority, type Purpose, type PurposeDto, type RequestKind, PRIORITIES, PRIORITY_LABELS, REQUEST_KINDS, REQUEST_KIND_LABELS, type RequestItemDto, type RequestPageDto, type RequestStatus, type SupplierFiltersDto,
} from "@triboon/shared";
import { api, ApiError, uploadFile } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { clearDraft, readDraft, useDraftSave } from "../lib/draft";
import { useApp } from "../lib/store";
import { assigneeSelectOptions, useAssignees } from "../lib/assignees";
import { Chip, ChipChoice, Combobox, EmptyHint, Field, HoverTip, Modal, Select, ListSkeleton } from "../components/ui";
import { useConfirm } from "../components/ConfirmDialog";
import { JalaliDateInput } from "../components/JalaliDateInput";
import { FilePicker, LinksEditor, PendingFiles, type LinkItem } from "../components/RequestExtras";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";

const STATUS_TONE: Record<RequestStatus, string> = { open: "sky", in_progress: "navy", done: "growth", cancelled: "rose" };
const PAGE = 30;

/** صفحهٔ «نیازها»: اول فهرست؛ فرم ثبت فقط با «ثبت نیاز جدید» (آدرس ‎#new) در پنجره باز می‌شود. */
export default function RequestsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useApp();
  const confirm = useConfirm();
  const ops = can("pipeline.work");

  // فیلترهای فهرست در آدرس صفحه می‌مانند (لینک «نیازهای من» منو، برگشت از صفحهٔ نیاز، اشتراک لینک)
  const [params, setParams] = useSearchParams();
  const filter = (ops && ["unassigned", "me"].includes(params.get("assignee") ?? "") ? params.get("assignee") : "all") as "all" | "unassigned" | "me";
  const status = params.get("status") ?? "";
  // مسئول مشخص (غیر از میان‌برهای «بدون مسئول/من») و سازمان؛ فقط برای کارکنان عملیاتی
  const rawAssignee = params.get("assignee") ?? "";
  const personId = ops && /^[0-9a-f-]{36}$/i.test(rawAssignee) ? rawAssignee : "";
  const orgFilter = ops ? params.get("org") ?? "" : "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [q, setQ] = useState(params.get("q") ?? "");
  const setParam = (k: string, v: string | null) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (v) n.set(k, v); else n.delete(k);
    if (k !== "page") n.delete("page");
    return n;
  }, { replace: true, preventScrollReset: true });
  useEffect(() => {
    const t = setTimeout(() => { if ((params.get("q") ?? "") !== q.trim()) setParam("q", q.trim() || null); }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const listQs = new URLSearchParams({ paged: "1", limit: String(PAGE), offset: String((page - 1) * PAGE) });
  if (filter !== "all") listQs.set("assignee", filter);
  else if (personId) listQs.set("assignee", personId);
  if (orgFilter) listQs.set("orgId", orgFilter);
  if (status) listQs.set("status", status);
  if (params.get("q")) listQs.set("q", params.get("q")!);
  const list = useQuery({ queryKey: ["requests", "list", listQs.toString()], queryFn: () => api<RequestPageDto>(`/requests?${listQs}`), placeholderData: (prev) => prev });
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE));
  const filtered = !!(params.get("q") || status || filter !== "all" || personId || orgFilter);

  const assignees = useAssignees();
  const orgs = useQuery({ queryKey: ["organizations"], queryFn: () => api<{ id: number; name: string }[]>("/organizations"), enabled: ops, staleTime: 10 * 60_000 });
  const canAssign = can("requests.assign");
  const assign = useMutation({
    mutationFn: ({ id, assigneeId }: { id: number; assigneeId: string }) => api(`/requests/${id}/assign`, { method: "POST", body: { assigneeId, cascadeLeads: false } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["requests"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); toast("مسئول نیاز تغییر کرد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "اساین نشد", "danger"),
  });

  // اساین گروهی: انتخاب چند نیاز و سپردن همه به یک نفر
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulkTo, setBulkTo] = useState("");
  const [cascade, setCascade] = useState(false);
  const selectable = (list.data?.items ?? []).filter((r) => r.status !== "done" && r.status !== "cancelled");
  const allOnPage = selectable.length > 0 && selectable.every((r) => picked.has(r.id));
  const togglePick = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const togglePage = () => setPicked((s) => { const n = new Set(s); for (const r of selectable) { if (allOnPage) n.delete(r.id); else n.add(r.id); } return n; });
  const assignBulk = useMutation({
    mutationFn: () => api<{ assigned: number; unchanged: number; skipped: number; leadsMoved: number }>("/requests/assign-bulk", { method: "POST", body: { requestIds: [...picked], assigneeId: bulkTo, cascadeLeads: cascade } }),
    onSuccess: (r) => {
      for (const k of ["requests", "dashboard", "leads"]) qc.invalidateQueries({ queryKey: [k] });
      const name = assignees.data?.find((a) => a.id === bulkTo)?.name ?? "کارشناس";
      toast(`${faNum(r.assigned)} نیاز به ${name} سپرده شد${r.unchanged ? ` · ${faNum(r.unchanged)} از قبل با او بود` : ""}${r.leadsMoved ? ` · ${faNum(r.leadsMoved)} سرنخ منتقل شد` : ""}`, "success");
      setPicked(new Set()); setBulkTo("");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "اساین گروهی انجام نشد", "danger"),
  });

  // پنجرهٔ ثبت: با ‎#new در آدرس باز است؛ دکمهٔ «بازگشت» مرورگر/موبایل هم آن را می‌بندد
  const me = useMe();
  const newOpen = location.hash === "#new";
  const [dirty, setDirty] = useState(false);
  const openNew = () => navigate({ search: location.search, hash: "new" }, { state: { inPage: true } });
  const dropNew = () => {
    setDirty(false);
    if ((location.state as { inPage?: boolean } | null)?.inPage) navigate(-1);
    else navigate({ search: location.search, hash: "" }, { replace: true });
  };
  // بستن پنجره پیش‌نویس را نگه می‌دارد (فرم خودکار ذخیره می‌شود)؛ فقط «انصراف» صریح آن را دور می‌ریزد
  const closeNew = () => dropNew();
  const cancelNew = async () => {
    if (dirty && !(await confirm.yes({ title: "از ثبت نیاز منصرف می‌شوید؟", message: "پیش‌نویسی که پر کرده‌اید پاک می‌شود.", confirmLabel: "بله، پاک شود", danger: true }))) return;
    clearDraft(`new-request:${me.id}`);
    dropNew();
  };

  return (
    <section className="glass rounded-3xl p-4 sm:p-6" aria-labelledby="req-list-title">
      <header className="flex flex-wrap items-center gap-3">
        <h2 id="req-list-title" className="flex items-center gap-2 text-[16px] font-black text-navy-deep">
          <Inbox size={17} className="text-mint" /> {ops ? "همهٔ نیازها" : "نیازهای سازمان شما"}
          {list.data && <span className="text-[12px] font-bold text-mist">({faNum(list.data.total)})</span>}
        </h2>
        {can("requests.create") && (
          <button onClick={openNew} className="btn-triboon ms-auto whitespace-nowrap px-4 py-2.5 text-[12.5px]"><Plus size={15} strokeWidth={2.6} /> ثبت نیاز جدید</button>
        )}
      </header>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی عنوان یا کد نیاز" aria-label="جست‌وجوی نیاز" className="field rounded-full! py-2.5! pr-10! text-[12.5px]" />
        </div>
        <Select pill value={status} ariaLabel="وضعیت نیاز" onChange={(v) => setParam("status", v || null)}
          options={[{ value: "", label: "همهٔ وضعیت‌ها" }, { value: "active", label: "باز و در جریان" }, ...REQUEST_STATUSES.map((st) => ({ value: st, label: REQUEST_STATUS_LABELS[st] }))]} />
        {ops && (
          <Select pill value={orgFilter} ariaLabel="سازمان" onChange={(v) => setParam("org", v || null)}
            options={[{ value: "", label: "همهٔ سازمان‌ها" }, ...(orgs.data ?? []).map((o) => ({ value: String(o.id), label: o.name }))]} />
        )}
        {ops && (
          <Select pill value={personId} ariaLabel="مسئول مشخص" onChange={(v) => setParam("assignee", v || null)} placeholder="همهٔ مسئول‌ها"
            options={[{ value: "", label: "همهٔ مسئول‌ها" }, ...(assignees.data ?? []).map((a) => ({ value: a.id, label: a.name }))]} />
        )}
        {ops && (
          <div role="tablist" aria-label="مسئول" className="flex rounded-full border border-navy/10 bg-panel/70 p-1">
            {([["all", "همه"], ["unassigned", "بدون مسئول"], ["me", "سپرده به من"]] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={filter === id && !(id === "all" && personId)} onClick={() => setParam("assignee", id === "all" ? null : id)}
                className={`rounded-full px-3.5 py-1.5 text-[11.5px] font-extrabold transition ${filter === id && !(id === "all" && personId) ? "bg-mint/10 text-mint-deep" : "text-navy/80 hover:bg-surface/70"}`}>{label}</button>
            ))}
          </div>
        )}
      </div>

      <div className={`mt-4 space-y-2 transition-opacity ${list.isFetching && list.isPlaceholderData ? "opacity-60" : ""}`}>
        {list.isPending && <ListSkeleton rows={6} />}
        {list.isError && <p className="py-8 text-center text-[12px] font-bold text-rose-soft">فهرست بارگذاری نشد. <button onClick={() => list.refetch()} className="underline">تلاش دوباره</button></p>}
        {list.data?.items.length === 0 && (
          filtered ? (
            <EmptyHint icon={<Inbox size={20} />} text="نیازی با این فیلترها پیدا نشد" />
          ) : (
            <div className="space-y-3 py-6 text-center">
              <EmptyHint icon={<Inbox size={20} />} text="هنوز نیازی ثبت نشده." />
              {can("requests.create") && <button onClick={openNew} className="btn-triboon px-5 py-2.5 text-[12.5px]"><Plus size={15} /> ثبت اولین نیاز</button>}
            </div>
          )
        )}
        {canAssign && selectable.length > 0 && (
          <label className="flex w-fit cursor-pointer items-center gap-2 px-1 text-[11.5px] font-extrabold text-mist hover:text-navy">
            <input type="checkbox" checked={allOnPage} onChange={togglePage} className="size-4 accent-[var(--color-mint)]" />
            انتخاب همهٔ نیازهای این صفحه
          </label>
        )}
        {list.data?.items.map((r) => (
          <div key={r.id} className={`light-inset flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl p-3 transition sm:px-4 ${picked.has(r.id) ? "ring-2 ring-mint/50" : ""}`}>
            {canAssign && <input type="checkbox" checked={picked.has(r.id)} disabled={r.status === "done" || r.status === "cancelled"} onChange={() => togglePick(r.id)}
              aria-label={`انتخاب ${r.title}`} className="size-4 shrink-0 accent-[var(--color-mint)] disabled:opacity-30" />}
            <div className="min-w-[160px] flex-1">
              <Link to={`/request/${r.id}`} className="block max-w-full truncate text-start text-[13px] font-extrabold text-navy-deep hover:underline">{r.title}</Link>
              <div className="mt-0.5 truncate text-[10.5px] font-bold text-mist">
                {[r.product, r.organization, r.quantity, r.estimatedValue ? fmtShort(r.estimatedValue) : null, fmtDate(new Date(r.createdAt))].filter(Boolean).join(" · ")}
              </div>
            </div>
            {(r.priority === "high" || r.priority === "urgent") && <Chip tone={r.priority === "urgent" ? "rose" : "gold"}>{PRIORITY_LABELS[r.priority]}</Chip>}
            <Chip tone={STATUS_TONE[r.status]}>{REQUEST_STATUS_LABELS[r.status]}</Chip>
            {r.leads.won > 0 ? <Chip tone="growth">{faNum(r.leads.won)} توافق</Chip>
              : r.leads.active > 0 ? <Chip tone="gold">{faNum(r.leads.active)} سرنخ فعال</Chip>
              : <Chip tone="mist">{r.leads.total ? "سرنخ‌ها بسته شد" : "در انتظار کشف"}</Chip>}
            {ops && (canAssign ? (
              <Select pill value={r.assigneeId ?? ""} ariaLabel={`مسئول ${r.title}`} placeholder="بدون مسئول"
                onChange={(v) => v && assign.mutate({ id: r.id, assigneeId: v })}
                options={assigneeSelectOptions(assignees.data, { id: r.assigneeId, name: r.assignee }, "بدون مسئول")} />
            ) : (
              <HoverTip align="end" text="فقط مدیر تهاتر و مدیر سیستم می‌توانند مسئول نیاز را تعیین یا عوض کنند. برای تغییر، از آن‌ها بخواهید.">
                <span tabIndex={0} className="cursor-not-allowed rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-mint">
                  {r.assignee ? <Chip tone="vio">{r.assignee}</Chip> : <Chip tone="mist">بدون مسئول</Chip>}
                </span>
              </HoverTip>
            ))}
            <span className="flex shrink-0 items-center gap-1.5">
              <Link to={`/request/${r.id}`} aria-label={`پیگیری نیاز ${r.title}`} title="پیگیری نیاز"
                className="grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:bg-vio hover:text-ink"><ClipboardList size={14} /></Link>
              {ops && (
                <Link to={`/discovery?request=${r.id}`} aria-label={`کشف تأمین‌کننده برای ${r.title}`} title="کشف تأمین‌کننده"
                  className="grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:bg-mint hover:text-white"><Radar size={14} /></Link>
              )}
            </span>
          </div>
        ))}
      </div>

      {picked.size > 0 && (
        <div role="region" aria-label="اساین گروهی" className="popover sticky bottom-4 z-30 mt-4 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-2xl px-4 py-3">
          <span className="text-[12.5px] font-black text-navy-deep">{faNum(picked.size)} نیاز انتخاب شد</span>
          <div className="w-52 max-w-full">
            <Select pill value={bulkTo} onChange={setBulkTo} ariaLabel="سپردن به" placeholder="سپردن به…"
              options={[{ value: "", label: "سپردن به…" }, ...(assignees.data ?? []).map((a) => ({ value: a.id, label: a.name }))]} />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-bold text-mist">
            <input type="checkbox" checked={cascade} onChange={(e) => setCascade(e.target.checked)} className="size-4 accent-[var(--color-mint)]" />
            سرنخ‌های باز هم به او منتقل شود
          </label>
          <span className="ms-auto flex items-center gap-2">
            <button onClick={() => setPicked(new Set())} className="btn-ghost px-4 py-2 text-[12px]">لغو انتخاب</button>
            <button disabled={!bulkTo || assignBulk.isPending} onClick={() => assignBulk.mutate()} className="btn-triboon px-5 py-2 text-[12px] disabled:opacity-50">{assignBulk.isPending ? "در حال اساین…" : "اساین"}</button>
          </span>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="صفحه‌بندی نیازها" className="mt-5 flex items-center justify-between gap-2">
          <button disabled={page <= 1} onClick={() => setParam("page", String(page - 1))} className="btn-ghost px-3.5 py-2 text-[11.5px] disabled:opacity-40"><ChevronRight size={14} /> قبلی</button>
          <span className="text-[11.5px] font-bold text-mist">صفحهٔ {faNum(page)} از {faNum(pages)}</span>
          <button disabled={page >= pages} onClick={() => setParam("page", String(page + 1))} className="btn-ghost px-3.5 py-2 text-[11.5px] disabled:opacity-40">بعدی <ChevronLeft size={14} /></button>
        </nav>
      )}

      <Modal open={newOpen} onClose={closeNew} wide label="ثبت نیاز جدید">
        {newOpen && <NewRequestForm onDirty={setDirty} onCancel={() => void cancelNew()} onCreated={dropNew} />}
      </Modal>
    </section>
  );
}

const MAIN_PURPOSES = ["internal_need", "revenue", "personal"];

/** فرم ثبت نیاز (داخل پنجره). تیم تهاتر بعد از ثبت به کشف می‌رود؛ شرکت گروه به فهرست برمی‌گردد. */
function NewRequestForm({ onDirty, onCancel, onCreated }: { onDirty: (d: boolean) => void; onCancel: () => void; onCreated: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useApp();
  const ops = can("pipeline.work");

  const me = useMe();
  const draftKey = `new-request:${me.id}`;
  type Draft = { title: string; productId: string; qty: string; value: string; purpose: Purpose; priority: Priority; kind: RequestKind | ""; dueDate: string; orgId: string; description: string; links: LinkItem[] };
  const saved = useRef(readDraft<Draft>(draftKey)).current;
  const [restored, setRestored] = useState(!!saved);

  const [title, setTitle] = useState(saved?.title ?? "");
  const [productId, setProductId] = useState(saved?.productId ?? "");
  const [qty, setQty] = useState(saved?.qty ?? "");
  const [value, setValue] = useState(saved?.value ?? "");
  const [purpose, setPurpose] = useState<Purpose>(saved?.purpose ?? "");
  const purposes = useQuery({ queryKey: ["purposes"], queryFn: () => api<PurposeDto[]>("/catalog/purposes"), staleTime: 5 * 60_000 });
  const [priority, setPriority] = useState<Priority>(saved?.priority ?? "medium");
  const [kind, setKind] = useState<RequestKind | "">(saved?.kind ?? "");
  const [dueDate, setDueDate] = useState(saved?.dueDate ?? "");
  const [newPurpose, setNewPurpose] = useState<string | null>(null);
  const [orgId, setOrgId] = useState(saved?.orgId ?? "");
  const [err, setErr] = useState<ApiError | null>(null);
  const [description, setDescription] = useState(saved?.description ?? "");
  const [links, setLinks] = useState<LinkItem[]>(saved?.links ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [dup, setDup] = useState<{ id: number; code: string; title: string } | null>(null);
  const [lastPickedName, setLastPickedName] = useState("");

  const dirty = !!(title.trim() || productId || qty.trim() || value || orgId || description.trim() || links.length || files.length);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  // فقط وقتی چیزی غیر از پیش‌فرض‌ها پر شده ذخیره می‌شود
  useDraftSave(draftKey, { title, productId, qty, value, purpose, priority, kind, dueDate, orgId, description, links } satisfies Draft,
    !(dirty || purpose || kind || dueDate || priority !== "medium"));
  const resetAll = () => {
    clearDraft(draftKey); setRestored(false);
    setTitle(""); setProductId(""); setQty(""); setValue(""); setPurpose(""); setPriority("medium"); setKind(""); setDueDate(""); setOrgId(""); setDescription(""); setLinks([]);
  };

  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000, enabled: ops });
  // محصولات برای همه (شرکت گروه هم محصول را جست‌وجو و انتخاب می‌کند)
  const products = useQuery({ queryKey: ["catalog", "products"], queryFn: () => api<{ id: number; name: string; categoryId: number | null }[]>("/catalog/products"), staleTime: 10 * 60_000 });

  const create = useMutation({
    mutationFn: async (body: NewRequestBody) => {
      const r = await api<RequestItemDto>("/requests", { method: "POST", body });
      // پیوست‌ها بعد از ساخت نیاز آپلود می‌شوند؛ خطای یک فایل نباید ثبت نیاز را خراب کند
      let failed = 0;
      for (const f of files) { try { await uploadFile(`/requests/${r.id}/attachments`, f); } catch { failed++; } }
      return { r, failed };
    },
    onSuccess: ({ r, failed }) => {
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast(`نیاز «${r.title}» ثبت شد`, "success");
      if (failed) toast(`${faNum(failed)} پیوست آپلود نشد؛ از صفحهٔ نیاز دوباره امتحان کنید`, "danger");
      clearDraft(draftKey);
      onDirty(false);
      // آدرس ‎#new جایگزین می‌شود تا «بازگشت» از کشف دوباره فرم خالی را باز نکند
      if (ops) navigate(`/discovery?request=${r.id}`, { replace: true });
      else onCreated();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409 && e.body?.duplicate) { setDup(e.body.duplicate as { id: number; code: string; title: string }); setErr(null); return; }
      setErr(e instanceof ApiError ? e : new ApiError(0, "ثبت نشد"));
    },
  });

  const createProduct = async (name: string) => {
    const p = await api<{ id: number; name: string; categoryId: number | null; existing: boolean }>("/catalog/products", { method: "POST", body: { name } });
    await qc.invalidateQueries({ queryKey: ["suppliers", "filters"] });
    await qc.invalidateQueries({ queryKey: ["catalog", "products"] });
    toast(p.existing ? `«${p.name}» از قبل در فهرست بود` : `محصول «${p.name}» اضافه شد`, p.existing ? "info" : "success");
    return { value: String(p.id), label: p.name };
  };
  const createOrg = async (name: string) => {
    const o = await api<{ id: number; name: string; existing: boolean }>("/catalog/organizations", { method: "POST", body: { name } });
    await qc.invalidateQueries({ queryKey: ["suppliers", "filters"] });
    toast(o.existing ? `«${o.name}» از قبل در فهرست بود` : `شرکت «${o.name}» اضافه شد`, o.existing ? "info" : "success");
    return { value: String(o.id), label: o.name };
  };

  const addPurpose = async () => {
    const label = (newPurpose ?? "").trim();
    if (label.length < 2) return;
    try {
      const p = await api<{ key: string; label: string; existing: boolean }>("/catalog/purposes", { method: "POST", body: { label } });
      await qc.invalidateQueries({ queryKey: ["purposes"] });
      setPurpose(p.key); setNewPurpose(null);
      toast(p.existing ? `«${p.label}» از قبل در فهرست بود` : `هدف «${p.label}» اضافه شد`, p.existing ? "info" : "success");
    } catch (e) { toast(e instanceof ApiError ? e.message : "افزودن نشد", "danger"); }
  };

  const pickProduct = (v: string, label?: string) => {
    setProductId(v);
    setDup(null);
    const p = products.data?.find((x) => String(x.id) === v) ?? (v && label ? { id: Number(v), name: label } : undefined);
    // عنوان فقط وقتی خالی است یا خودمان قبلاً پرش کرده‌ایم جایگزین می‌شود
    if (p && (!title.trim() || title === lastPickedName)) { setTitle(p.name); setLastPickedName(p.name); }
  };

  const submit = (e: React.FormEvent, allowDuplicate = false) => {
    e.preventDefault();
    setErr(null);
    create.mutate({
      description: description.trim() || null, links: links.map((l) => ({ url: l.url, title: l.title })), ...(allowDuplicate ? { allowDuplicate: true } : {}),
      title: title.trim(), ...(purpose ? { purpose } : {}), priority, kind: kind || null, dueDate: dueDate || null,
      productId: productId ? Number(productId) : null,
      quantity: qty.trim() || null,
      estimatedValue: parseToman(value) || null,
      organizationId: ops && orgId ? Number(orgId) : null,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="pe-10">
        <h2 className="flex items-center gap-2 text-[17px] font-black text-navy-deep"><SquarePen size={18} className="text-mint" /> ثبت نیاز جدید</h2>
        <p className="mt-1 text-[11.5px] font-bold leading-6 text-mist">
          {ops ? "نیاز را ثبت کنید تا در «کشف تأمین‌کننده» برایش تأمین‌کننده پیدا و به پایپ‌لاین اضافه شود."
            : "نیاز برای سازمان شما ثبت می‌شود و تیم تهاتر تأمین‌کننده را پیدا می‌کند."}
        </p>
      </div>

      {restored && (
        <div role="status" className="flex items-center gap-3 rounded-xl bg-gold/10 px-3 py-2 text-[11.5px] font-bold text-gold-deep">
          پیش‌نویس قبلی شما بازیابی شد.
          <button type="button" onClick={resetAll} className="ms-auto underline">پاک‌کردن و شروع از نو</button>
        </div>
      )}
      <Field label="عنوان نیاز" required error={err?.fields?.title}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="field" placeholder="مثلاً: میکروفون برای استودیو" autoFocus />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="اولویت">
          <ChipChoice value={priority} onChange={(v) => setPriority(v as Priority)} ariaLabel="اولویت نیاز" tone="priority"
            options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))} />
        </Field>
        <Field label="نوع" hint="اختیاری">
          <ChipChoice value={kind} onChange={(v) => setKind(v as RequestKind | "")} ariaLabel="نوع نیاز" allowClear
            options={REQUEST_KINDS.map((k) => ({ value: k, label: REQUEST_KIND_LABELS[k] }))} />
        </Field>
      </div>

      <div className={`grid gap-3 ${ops ? "sm:grid-cols-2" : ""}`}>
        <Field label="محصول" hint="اختیاری">
          <Combobox value={productId} onChange={pickProduct} placeholder="انتخاب یا جست‌وجوی محصول" emptyLabel="— بدون محصول —" createNoun="محصول" ariaLabel="محصول"
            options={(products.data ?? []).map((p) => ({ value: String(p.id), label: p.name }))} onCreate={createProduct} />
        </Field>
        {ops && (
          <Field label="شرکت درخواست‌دهنده" hint="اختیاری">
            <Combobox value={orgId} onChange={setOrgId} placeholder="انتخاب یا جست‌وجوی شرکت" emptyLabel="— بدون شرکت —" createNoun="شرکت" ariaLabel="شرکت درخواست‌دهنده"
              options={(filters.data?.organizations ?? []).map((o) => ({ value: String(o.id), label: o.name }))} onCreate={createOrg} />
          </Field>
        )}
      </div>
      {productId && <p className="-mt-1 text-[10.5px] font-bold leading-5 text-mist">محصول فقط برای دسته‌بندی است؛ کشف تأمین‌کننده با عنوان نیاز جست‌وجو می‌کند، پس عنوان را دقیق بنویسید.</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="مقدار / حجم" hint="اختیاری"><input value={qty} onChange={(e) => setQty(e.target.value)} className="field" placeholder="مثلاً ۱۲ عدد" /></Field>
        <Field label="ارزش برآوردی" hint="اختیاری" error={err?.fields?.estimatedValue}>
          <div className="relative">
            <input value={value} onChange={(e) => setValue(fmtInput(e.target.value))} inputMode="numeric" dir="ltr" className="field pr-16 text-left" placeholder="۴۵۰٬۰۰۰٬۰۰۰" />
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-[11.5px] font-extrabold text-mist">تومان</span>
          </div>
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="تاریخ تحویل مدنظر" hint="اختیاری" error={err?.fields?.dueDate}>
          <JalaliDateInput value={dueDate} onChange={setDueDate} showPeriod={false} />
        </Field>
        <div>
          <span className="mb-1.5 block text-[12px] font-extrabold text-navy">میان‌بر</span>
          <div className="flex flex-wrap gap-1.5">
            {[["تا یک هفته", 7], ["تا دو هفته", 14], ["تا یک ماه", 30]].map(([l, n]) => (
              <button key={l} type="button" onClick={() => setDueDate(tehranIsoDate(new Date(Date.now() + Number(n) * 86_400_000)))}
                className="rounded-full border border-navy/12 bg-panel px-3.5 py-2 text-[11.5px] font-extrabold text-navy/80 transition hover:text-navy">{l}</button>
            ))}
            {dueDate && (
              <button type="button" onClick={() => setDueDate("")} aria-label="پاک‌کردن تاریخ" title="پاک‌کردن تاریخ"
                className="grid size-[34px] place-items-center rounded-full border border-navy/12 bg-panel text-mist transition hover:border-rose-soft/50 hover:text-rose-soft"><X size={14} /></button>
            )}
          </div>
        </div>
      </div>

      <Field label="هدف" hint="اختیاری">
        {(() => {
          // سه هدف اصلی همیشه دیده می‌شوند؛ بقیه پشت «هدف جدید» هستند (هدفِ انتخاب‌شده از آن‌ها هم بیرون می‌ماند تا معلوم باشد)
          const all = purposes.data ?? [];
          const main = all.filter((p) => MAIN_PURPOSES.includes(p.key));
          const extras = all.filter((p) => !MAIN_PURPOSES.includes(p.key));
          const shown = [...main, ...extras.filter((p) => p.key === purpose)];
          const chip = (p: PurposeDto, afterPick?: () => void) => (
            <button key={p.key} type="button" role="checkbox" aria-checked={purpose === p.key}
              onClick={() => { setPurpose(purpose === p.key ? "" : p.key); afterPick?.(); }}
              className={`rounded-full border px-3.5 py-1.5 text-[11.5px] font-extrabold transition ${purpose === p.key ? "border-mint bg-mint text-white" : "border-navy/12 bg-panel text-navy/80 hover:text-navy"}`}>
              {p.label}
            </button>
          );
          const open = newPurpose !== null;
          return (
            <>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="هدف نیاز">
                {shown.map((p) => chip(p))}
                {(ops || extras.length > 0) && (
                  <button type="button" onClick={() => setNewPurpose(open ? null : "")} aria-expanded={open}
                    className="flex items-center gap-1 rounded-full border border-dashed border-navy/25 px-3 py-1.5 text-[11.5px] font-extrabold text-navy/70 transition hover:text-navy">
                    <Plus size={12} /> {ops ? "هدف جدید" : "سایر"}
                  </button>
                )}
              </div>
              {open && (
                <div className="mt-2 space-y-2 rounded-2xl border border-navy/10 bg-surface/40 p-3">
                  {extras.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">{extras.map((p) => chip(p, () => setNewPurpose(null)))}</div>
                  )}
                  {ops && (
                    <div className="flex items-center gap-1.5">
                      <input autoFocus value={newPurpose} onChange={(e) => setNewPurpose(e.target.value)} maxLength={40} placeholder="نام هدفِ جدید"
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addPurpose(); } if (e.key === "Escape") setNewPurpose(null); }}
                        className="field w-44 !py-1.5 text-[11.5px]" />
                      <button type="button" onClick={() => void addPurpose()} disabled={newPurpose.trim().length < 2} className="btn-triboon px-3 py-1.5 text-[11.5px] disabled:opacity-50">ساخت و انتخاب</button>
                    </div>
                  )}
                </div>
              )}
            </>
          );
        })()}
      </Field>

      <Field label="توضیحات بیشتر" hint="اختیاری" error={err?.fields?.description}>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={4000} className="field resize-y text-[12.5px]" placeholder="مشخصات، برند مدنظر، شرایط تحویل و هر چیزی که تیم تهاتر باید بداند" />
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="لینک‌های مرجع" hint="اختیاری">
          <LinksEditor links={links} onChange={setLinks} />
        </Field>
        <Field label="عکس و فایل" hint="اختیاری">
          <PendingFiles files={files} onRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))} />
          <FilePicker files={files} onAdd={(f) => setFiles((x) => [...x, ...f])} busy={create.isPending} />
        </Field>
      </div>

      {dup && (
        <div className="rounded-2xl border border-gold/40 bg-gold/10 p-3 text-[12px] font-bold text-gold-deep">
          نیاز بازِ مشابهی از قبل هست: <button type="button" onClick={() => navigate(`/request/${dup.id}`)} className="underline">{dup.title}</button>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => navigate(`/request/${dup.id}`)} className="btn-ghost px-3 py-1.5 text-[11.5px]">دیدن همان نیاز</button>
            <button type="button" onClick={(e) => submit(e, true)} className="btn-triboon px-3 py-1.5 text-[11.5px]">بازهم نیاز جدید ثبت شود</button>
          </div>
        </div>
      )}

      {err && <p role="alert" className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}
      <div className="sticky -bottom-5 z-10 -mx-5 -mb-5 flex gap-2.5 border-t border-navy/10 bg-panel/95 px-5 py-3 backdrop-blur sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
        <button disabled={create.isPending || title.trim().length < 2} className="btn-triboon flex-1 justify-center py-3 text-[13px] disabled:opacity-50">
          {create.isPending ? "در حال ثبت…" : ops ? "ثبت نیاز و رفتن به کشف" : "ثبت نیاز"}
        </button>
        <button type="button" onClick={onCancel} className="btn-ghost px-5 py-3 text-[12.5px]">انصراف</button>
      </div>
    </form>
  );
}
