import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Inbox, Plus, Search, SquarePen, UserRoundPlus, Users, X, ListFilter, ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react";
import {
  REQUEST_STATUSES, REQUEST_STATUS_LABELS, faNum, fmtDate, fmtInput, fmtShort, parseToman, formatRequestProgress, requestPrimaryHref,
  type NewRequestBody, type Priority, type Purpose, type PurposeDto, type RequestKind, PRIORITIES, PRIORITY_LABELS, type RequestItemDto, type RequestPageDto, type RequestStatus, type SupplierFiltersDto,
} from "@triboon/shared";
import { api, ApiError, uploadFile } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { clearDraft, readDraft, useDraftSave } from "../lib/draft";
import { useRequestCatalogSuggest } from "../lib/use-request-catalog-suggest";
import { useApp } from "../lib/store";
import { assigneeSelectOptions, useAssignees } from "../lib/assignees";
import { type ProductLite } from "../components/CatalogParts";
import { RequestModalLayout } from "../components/RequestModalLayout";
import { RequestNeedFormFields } from "../components/RequestNeedFormFields";
import { Avatar, colorFor, Chip, PRIORITY_TONE, EmptyHint, FormActions, HoverTip, Modal, Popover, Select, ListSkeleton } from "../components/ui";
import { useConfirm } from "../components/ConfirmDialog";
import { type LinkItem } from "../components/RequestExtras";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";

