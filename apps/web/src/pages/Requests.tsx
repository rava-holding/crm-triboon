import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Inbox, Plus, Radar, Search, SquarePen, UserRoundPlus, Users, X, ListFilter, ArrowUp, ArrowDown, ArrowUpDown, Sparkles, Loader2 } from "lucide-react";
import {
  REQUEST_STATUSES, tehranIsoDate, REQUEST_STATUS_LABELS, faNum, fmtDate, fmtInput, fmtShort, parseToman, formatRequestProgress, requestPrimaryHref,
  type NewRequestBody, type Priority, type Purpose, type PurposeDto, type RequestKind, PRIORITIES, PRIORITY_LABELS, REQUEST_KINDS, REQUEST_KIND_LABELS, type RequestItemDto, type RequestPageDto, type RequestStatus, type SupplierFiltersDto,
} from "@triboon/shared";
import { api, ApiError, uploadFile } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { clearDraft, readDraft, useDraftSave } from "../lib/draft";
import { useApp } from "../lib/store";
import { assigneeSelectOptions, useAssignees } from "../lib/assignees";
import { ProductCategoryPick, ProductPicker, categoryOptions, type ProductLite } from "../components/CatalogParts";
import { Avatar, colorFor, Chip, ChipChoice, PRIORITY_TONE, Combobox, EmptyHint, Field, FormActions, MoneyInput, HoverTip, Modal, Popover, Select, ListSkeleton } from "../components/ui";
import { useConfirm } from "../components/ConfirmDialog";
import { JalaliDateInput } from "../components/JalaliDateInput";
import { FilePicker, LinksEditor, PendingFiles, type LinkItem } from "../components/RequestExtras";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";

const STATUS_TONE: Record<RequestStatus, string> = { open: "sky", in_progress: "navy", done: "growth", cancelled: "rose" };
const PAGE = 30;
const MIN_SUGGEST_TITLE = 2;