const STATUS_TONE: Record<RequestStatus, string> = { open: "sky", in_progress: "navy", done: "growth", cancelled: "rose" };
const PAGE = 30;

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
  const canAssign = can("requests.assign");

  // فیلترهای فهرست در آدرس صفحه می‌مانند (لینک «نیازهای من» منو، برگشت از صفحهٔ نیاز، اشتراک لینک)
  const [params, setParams] = useSearchParams();
  const filter = (canAssign && ["unassigned", "me"].includes(params.get("assignee") ?? "") ? params.get("assignee") : "all") as "all" | "unassigned" | "me";
  const status = params.get("status") ?? "";
  const priority = (PRIORITIES as readonly string[]).includes(params.get("priority") ?? "") ? params.get("priority")! : "";
  // مسئول مشخص (غیر از میان‌برهای «بدون مسئول/من») و سازمان؛ فقط برای کارکنان عملیاتی
  const rawAssignee = params.get("assignee") ?? "";
  const personId = canAssign && /^[0-9a-f-]{36}$/i.test(rawAssignee) ? rawAssignee : "";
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
    mutationFn: ({ id, assigneeId, cascadeLeads }: { id: number; assigneeId: string; cascadeLeads: boolean }) => api(`/requests/${id}/assign`, { method: "POST", body: { assigneeId, cascadeLeads } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["requests"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); qc.invalidateQueries({ queryKey: ["leads"] }); qc.invalidateQueries({ queryKey: ["calls"] }); toast("مسئول نیاز تغییر کرد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "اساین نشد", "danger"),
  });

  const changeAssignee = async (id: number, assigneeId: string, active: number) => {
    if (!assigneeId) return;
    const choice = active ? await confirm.choose({
      title: "تغییر مسئول نیاز",
      message: "کارشناس قبلی پس از واگذاری به این نیاز دسترسی ندارد.",
      choices: [
        { value: "cascade", label: "انتقال نیاز و سرنخ‌های باز", hint: "مسئول جدید می‌تواند پیگیری‌ها را ادامه دهد." },
        { value: "only", label: "فقط انتقال نیاز", hint: "سرنخ‌های مسئول قبلی تا تغییر مالک در صف کارشناس جدید دیده نمی‌شوند." },
      ],
    }) : "only";
    if (choice) assign.mutate({ id, assigneeId, cascadeLeads: choice === "cascade" });
  };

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
      for (const k of ["requests", "dashboard", "leads", "calls"]) qc.invalidateQueries({ queryKey: [k] });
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
      for (const k of ["requests", "dashboard", "leads", "calls"]) qc.invalidateQueries({ queryKey: [k] });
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
  const cols = [canAssign && "20px", "minmax(0,1fr)", "150px", "120px", ops && "44px", "40px"].filter(Boolean).join(" ");
  const showChecks = picked.size > 0 ? "opacity-100" : "opacity-0 [@media(hover:none)]:opacity-100";
  return (
    <section className="glass rounded-3xl p-4 sm:p-6" aria-labelledby="req-list-title">
      <header className="flex flex-wrap items-center gap-3">
        <h2 id="req-list-title" className="flex items-center gap-2 text-[16px] font-black text-navy-deep">
          <Inbox size={17} className="text-mint" />
          {inArchive ? "نیازهای آرشیو‌شده" : canAssign ? "همهٔ نیازها" : ops ? "نیازهای من" : "نیازهای سازمان شما"}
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
        {canAssign && (
          <HoverTip text={meOn ? "نمایش همهٔ نیازها" : "فقط نیازهای من"}>
            {/* فقط آواتار؛ خاموش = کم‌رنگ و خاکستری، روشن = رنگی با حلقه */}
            <button type="button" aria-pressed={meOn} aria-label="فقط نیازهای من" onClick={() => setParam("assignee", meOn ? null : "me")}
              className={`grid size-10 shrink-0 place-items-center rounded-full transition ${meOn ? "ring-2 ring-mint ring-offset-2 ring-offset-panel" : "bg-surface opacity-55 grayscale hover:opacity-90 hover:grayscale-0"}`}>
              <Avatar name={me.name} color={colorFor(me.name)} size={meOn ? 40 : 30} tip={false} />
            </button>
          </HoverTip>
        )}
        {canAssign && (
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
                        onChange={(v) => v !== r.assigneeId && changeAssignee(r.id, v, r.leads.active)}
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
            سرنخ‌های باز هم به او منتقل شوند
            {!cascade && <span className="text-gold-deep">سرنخ‌های مسئول قبلی در صف کارشناس جدید دیده نمی‌شوند.</span>}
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

      <Modal open={newOpen} onClose={closeNew} wide fixedChrome label="ثبت نیاز جدید">
        {newOpen && <NewRequestForm onDirty={setDirty} onCancel={() => void cancelNew()} />}
      </Modal>
    </section>
  );
}

const SORT_KEYS = ["title", "status", "progress", "assignee"] as const;

/** فرم ثبت نیاز (داخل پنجره). تیم تهاتر بعد از ثبت به کشف می‌رود؛ شرکت گروه به فهرست برمی‌گردد. */
function NewRequestForm({ onDirty, onCancel }: { onDirty: (d: boolean) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useApp();
  const can = useCan();
  const ops = can("pipeline.work");
  const purposeCanCreate = can("settings.manage");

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
  const [kind, setKind] = useState<RequestKind | "">(saved?.kind || "goods");
  const [dueDate, setDueDate] = useState(saved?.dueDate ?? "");
  const [newPurpose, setNewPurpose] = useState<string | null>(null);
  const [orgId, setOrgId] = useState(saved?.orgId ?? "");
  const [err, setErr] = useState<ApiError | null>(null);
  const [description, setDescription] = useState(saved?.description ?? "");
  const [links, setLinks] = useState<LinkItem[]>(saved?.links ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [dup, setDup] = useState<{ id: number; code: string; title: string } | null>(null);
  const [lastPickedName, setLastPickedName] = useState("");
  const [pinnedCategory, setPinnedCategory] = useState<{ value: string; label: string } | null>(null);

  const pinCategoryOption = (id: number | null, label: string | null | undefined) => {
    if (id == null || !label) { setPinnedCategory(null); return; }
    setPinnedCategory({ value: String(id), label });
  };
  const suggestCtl = useRequestCatalogSuggest({
    title, setTitle, kind, setKind, categoryId, setCategoryId, picked, setPicked, pinCategoryOption, toast,
    initialProductManual: !!saved?.products?.length, initialCategoryManual: !!saved?.categoryId,
  });

  const addProposal = useMutation({
    mutationFn: (p: { name: string; categoryId: number | null }) => api<ProductLite>("/catalog/products", { method: "POST", body: { name: p.name, categoryId: p.categoryId } }),
    onSuccess: (prod) => {
      suggestCtl.pickProducts([...picked.filter((x) => x.id !== prod.id), prod]);
      if (ops && !categoryId && prod.categoryId != null) suggestCtl.onCategoryChange(String(prod.categoryId));
      suggestCtl.setProposal(null);
      toast(`«${prod.name}» به کاتالوگ اضافه و انتخاب شد`, "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "محصول ساخته نشد", "danger"),
  });

  const dirty = !!(title.trim() || picked.length || categoryId || qty.trim() || value || orgId || description.trim() || links.length || files.length);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useDraftSave(draftKey, { title, products: picked, categoryId, qty, value, purpose, priority, kind, dueDate, orgId, description, links } satisfies Draft,
    !(dirty || purpose || (kind && kind !== "goods") || dueDate || priority !== "medium"));

  const resetAll = () => {
    suggestCtl.resetSuggestState();
    setPinnedCategory(null);
    clearDraft(draftKey); setRestored(false);
    setTitle(""); setPicked([]); setCategoryId(""); setQty(""); setValue(""); setPurpose(""); setPriority("medium"); setKind("goods"); setDueDate(""); setOrgId(""); setDescription(""); setLinks([]); setFiles([]);
  };

  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000, enabled: ops });
  const catalogCats = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => api<{ id: number; name: string; parentId: number | null; keywords?: string[] }[]>("/catalog/categories"),
    staleTime: 10 * 60_000,
  });
  const categoryRows = useMemo(() => {
    const cats = [...(catalogCats.data ?? filters.data?.categories ?? [])];
    if (pinnedCategory && !cats.some((c) => String(c.id) === pinnedCategory.value)) {
      const parts = pinnedCategory.label.split(" › ");
      cats.push({ id: Number(pinnedCategory.value), name: parts[parts.length - 1] ?? pinnedCategory.label, parentId: null });
    }
    return cats;
  }, [filters.data?.categories, catalogCats.data, pinnedCategory]);

  const create = useMutation({
    mutationFn: async (body: NewRequestBody) => {
      const r = await api<RequestItemDto>("/requests", { method: "POST", body });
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
    suggestCtl.pickProducts(list);
    setDup(null);
    const first = list[0];
    if (first && (!title.trim() || title === lastPickedName)) { suggestCtl.onTitleChange(first.name); setLastPickedName(first.name); }
    const cat = list.find((p) => p.categoryId != null)?.categoryId;
    if (cat != null && !categoryId) suggestCtl.onCategoryChange(String(cat));
  };

  const submit = (e: React.FormEvent, allowDuplicate = false) => {
    e.preventDefault();
    if (suggestCtl.isAnalyzing || create.isPending || title.trim().length < 2) return;
    setErr(null);
    const catNum = categoryId ? Number(categoryId) : null;
    create.mutate({
      description: description.trim() || null, links: links.map((l) => ({ url: l.url, title: l.title })), ...(allowDuplicate ? { allowDuplicate: true } : {}),
      title: title.trim(), ...(purpose ? { purpose } : {}), priority, kind: kind || null, dueDate: dueDate || null,
      productIds: picked.map((p) => p.id), categoryId: catNum,
      ...(!catNum && suggestCtl.acceptedNewCategory ? { newCategory: suggestCtl.acceptedNewCategory } : {}),
      quantity: qty.trim() || null,
      estimatedValue: parseToman(value) || null,
      organizationId: ops && orgId ? Number(orgId) : null,
    });
  };

  const subtitle = ops
    ? "با نام کالا یا خدمت شروع کنید. سایر جزئیات اختیاری‌اند."
    : "نیاز برای سازمان شما ثبت می‌شود و تیم تهاتر تأمین‌کننده را پیدا می‌کند.";

  return (
    <form onSubmit={submit} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <RequestModalLayout
        title="ثبت نیاز جدید"
        subtitle={subtitle}
        icon={<SquarePen size={18} />}
        onClose={onCancel}
        footer={(
          <FormActions fixed>
            <button type="submit" data-testid="request-form-submit" disabled={create.isPending || suggestCtl.isAnalyzing || title.trim().length < 2} className="btn-triboon min-h-11 flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-50 sm:py-3 sm:text-[13px]">
              {create.isPending ? "در حال ثبت…" : suggestCtl.isAnalyzing ? "در حال تحلیل…" : "ثبت نیاز"}
            </button>
            <button type="button" onClick={onCancel} className="btn-ghost min-h-11 flex-1 px-4 py-2.5 text-[12px] sm:max-w-[9.5rem] sm:flex-none">انصراف</button>
          </FormActions>
        )}
      >
        <RequestNeedFormFields
          mode="create"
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
          purpose={purpose}
          purposes={purposes.data}
          newPurpose={newPurpose}
          setNewPurpose={setNewPurpose}
          onAddPurpose={addPurpose}
          onPurposePick={setPurpose}
          purposeCanCreate={purposeCanCreate}
          suggestCtl={suggestCtl}
          onPriorityChange={setPriority}
          onPickProducts={pickProducts}
          onQtyChange={setQty}
          onValueChange={(v) => setValue(fmtInput(v))}
          onDueDateChange={setDueDate}
          onDescriptionChange={setDescription}
          onLinksChange={setLinks}
          onFilesAdd={(f) => setFiles((x) => [...x, ...f])}
          onFileRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))}
          addProposal={addProposal}
          globalError={err}
          restoredBanner={restored ? (
            <div role="status" className="flex items-center gap-3 rounded-xl bg-gold/10 px-3 py-2 text-[11.5px] font-bold text-gold-deep">
              پیش‌نویس قبلی شما بازیابی شد.
              <button type="button" onClick={resetAll} className="ms-auto underline">پاک‌کردن و شروع از نو</button>
            </div>
          ) : null}
          dupBanner={dup ? (
            <div className="rounded-2xl border border-gold/40 bg-gold/10 p-3 text-[12px] font-bold text-gold-deep">
              نیاز بازِ مشابهی از قبل هست: <button type="button" onClick={() => navigate(`/request/${dup.id}`)} className="underline">{dup.title}</button>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => navigate(`/request/${dup.id}`)} className="btn-ghost px-3 py-1.5 text-[11.5px]">دیدن همان نیاز</button>
                <button type="button" onClick={(e) => submit(e, true)} className="btn-triboon px-3 py-1.5 text-[11.5px]">بازهم نیاز جدید ثبت شود</button>
              </div>
            </div>
          ) : null}
        />
      </RequestModalLayout>
    </form>
  );
}