/** سرستون قابل‌مرتب‌سازی؛ فلش فقط روی ستون فعال یا با هاور دیده می‌شود. */
function SortHead({ id, label, sortKey, dir, onSort }: { id: string; label: string; sortKey: string; dir: "asc" | "desc"; onSort: (k: string) => void }) {
  const on = sortKey === id;
  return (
    <button type="button" role="columnheader" aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : "none"} onClick={() => onSort(id)}
      className={`group/sort flex w-fit items-center gap-1 rounded-md py-0.5 text-start transition-colors hover:text-navy ${on ? "text-mint-deep" : ""}`}>
      {label}
      {on ? (dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />) : <ArrowUpDown size={12} className="opacity-0 transition-opacity group-hover/sort:opacity-60 group-focus-visible/sort:opacity-60" />}
    </button>
  );
}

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
  const priority = (PRIORITIES as readonly string[]).includes(params.get("priority") ?? "") ? params.get("priority")! : "";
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
  if (priority) listQs.set("priority", priority);
  if (params.get("q")) listQs.set("q", params.get("q")!);
  const sortKey = (SORT_KEYS as readonly string[]).includes(params.get("sort") ?? "") ? params.get("sort")! : "";
  const sortDir = params.get("dir") === "desc" ? "desc" : "asc";
  if (sortKey) { listQs.set("sort", sortKey); listQs.set("dir", sortDir); }
  /** کلیک روی سرستون: صعودی ← نزولی ← بدون مرتب‌سازی (جدیدترین اول) */
  const cycleSort = (key: string) => {
    const n = new URLSearchParams(params);
    if (sortKey !== key) { n.set("sort", key); n.set("dir", "asc"); }
    else if (sortDir === "asc") n.set("dir", "desc");
    else { n.delete("sort"); n.delete("dir"); }
    n.delete("page");
    setParams(n, { replace: true });
  };
  const list = useQuery({ queryKey: ["requests", "list", listQs.toString()], queryFn: () => api<RequestPageDto>(`/requests?${listQs}`), placeholderData: (prev) => prev });
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE));
  const inArchive = status === "archived";
  const filtered = !!(params.get("q") || (status && !inArchive) || priority || filter !== "all" || personId || orgFilter || inArchive);

  const assignees = useAssignees();
  const orgs = useQuery({ queryKey: ["organizations"], queryFn: () => api<{ id: number; name: string }[]>("/organizations"), enabled: ops, staleTime: 10 * 60_000 });
  const canAssign = can("requests.assign");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterBtn = useRef<HTMLButtonElement>(null);
  // فیلدهای پنل؛ مسئول عمداً جدا (Me mode و آیکون مسئول) است
  const [draft, setDraft] = useState<string[]>([]);
  const fieldDefs = [
    { key: "status", param: "status", label: "وضعیت", value: inArchive ? "" : status, options: [{ value: "active", label: "باز و در جریان" }, ...REQUEST_STATUSES.map((st) => ({ value: st, label: REQUEST_STATUS_LABELS[st] }))] },
    ...(ops ? [{ key: "org", param: "org", label: "سازمان", value: orgFilter, options: (orgs.data ?? []).map((o) => ({ value: String(o.id), label: o.name })) }] : []),
    { key: "priority", param: "priority", label: "اولویت", value: priority, options: PRIORITIES.map((pr) => ({ value: pr, label: PRIORITY_LABELS[pr] })) },
  ];
  const panelFields = fieldDefs.filter((f) => f.value || draft.includes(f.key));
  const freeFields = fieldDefs.filter((f) => !f.value && !draft.includes(f.key));
  const activeFilters = fieldDefs.filter((f) => f.value).length;
  const removeField = (key: string, param: string) => { setDraft((d) => d.filter((k) => k !== key)); setParam(param, null); };
  const clearPanel = () => { setDraft([]); setParams((p) => { const n = new URLSearchParams(p); for (const k of ["status", "org", "priority", "page"]) n.delete(k); return n; }, { replace: true }); };
  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => api(`/requests/${id}`, { method: "PATCH", body: { status } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["requests"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "تغییر وضعیت انجام نشد", "danger"),
  });
  const assign = useMutation({
    mutationFn: ({ id, assigneeId }: { id: number; assigneeId: string }) => api(`/requests/${id}/assign`, { method: "POST", body: { assigneeId, cascadeLeads: false } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["requests"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); toast("مسئول نیاز تغییر کرد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "اساین نشد", "danger"),
  });

  // اساین گروهی: انتخاب چند نیاز و سپردن همه به یک نفر
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulkTo, setBulkTo] = useState("");
  const [cascade, setCascade] = useState(false);
  // آرشیو و بازگردانی برای همهٔ نیازها ممکن است؛ اساین گروهی خودش نیازهای بسته را رد می‌کند
  const selectable = list.data?.items ?? [];
  const allOnPage = selectable.length > 0 && selectable.every((r) => picked.has(r.id));
  const togglePick = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const togglePage = () => setPicked((s) => { const n = new Set(s); for (const r of selectable) { if (allOnPage) n.delete(r.id); else n.add(r.id); } return n; });
  const archiveBulk = useMutation({
    mutationFn: (archived: boolean) => api<{ changed: number }>("/requests/archive-bulk", { method: "POST", body: { requestIds: [...picked], archived } }),
    onSuccess: (r, archived) => {
      for (const k of ["requests", "dashboard", "leads"]) qc.invalidateQueries({ queryKey: [k] });
      toast(archived ? `${faNum(r.changed)} نیاز آرشیو شد — در تب «آرشیو» می‌بینید` : `${faNum(r.changed)} نیاز از آرشیو درآمد`, "success");
      setPicked(new Set());
      if (archived && r.changed > 0) setParam("status", "archived");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const askArchiveBulk = async () => {
    const ok = await confirm.yes({ title: `${faNum(picked.size)} نیاز آرشیو شود؟`, message: "نیازها از فهرست فعال و آمار داشبورد پنهان می‌شوند؛ سرنخ‌ها و سابقه می‌مانند. بعد از آرشیو به تب «آرشیو» منتقل می‌شوید.", confirmLabel: "بله، آرشیو شوند" });
    if (ok) archiveBulk.mutate(true);
  };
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
  const meOn = filter === "me" || personId === me.id;
  const otherPerson = personId && personId !== me.id ? personId : "";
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

  // ستون‌های جدول؛ تیک انتخاب فقط با هاور/فوکوس دیده می‌شود، مگر وقتی انتخاب فعال است یا دستگاه لمسی است
  const cols = [canAssign && "20px", "minmax(0,1fr)", "150px", "120px", ops && "44px", ops ? "76px" : "40px"].filter(Boolean).join(" ");
  const showChecks = picked.size > 0 ? "opacity-100" : "opacity-0 [@media(hover:none)]:opacity-100";
  return (
    <section className="glass rounded-3xl p-4 sm:p-6" aria-labelledby="req-list-title">
      <header className="flex flex-wrap items-center gap-3">
        <h2 id="req-list-title" className="flex items-center gap-2 text-[16px] font-black text-navy-deep">
          <Inbox size={17} className="text-mint" />
          {inArchive ? "نیازهای آرشیو‌شده" : ops ? "همهٔ نیازها" : "نیازهای سازمان شما"}
          {list.data && <span className="text-[12px] font-bold text-mist">({faNum(list.data.total)})</span>}
        </h2>
        {can("requests.create") && !(list.data?.items.length === 0 && !filtered) && (
          <button onClick={openNew} className="btn-triboon ms-auto whitespace-nowrap px-4 py-2.5 text-[12.5px]"><Plus size={15} strokeWidth={2.6} /> ثبت نیاز جدید</button>
        )}
      </header>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="flex shrink-0 rounded-full bg-surface/90 p-0.5 ring-1 ring-navy/8" role="tablist" aria-label="نمای فهرست نیاز">
          <button type="button" role="tab" aria-selected={!inArchive} onClick={() => inArchive && setParam("status", null)}
            className={`rounded-full px-3.5 py-1.5 text-[11.5px] font-extrabold transition ${!inArchive ? "bg-mint/15 text-mint-deep shadow-sm" : "text-mist hover:text-navy"}`}>
            فعال
          </button>
          <button type="button" role="tab" aria-selected={inArchive} onClick={() => !inArchive && setParam("status", "archived")}
            className={`flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[11.5px] font-extrabold transition ${inArchive ? "bg-mint/15 text-mint-deep shadow-sm" : "text-mist hover:text-navy"}`}>
            <Archive size={12} /> آرشیو
          </button>
        </div>
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی عنوان یا کد نیاز" aria-label="جست‌وجوی نیاز" className="field rounded-full! py-2.5! pr-10! text-[12.5px]" />
        </div>
        {ops && (
          <HoverTip text={meOn ? "نمایش همهٔ نیازها" : "فقط نیازهای من"}>
            {/* فقط آواتار؛ خاموش = کم‌رنگ و خاکستری، روشن = رنگی با حلقه */}
            <button type="button" aria-pressed={meOn} aria-label="فقط نیازهای من" onClick={() => setParam("assignee", meOn ? null : "me")}
              className={`grid size-10 shrink-0 place-items-center rounded-full transition ${meOn ? "ring-2 ring-mint ring-offset-2 ring-offset-panel" : "bg-surface opacity-55 grayscale hover:opacity-90 hover:grayscale-0"}`}>
              <Avatar name={me.name} color={colorFor(me.name)} size={meOn ? 40 : 30} tip={false} />
            </button>
          </HoverTip>
        )}
        {ops && (
          <HoverTip align="end" text={otherPerson ? `مسئول: ${assignees.data?.find((a) => a.id === otherPerson)?.name ?? ""}` : filter === "unassigned" ? "فقط نیازهای بدون مسئول" : "فیلتر بر اساس مسئول"}>
            <span>
              <Select value={personId || (filter === "unassigned" ? "unassigned" : filter === "me" ? me.id : "")} ariaLabel="فیلتر بر اساس مسئول" placeholder="مسئول"
                // مثل ClickUp: همیشه آیکون افراد؛ فقط وقتی کسی غیر از خود کاربر (یا «بدون مسئول») انتخاب شده روشن می‌شود و آواتارش کنارش می‌آید
                iconTrigger={(() => {
                  const who = assignees.data?.find((a) => a.id === otherPerson);
                  return <span className="flex items-center gap-1.5"><Users size={15} />{who && <Avatar name={who.name} color={colorFor(who.name)} size={24} tip={false} />}</span>;
                })()}
                className={otherPerson || filter === "unassigned"
                  ? "h-10! w-auto! min-w-10! gap-1.5 px-2.5! bg-vio/15! text-vio! ring-1 ring-vio/60 hover:bg-vio/25!"
                  : "size-10!"}
                // انتخاب خودِ کاربر همان «فقط نیازهای من» است تا آواتار بالای فهرست روشن شود
                onChange={(v) => setParam("assignee", v === me.id ? "me" : v || null)}
                options={[{ value: "", label: "همهٔ مسئول‌ها" }, { value: "unassigned", label: "بدون مسئول" }, ...(assignees.data ?? []).map((a) => ({ value: a.id, label: a.name, avatar: a.name }))]} />
            </span>
          </HoverTip>
        )}
        <button ref={filterBtn} type="button" aria-haspopup="dialog" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)}
          className={`flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[12px] font-extrabold transition ${activeFilters ? "bg-mint/10 text-mint-deep ring-1 ring-mint/40" : "bg-surface text-mist hover:bg-vio hover:text-ink"}`}>
          <ListFilter size={15} />
          {activeFilters ? `${faNum(activeFilters)} فیلتر` : "فیلتر"}
        </button>
        <Popover open={filtersOpen} onClose={() => setFiltersOpen(false)} anchor={filterBtn} label="فیلترها" width={300}>
          {panelFields.length > 0 && (
            <div className="space-y-1.5">
              {panelFields.map((f) => (
                <div key={f.key} className="grid grid-cols-[58px_minmax(0,1fr)_24px] items-center gap-1.5">
                  <span className="truncate text-[11.5px] font-extrabold text-mist">{f.label}</span>
                  <Select value={f.value} ariaLabel={`مقدار ${f.label}`} placeholder="انتخاب…" onChange={(v) => setParam(f.param, v || null)}
                    options={f.options} pill className="w-full! max-w-none! py-1.5!" />
                  <button type="button" onClick={() => removeField(f.key, f.param)} aria-label={`حذف فیلتر ${f.label}`}
                    className="grid size-6 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-rose-soft"><X size={13} /></button>
                </div>
              ))}
            </div>
          )}
          <div className={`flex items-center justify-between ${panelFields.length > 0 ? "mt-2.5" : ""}`}>
            {freeFields.length > 0 ? (
              <Select value="" ariaLabel="افزودن فیلتر" placeholder="افزودن فیلتر" onChange={(v) => v && setDraft((d) => [...d, v])}
                iconTrigger={<span className="flex items-center gap-1 text-[11.5px] font-extrabold"><Plus size={13} /> افزودن فیلتر</span>}
                className="h-7! w-auto! px-2.5!"
                options={freeFields.map((f) => ({ value: f.key, label: f.label }))} />
            ) : <span />}
            {(activeFilters > 0 || draft.length > 0) && <button type="button" onClick={clearPanel} className="text-[11px] font-extrabold text-mist hover:text-rose-soft">پاک‌کردن همه</button>}
          </div>
        </Popover>
      </div>

      <div className={`mt-4 space-y-2 transition-opacity ${list.isFetching && list.isPlaceholderData ? "opacity-60" : ""}`}>
        {list.isPending && <ListSkeleton rows={6} />}
        {list.isError && <p className="py-8 text-center text-[12px] font-bold text-rose-soft">فهرست بارگذاری نشد. <button onClick={() => list.refetch()} className="underline">تلاش دوباره</button></p>}
        {list.data?.items.length === 0 && (
          filtered && !inArchive ? (
            <EmptyHint icon={<Inbox size={20} />} text="نیازی با این فیلترها پیدا نشد" />
          ) : inArchive ? (
            <EmptyHint icon={<Archive size={20} />} text="نیازی در آرشیو نیست. با انتخاب نیازها و آیکون آرشیو پایین صفحه، آن‌ها را اینجا می‌بینید." />
          ) : (
            <div className="space-y-3 py-6 text-center">
              <EmptyHint icon={<Inbox size={20} />} text="هنوز نیازی ثبت نشده." />
              {can("requests.create") && <button onClick={openNew} className="btn-triboon px-5 py-2.5 text-[12.5px]"><Plus size={15} /> ثبت اولین نیاز</button>}
            </div>
          )
        )}
        {!!list.data?.items.length && (
          <div className="group/tbl space-y-2" style={{ "--cols": cols } as React.CSSProperties}>
            <div className="hidden items-center gap-x-3 px-3 text-[10.5px] font-black text-mist sm:px-4 md:grid md:[grid-template-columns:var(--cols)]" role="row">
              {canAssign && (
                <input type="checkbox" checked={allOnPage} disabled={selectable.length === 0} onChange={togglePage} aria-label="انتخاب همهٔ نیازهای این صفحه"
                  className="size-4 accent-[var(--color-mint)] disabled:opacity-30" />
              )}
              <SortHead id="title" label="نیاز" sortKey={sortKey} dir={sortDir} onSort={cycleSort} />
              <SortHead id="status" label="وضعیت" sortKey={sortKey} dir={sortDir} onSort={cycleSort} />
              <SortHead id="progress" label="پیشرفت" sortKey={sortKey} dir={sortDir} onSort={cycleSort} />
              {ops && <SortHead id="assignee" label="مسئول" sortKey={sortKey} dir={sortDir} onSort={cycleSort} />}
              <span className="sr-only">عملیات</span>
            </div>
            {list.data.items.map((r) => (
              <div key={r.id} role="row" className={`group/row light-inset flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl p-3 transition sm:px-4 md:grid md:[grid-template-columns:var(--cols)] ${picked.has(r.id) ? "ring-2 ring-mint/50" : ""}`}>
                {canAssign && <input type="checkbox" checked={picked.has(r.id)} disabled={r.status === "done" || r.status === "cancelled"} onChange={() => togglePick(r.id)}
                  aria-label={`انتخاب ${r.title}`}
                  className={`size-4 shrink-0 accent-[var(--color-mint)] transition-opacity focus-visible:opacity-100 disabled:opacity-30 group-hover/row:opacity-100 group-focus-within/row:opacity-100 ${picked.has(r.id) ? "opacity-100" : showChecks}`} />}
                {/* کل خانهٔ ستون «نیاز» (تا لبه‌های ردیف) لینک است، نه فقط متن عنوان */}
                <Link to={requestPrimaryHref(r)} aria-label={r.title} className="-my-3 flex min-w-[160px] flex-1 flex-col justify-center self-stretch py-3 text-start md:min-w-0">
                  <span className="block max-w-full truncate text-[13px] font-extrabold text-navy-deep group-hover/row:underline">{r.title}</span>
                  <span className="mt-0.5 block truncate text-[10.5px] font-bold text-mist">
                    {[r.products.length > 1 ? `${r.products[0].name} و ${faNum(r.products.length - 1)} مورد دیگر` : r.product, r.organization, r.quantity, r.estimatedValue ? fmtShort(r.estimatedValue) : null, fmtDate(new Date(r.createdAt))].filter(Boolean).join(" · ")}
                  </span>
                </Link>
                <span className="flex flex-wrap items-center gap-1.5">
                  {canAssign ? (
                    <HoverTip text="تغییر وضعیت">
                      <span>
                        <Select value={r.status} ariaLabel={`وضعیت ${r.title}`} onChange={(v) => v !== r.status && setStatus.mutate({ id: r.id, status: v })}
                          iconTrigger={<Chip tone={STATUS_TONE[r.status]}>{REQUEST_STATUS_LABELS[r.status]}<ChevronDown size={10} className="opacity-60" /></Chip>}
                          className="size-auto! rounded-full! bg-transparent! hover:bg-transparent!"
                          options={REQUEST_STATUSES.map((st) => ({ value: st, label: REQUEST_STATUS_LABELS[st] }))} />
                      </span>
                    </HoverTip>
                  ) : <Chip tone={STATUS_TONE[r.status]}>{REQUEST_STATUS_LABELS[r.status]}</Chip>}
                  {r.archivedAt && <Chip tone="mist"><Archive size={10} /> آرشیو</Chip>}
                  {(r.priority === "high" || r.priority === "urgent") && <Chip tone={PRIORITY_TONE[r.priority]}>{PRIORITY_LABELS[r.priority]}</Chip>}
                </span>
                <span>
                  {(() => { const p = formatRequestProgress(r); return <Chip tone={p.tone}>{p.label}</Chip>; })()}
                </span>
                {ops && (canAssign ? (
                  <HoverTip align="end" text={r.assignee ? `مسئول: ${r.assignee}` : "بدون مسئول؛ برای انتخاب کلیک کنید"}>
                    <span>
                      <Select value={r.assigneeId ?? ""} ariaLabel={`مسئول ${r.title}`} placeholder="بدون مسئول"
                        iconTrigger={r.assignee ? <Avatar name={r.assignee} color={colorFor(r.assignee)} size={26} tip={false} /> : <UserRoundPlus size={14} />}
                        onChange={(v) => v && assign.mutate({ id: r.id, assigneeId: v })}
                        options={assigneeSelectOptions(assignees.data, { id: r.assigneeId, name: r.assignee }, "بدون مسئول")} />
                    </span>
                  </HoverTip>
                ) : (
                  <HoverTip align="end" text="فقط مدیر تهاتر و مدیر سیستم می‌توانند مسئول نیاز را تعیین یا عوض کنند. برای تغییر، از آن‌ها بخواهید.">
                    <span tabIndex={0} className="cursor-not-allowed rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-mint">
                      {r.assignee ? <Chip tone="vio">{r.assignee}</Chip> : <Chip tone="mist">بدون مسئول</Chip>}
                    </span>
                  </HoverTip>
                ))}
                <span className="flex shrink-0 items-center justify-end gap-1.5 transition-opacity opacity-0 focus-within:opacity-100 group-hover/row:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100">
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
        )}
      </div>

      {picked.size > 0 && (
        <div role="region" aria-label="اساین گروهی" className="popover sticky bottom-4 z-30 mt-4 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-2xl px-4 py-3">
          <span className="text-[12.5px] font-black text-navy-deep">{faNum(picked.size)} نیاز انتخاب شد</span>
          {!inArchive && <div className="w-52 max-w-full">
            <Select pill value={bulkTo} onChange={setBulkTo} ariaLabel="سپردن به" placeholder="سپردن به…"
              options={[{ value: "", label: "سپردن به…" }, ...(assignees.data ?? []).map((a) => ({ value: a.id, label: a.name, avatar: a.name }))]} />
          </div>}
          {!inArchive && <label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-bold text-mist">
            <input type="checkbox" checked={cascade} onChange={(e) => setCascade(e.target.checked)} className="size-4 accent-[var(--color-mint)]" />
            سرنخ‌های باز هم به او منتقل شود
          </label>}
          <span className="ms-auto flex items-center gap-2">
            <button onClick={() => setPicked(new Set())} className="btn-ghost px-4 py-2 text-[12px]">لغو انتخاب</button>
            <HoverTip text={inArchive ? "بازگرداندن از آرشیو" : "آرشیو نیازهای انتخاب‌شده"}>
              <button type="button" aria-label={inArchive ? "بازگرداندن از آرشیو" : "آرشیو"} disabled={archiveBulk.isPending} onClick={() => (inArchive ? archiveBulk.mutate(false) : void askArchiveBulk())}
                className="btn-ghost grid size-9 place-items-center !p-0">{inArchive ? <ArchiveRestore size={15} /> : <Archive size={15} />}</button>
            </HoverTip>
            {!inArchive && <button disabled={!bulkTo || assignBulk.isPending} onClick={() => assignBulk.mutate()} className="btn-triboon px-5 py-2 text-[12px] disabled:opacity-50">{assignBulk.isPending ? "در حال اساین…" : "اساین"}</button>}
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
        {newOpen && <NewRequestForm onDirty={setDirty} onCancel={() => void cancelNew()} />}
      </Modal>
    </section>
  );
}

const SORT_KEYS = ["title", "status", "progress", "assignee"] as const;

const MAIN_PURPOSES = ["internal_need", "revenue", "personal"];

/** فرم ثبت نیاز (داخل پنجره). تیم تهاتر بعد از ثبت به کشف می‌رود؛ شرکت گروه به فهرست برمی‌گردد. */
function NewRequestForm({ onDirty, onCancel }: { onDirty: (d: boolean) => void; onCancel: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useApp();
  const ops = can("pipeline.work");

  const me = useMe();
  const draftKey = `new-request:${me.id}`;
  type Draft = { title: string; products: ProductLite[]; categoryId: string; qty: string; value: string; purpose: Purpose; priority: Priority; kind: RequestKind | ""; dueDate: string; orgId: string; description: string; links: LinkItem[] };
  const saved = useRef(readDraft<Draft>(draftKey)).current;
  const [restored, setRestored] = useState(!!saved);

  const [title, setTitle] = useState(saved?.title ?? "");
  const [picked, setPicked] = useState<ProductLite[]>(saved?.products ?? []);
  const [categoryId, setCategoryId] = useState(saved?.categoryId ?? "");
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
  const [aiNote, setAiNote] = useState<string | null>(null);
  // محصولی که در کاتالوگ نبود و هوش مصنوعی ساختنش را پیشنهاد داده؛ فقط با تأیید کاربر ساخته می‌شود
  const [proposal, setProposal] = useState<{ name: string; categoryId: number | null; categoryName: string | null } | null>(null);
  const [categoryProposal, setCategoryProposal] = useState<{ name: string; parentId: number | null; parentName: string | null; uncertain?: boolean } | null>(null);
  const [acceptedNewCategory, setAcceptedNewCategory] = useState<{ name: string; parentId: number | null } | null>(null);
  const [propName, setPropName] = useState("");
  const [catPropName, setCatPropName] = useState("");
  const [suggestFailed, setSuggestFailed] = useState(false);
  const suggestSeq = useRef(0);
  const titleAtBlur = useRef("");
  const aiSnapshot = useRef<{ productIds: number[]; categoryId: string } | null>(null);
  const productManual = useRef(false);
  const categoryManual = useRef(false);
  const [pinnedCategory, setPinnedCategory] = useState<{ value: string; label: string } | null>(null);
  useEffect(() => { setPropName(proposal?.name ?? ""); }, [proposal]);
  useEffect(() => { setCatPropName(categoryProposal?.name ?? ""); }, [categoryProposal]);

  const clearAiSuggest = () => {
    const snap = aiSnapshot.current;
    if (snap) {
      const drop = new Set(snap.productIds);
      setPicked((cur) => cur.filter((p) => !drop.has(p.id)));
      setCategoryId((c) => (snap.categoryId && c === snap.categoryId ? "" : c));
      aiSnapshot.current = null;
    }
    setProposal(null);
    setCategoryProposal(null);
    setAcceptedNewCategory(null);
    setAiNote(null);
    setSuggestFailed(false);
  };
  const addProposal = useMutation({
    mutationFn: (p: { name: string; categoryId: number | null }) => api<ProductLite>("/catalog/products", { method: "POST", body: { name: p.name, categoryId: p.categoryId } }),
    onSuccess: (prod) => {
      setPicked((cur) => (cur.some((x) => x.id === prod.id) ? cur : [...cur, prod]));
      if (ops && !categoryId && prod.categoryId != null) setCategoryId(String(prod.categoryId));
      setProposal(null);
      setAiNote(null);
      toast(`«${prod.name}» به کاتالوگ اضافه و انتخاب شد`, "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "محصول ساخته نشد", "danger"),
  });

  type SuggestResult = {
    products: ProductLite[]; categoryId: number | null; categoryName?: string | null; reason: string | null; uncertain?: boolean;
    proposal?: { name: string; categoryId: number | null; categoryName: string | null } | null;
    categoryProposal?: { name: string; parentId: number | null; parentName: string | null; uncertain?: boolean } | null;
  };
  const pinCategoryOption = (id: number | null, label: string | null | undefined) => {
    if (id == null || !label) { setPinnedCategory(null); return; }
    const value = String(id);
    setPinnedCategory({ value, label });
  };
  const applySuggest = (r: SuggestResult, silent: boolean) => {
    clearAiSuggest();
    setProposal(r.proposal ?? null);
    setCategoryProposal(r.categoryProposal ?? null);
    const addedIds: number[] = [];
    if (!productManual.current) {
      setPicked((cur) => {
        const have = new Set(cur.map((p) => p.id));
        const fresh = r.products.filter((p) => !have.has(p.id));
        addedIds.push(...fresh.map((p) => p.id));
        return fresh.length ? [...cur, ...fresh] : cur;
      });
    }
    let cat = "";
    if (!categoryManual.current && r.categoryId != null && !r.categoryProposal) {
      cat = String(r.categoryId);
      setCategoryId(cat);
      pinCategoryOption(r.categoryId, r.categoryName ?? r.proposal?.categoryName);
    }
    aiSnapshot.current = { productIds: productManual.current ? [] : addedIds, categoryId: cat };
    const ok = addedIds.length > 0 || !!cat || !!r.proposal || !!r.categoryProposal;
    if (!ok) {
      setAiNote(r.uncertain && r.reason ? r.reason : null);
      if (!silent) toast(r.reason ?? "محصول مناسبی در کاتالوگ پیدا نشد؛ خودتان انتخاب کنید", r.reason ? "info" : "info");
      return;
    }
    setAiNote(r.reason ?? "پیشنهاد هوش مصنوعی از روی عنوان و نوع نیاز");
  };

  type SuggestVars = { silent?: boolean; snapshot: { title: string; kind: RequestKind | ""; seq: number } };
  /** پیشنهاد هوشمند: با blur عنوان و تغییر نوع؛ پاسخ کهنه با snapshot دور ریخته می‌شود. */
  const suggest = useMutation({
    mutationFn: ({ snapshot }: SuggestVars) => api<SuggestResult>("/catalog/suggest", { method: "POST", body: { title: snapshot.title, kind: snapshot.kind || null } }),
    onSuccess: (r, { silent, snapshot }) => {
      if (snapshot.seq !== suggestSeq.current) return;
      if (snapshot.title !== title.trim() || snapshot.kind !== kind) return;
      setSuggestFailed(false);
      applySuggest(r, !!silent);
    },
    onError: (e, { silent, snapshot }) => {
      if (snapshot.seq !== suggestSeq.current) return;
      if (snapshot.title !== title.trim() || snapshot.kind !== kind) return;
      setSuggestFailed(true);
      if (!silent) toast(e instanceof ApiError ? e.message : "پیشنهاد گرفته نشد", "danger");
    },
  });

  const lastSuggestedKey = useRef("");
  const titleReady = title.trim().length >= MIN_SUGGEST_TITLE;
  const runSuggest = (silent: boolean, force = false) => {
    const t = title.trim();
    if (t.length < MIN_SUGGEST_TITLE || suggest.isPending) return;
    const key = `${t}\0${kind}`;
    if (!force && key === lastSuggestedKey.current && (aiSnapshot.current || categoryProposal || proposal)) return;
    lastSuggestedKey.current = key;
    titleAtBlur.current = title;
    const seq = suggestSeq.current;
    suggest.mutate({ silent, snapshot: { title: t, kind, seq } });
  };

  const onTitleChange = (v: string) => {
    suggestSeq.current += 1;
    setTitle(v);
    if (v.trim() !== titleAtBlur.current.trim()) {
      clearAiSuggest();
      lastSuggestedKey.current = "";
    }
  };

  const onTitleBlur = () => {
    const t = title.trim();
    if (t.length < MIN_SUGGEST_TITLE) return;
    runSuggest(true);
  };

  const dirty = !!(title.trim() || picked.length || categoryId || qty.trim() || value || orgId || description.trim() || links.length || files.length);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  // فقط وقتی چیزی غیر از پیش‌فرض‌ها پر شده ذخیره می‌شود
  useDraftSave(draftKey, { title, products: picked, categoryId, qty, value, purpose, priority, kind, dueDate, orgId, description, links } satisfies Draft,
    !(dirty || purpose || kind || dueDate || priority !== "medium"));
  const resetAll = () => {
    productManual.current = false;
    categoryManual.current = false;
    aiSnapshot.current = null;
    titleAtBlur.current = "";
    lastSuggestedKey.current = "";
    setPinnedCategory(null);
    clearDraft(draftKey); setRestored(false);
    setTitle(""); setPicked([]); setCategoryId(""); setQty(""); setValue(""); setPurpose(""); setPriority("medium"); setKind(""); setDueDate(""); setOrgId(""); setDescription(""); setLinks([]);
    setProposal(null); setCategoryProposal(null); setAcceptedNewCategory(null); setAiNote(null); setSuggestFailed(false);
  };

  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000, enabled: ops });
  const catalogCats = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => api<{ id: number; name: string; parentId: number | null }[]>("/catalog/categories"),
    staleTime: 10 * 60_000,
  });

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
      // آدرس ‎#new جایگزین می‌شود تا «بازگشت» از صفحهٔ نیاز دوباره فرم خالی را باز نکند
      navigate(`/request/${r.id}`, { replace: true });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409 && e.body?.duplicate) { setDup(e.body.duplicate as { id: number; code: string; title: string }); setErr(null); return; }
      setErr(e instanceof ApiError ? e : new ApiError(0, "ثبت نشد"));
    },
  });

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

  const pickProducts = (list: ProductLite[]) => {
    productManual.current = true;
    aiSnapshot.current = null;
    setPicked(list);
    setDup(null);
    // عنوان فقط وقتی خالی است یا خودمان قبلاً پرش کرده‌ایم، با اولین محصول پر می‌شود
    const first = list[0];
    if (first && (!title.trim() || title === lastPickedName)) { setTitle(first.name); setLastPickedName(first.name); }
    const cat = list.find((p) => p.categoryId != null)?.categoryId;
    if (cat != null && !categoryId) setCategoryId(String(cat));
  };

  const needCategoryOptions = useMemo(() => {
    const cats = filters.data?.categories ?? catalogCats.data ?? [];
    const base = [{ value: "", label: "— بدون دسته —" }, ...categoryOptions(cats)];
    if (pinnedCategory && !base.some((o) => o.value === pinnedCategory.value)) base.push(pinnedCategory);
    if (categoryId && !base.some((o) => o.value === categoryId)) {
      const fromList = cats.find((c) => String(c.id) === categoryId);
      if (fromList) {
        const parent = fromList.parentId != null ? cats.find((c) => c.id === fromList.parentId) : null;
        base.push({ value: categoryId, label: parent ? `${parent.name} › ${fromList.name}` : fromList.name });
      }
    }
    return base;
  }, [filters.data?.categories, catalogCats.data, pinnedCategory, categoryId]);

  const acceptCategoryProposal = () => {
    const name = catPropName.trim();
    if (name.length < 2 || !categoryProposal) return;
    categoryManual.current = true;
    setAcceptedNewCategory({ name, parentId: categoryProposal.parentId });
    setCategoryId("");
    setCategoryProposal(null);
    toast("دسته هنگام ثبت نیاز در کاتالوگ ذخیره می‌شود", "info");
  };

  const submit = (e: React.FormEvent, allowDuplicate = false) => {
    e.preventDefault();
    setErr(null);
    const catNum = categoryId ? Number(categoryId) : null;
    create.mutate({
      description: description.trim() || null, links: links.map((l) => ({ url: l.url, title: l.title })), ...(allowDuplicate ? { allowDuplicate: true } : {}),
      title: title.trim(), ...(purpose ? { purpose } : {}), priority, kind: kind || null, dueDate: dueDate || null,
      productIds: picked.map((p) => p.id), categoryId: catNum,
      ...(!catNum && acceptedNewCategory ? { newCategory: acceptedNewCategory } : {}),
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
      <Field label="نام کالا یا خدمت" required error={err?.fields?.title}
        hint={suggest.isPending ? "در حال پیشنهاد محصول و دسته از روی عنوان…"
          : suggestFailed ? "پیشنهاد ناموفق بود؛ دکمهٔ پیشنهاد هوشمند را بزنید یا عنوان را دوباره ویرایش کنید"
          : titleReady && aiNote ? "پیشنهاد هوشمند اعمال شد؛ با ویرایش عنوان دوباره پاک می‌شود"
          : title.trim().length > 0 && title.trim().length < MIN_SUGGEST_TITLE ? `حداقل ${faNum(MIN_SUGGEST_TITLE)} حرف بنویسید`
          : title.trim().length >= MIN_SUGGEST_TITLE ? "با خروج از این فیلد پیشنهاد هوشمند خودکار اجرا می‌شود"
          : undefined}>
        <input value={title} onChange={(e) => onTitleChange(e.target.value)} onBlur={onTitleBlur} className="field" placeholder="مثلاً: لیوان" autoFocus />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="اولویت">
          <ChipChoice value={priority} onChange={(v) => setPriority(v as Priority)} ariaLabel="اولویت نیاز" tone="priority"
            options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))} />
        </Field>
        <Field label="نوع" hint="اختیاری">
          <ChipChoice value={kind} onChange={(v) => {
            suggestSeq.current += 1;
            setKind(v as RequestKind | "");
            clearAiSuggest();
            lastSuggestedKey.current = "";
            if (title.trim().length >= MIN_SUGGEST_TITLE) queueMicrotask(() => runSuggest(true));
          }} ariaLabel="نوع نیاز" allowClear
            options={REQUEST_KINDS.map((k) => ({ value: k, label: REQUEST_KIND_LABELS[k] }))} />
        </Field>
      </div>

      <div className={`grid gap-3 ${ops ? "sm:grid-cols-2" : ""}`}>
        <Field label="محصولات" tip="از کاتالوگ انتخاب کنید تا تأمین‌کننده‌های مرتبط دقیق‌تر پیدا شوند." hint="اختیاری · چند محصول هم می‌شود">
          <ProductPicker value={picked} onChange={pickProducts} />
          <ProductCategoryPick productId={picked.at(-1)?.id ?? null} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => runSuggest(false, true)} disabled={!titleReady || suggest.isPending}
              title="دوباره از روی عنوان و نوع نیاز پیشنهاد بگیر"
              className="inline-flex items-center gap-1.5 rounded-full border border-mint/40 bg-mint/10 px-3 py-1 text-[11.5px] font-extrabold text-mint-deep transition hover:bg-mint/20 disabled:cursor-not-allowed disabled:opacity-50">
              {suggest.isPending ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              پیشنهاد هوشمند
            </button>
            {aiNote && <span className="min-w-0 text-[10.5px] font-bold leading-5 text-mist">{aiNote}</span>}
          </div>
          {proposal && (
            <div role="group" aria-label="پیشنهاد محصول تازه" className="mt-2 rounded-2xl border border-gold/30 bg-gold/10 px-3.5 py-3">
              <p className="text-[11.5px] font-bold leading-6 text-navy">
                چنین محصولی در کاتالوگ نیست. «<b className="font-black text-navy-deep">{propName}</b>» {proposal.categoryName ? <>در دستهٔ «<b className="font-black text-navy-deep">{proposal.categoryName}</b>» </> : null}ساخته شود؟
              </p>
              <input value={propName} onChange={(e) => setPropName(e.target.value)} aria-label="نام محصول تازه" maxLength={80}
                className="field mt-2 w-full py-1.5 text-[12px]" placeholder="نام محصول" />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => addProposal.mutate({ name: propName.trim(), categoryId: proposal.categoryId })} disabled={propName.trim().length < 2 || addProposal.isPending} 
                  className="inline-flex items-center gap-1.5 rounded-full bg-gold px-3.5 py-1.5 text-[11.5px] font-extrabold text-slate-900 transition hover:brightness-110 disabled:opacity-60">
                  {addProposal.isPending ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} بله، بساز و انتخاب کن
                </button>
                <button type="button" onClick={() => setProposal(null)} className="rounded-full px-3 py-1.5 text-[11.5px] font-extrabold text-mist transition hover:text-navy">نه، خودم انتخاب می‌کنم</button>
              </div>
            </div>
          )}
        </Field>
        {ops && (
          <Field label="شرکت درخواست‌دهنده" hint="اختیاری">
            <Combobox value={orgId} onChange={setOrgId} placeholder="انتخاب یا جست‌وجوی شرکت" emptyLabel="— بدون شرکت —" createNoun="شرکت" ariaLabel="شرکت درخواست‌دهنده"
              options={(filters.data?.organizations ?? []).map((o) => ({ value: String(o.id), label: o.name }))} onCreate={createOrg} />
          </Field>
        )}
      </div>
      <Field label="دستهٔ نیاز" tip="با انتخاب محصول خودکار پر می‌شود و تأمین‌کننده‌های هم‌دسته را پیشنهاد می‌دهد." hint={acceptedNewCategory ? `دستهٔ جدید «${acceptedNewCategory.name}» هنگام ثبت ذخیره می‌شود` : "اختیاری · با محصول انتخابی پر می‌شود؛ برای تطابق هم‌دسته"}>
          <Select value={categoryId} onChange={(v) => {
            setCategoryId(v);
            categoryManual.current = !!v;
            if (v) { aiSnapshot.current = null; setAcceptedNewCategory(null); }
            else categoryManual.current = false;
          }} ariaLabel="دستهٔ نیاز" placeholder="— بدون دسته —" options={needCategoryOptions} />
          {categoryProposal && (
            <div role="group" aria-label="پیشنهاد دستهٔ تازه" className="mt-2 rounded-2xl border border-sky/30 bg-sky/10 px-3.5 py-3">
              <p className="text-[11.5px] font-bold leading-6 text-navy">
                {categoryProposal.uncertain ? "دستهٔ مناسب قطعی نیست؛ در صورت تمایل اصلاح و تأیید کنید:" : "دستهٔ مناسب در کاتالوگ نیست."}
                {" "}پیشنهاد: «<b className="font-black text-navy-deep">{catPropName}</b>»
                {categoryProposal.parentName ? <> زیر «<b className="font-black text-navy-deep">{categoryProposal.parentName}</b>»</> : null}
              </p>
              <input value={catPropName} onChange={(e) => setCatPropName(e.target.value)} aria-label="نام دستهٔ تازه" maxLength={60}
                className="field mt-2 w-full py-1.5 text-[12px]" placeholder="نام دسته" />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={acceptCategoryProposal} disabled={catPropName.trim().length < 2}
                  className="inline-flex items-center gap-1.5 rounded-full bg-sky px-3.5 py-1.5 text-[11.5px] font-extrabold text-slate-900 transition hover:brightness-110 disabled:opacity-60">
                  <Plus size={12} /> تأیید برای ثبت نیاز
                </button>
                <button type="button" onClick={() => setCategoryProposal(null)} className="rounded-full px-3 py-1.5 text-[11.5px] font-extrabold text-mist transition hover:text-navy">نه، خودم انتخاب می‌کنم</button>
              </div>
            </div>
          )}
        </Field>
      {picked.length > 0 && <p className="-mt-1 text-[10.5px] font-bold leading-5 text-mist">محصولات و دسته برای تطابق تأمین‌کننده‌اند؛ کشف با عنوان نیاز و بعد نام و کلیدواژهٔ محصولات جست‌وجو می‌کند، پس عنوان را دقیق بنویسید.</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="مقدار / حجم" hint="اختیاری"><input value={qty} onChange={(e) => setQty(e.target.value)} className="field" placeholder="مثلاً ۱۲ عدد" /></Field>
        <Field label="ارزش برآوردی" hint="اختیاری" error={err?.fields?.estimatedValue}>
          <MoneyInput value={value} onChange={(e) => setValue(fmtInput(e.target.value))} onPick={(d) => setValue(fmtInput(d))} placeholder="۴۵۰٬۰۰۰٬۰۰۰" />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="مهلت تحویل" hint="اختیاری" error={err?.fields?.dueDate}>
          <JalaliDateInput value={dueDate} onChange={setDueDate} showPeriod={false} />
        </Field>
        <div>
          <span className="mb-1.5 block text-[12px] font-extrabold text-navy">میان‌بر</span>
          {(() => {
            const opts = [["7", "تا یک هفته"], ["14", "تا دو هفته"], ["30", "تا یک ماه"]].map(([n, label]) => ({ value: n, label, date: tehranIsoDate(new Date(Date.now() + Number(n) * 86_400_000)) }));
            const cur = opts.find((o) => o.date === dueDate)?.value ?? "";
            return <ChipChoice ariaLabel="میان‌بر مهلت تحویل" allowClear value={cur} options={opts}
              onChange={(v) => setDueDate(opts.find((o) => o.value === v)?.date ?? "")} />;
          })()}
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
        <Field label="لینک کالا در سایت نمونه" tip="لینک همین کالا یا خدمت را از یک سایت یا فروشگاه نمونه بگذارید تا تیم دقیقاً بداند چه چیزی مدنظر است (مدل، مشخصات و قیمت تقریبی)." hint="اختیاری">
          <LinksEditor links={links} onChange={setLinks} />
        </Field>
        <Field label="عکس و فایل" hint="اختیاری">
          <FilePicker files={files} onAdd={(f) => setFiles((x) => [...x, ...f])} busy={create.isPending} />
          <PendingFiles files={files} onRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))} />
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
      <FormActions>
        <button disabled={create.isPending || title.trim().length < 2} className="btn-triboon flex-1 justify-center py-3 text-[13px] disabled:opacity-50">
          {create.isPending ? "در حال ثبت…" : "ثبت نیاز"}
        </button>
        <button type="button" onClick={onCancel} className="btn-ghost px-5 py-3 text-[12.5px]">انصراف</button>
      </FormActions>
    </form>
  );
}
