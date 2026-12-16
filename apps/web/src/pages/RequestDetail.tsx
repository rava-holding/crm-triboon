import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { Archive, ArchiveRestore, ArrowRight, ClipboardList, GitMerge, LayoutGrid, Pencil, PhoneCall, Radar, CircleDot, CheckCircle2, Loader, Users, XCircle, SearchX, Trash2, UserRound, UserRoundPlus } from "lucide-react";
import {
  REQUEST_STATUSES, REQUEST_STATUS_LABELS, STAGES, faNum, fmtDate, fmtShort, fmtTime, fmtAgo, fmtFollowUp, formatRequestProgress, stageById,
  type RequestDetailDto, type RequestStatus, type TimelineItemDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { assigneeSelectOptions, useAssignees } from "../lib/assignees";
import { useCan } from "../lib/auth";
import { useApp, usePageTitle } from "../lib/store";
import { useConfirm } from "../components/ConfirmDialog";
import { Avatar, Chip, colorFor, EmptyHint, HoverTip, Modal, QuietCard, Select } from "../components/ui";
import { RequestDetailsCard, requestDetailsVisible, type RequestDetailsCardHandle } from "../components/RequestDetailsCard";
import { NeedMoreInfo } from "../components/RequestExtras";
import Discovery from "../components/Discovery";

/** آیکون و رنگ دکمهٔ وضعیت؛ با تغییر وضعیت عوض می‌شود. */
const STATUS_ICON: Record<RequestStatus, { Icon: typeof CircleDot; cls: string }> = {
  open: { Icon: CircleDot, cls: "text-sky-soft" },
  in_progress: { Icon: Loader, cls: "text-gold" },
  done: { Icon: CheckCircle2, cls: "text-growth" },
  cancelled: { Icon: XCircle, cls: "text-rose-soft" },
};

const STATUS_TONE: Record<RequestStatus, string> = { open: "sky", in_progress: "gold", done: "growth", cancelled: "rose" };

/** صفحهٔ پیگیری یک نیاز: مسئول و وضعیت، سرنخ‌ها و تاریخچهٔ کامل. */
export default function RequestDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast, setOpenLead } = useApp();
  const can = useCan();
  const ops = can("pipeline.work");
  const canAssign = can("requests.assign");
  const assignees = useAssignees();
  const confirm = useConfirm();
  const detailsRef = useRef<RequestDetailsCardHandle>(null);
  const [stageDock, setStageDock] = useState<HTMLDivElement | null>(null);

  const q = useQuery({ queryKey: ["requests", "detail", id], queryFn: () => api<RequestDetailDto>(`/requests/${id}`), retry: false });
  usePageTitle(q.data ? q.data.title : null);
  useEffect(() => {
    if (location.hash !== "#discovery" || !q.data) return;
    document.getElementById("discovery")?.scrollIntoView({ block: "start" });
  }, [location.hash, q.data]);
  const [showMinor, setShowMinor] = useState(false);
  const [sheet, setSheet] = useState<"details" | "leads" | "history" | null>(null);
  const timeline = useQuery({ queryKey: ["requests", "timeline", id], queryFn: () => api<TimelineItemDto[]>(`/requests/${id}/timeline`), enabled: ops });
  const minorCount = (timeline.data ?? []).filter((t) => !t.important).length;
  const timelineShown = (timeline.data ?? []).filter((t) => showMinor || t.important);
  const refresh = () => { for (const k of ["requests", "leads", "dashboard"]) qc.invalidateQueries({ queryKey: [k] }); };
  const onError = (e: unknown) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger");

  const assign = useMutation({
    mutationFn: (v: { assigneeId: string; cascadeLeads: boolean }) => api<{ leadsMoved: number }>(`/requests/${id}/assign`, { method: "POST", body: v }),
    onSuccess: (r) => { refresh(); toast(r.leadsMoved ? `مسئول عوض شد؛ ${faNum(r.leadsMoved)} سرنخ هم منتقل شد` : "مسئول نیاز عوض شد", "success"); }, onError,
  });
  const setStatus = useMutation({ mutationFn: (status: string) => api(`/requests/${id}`, { method: "PATCH", body: { status } }), onSuccess: refresh, onError });
  const remove = useMutation({
    mutationFn: () => api(`/requests/${id}`, { method: "DELETE" }),
    onSuccess: () => { navigate("/request"); qc.removeQueries({ queryKey: ["requests", "detail", id] }); qc.removeQueries({ queryKey: ["requests", "timeline", id] }); refresh(); toast("نیاز حذف شد", "success"); }, onError,
  });
  const archive = useMutation({
    mutationFn: (archived: boolean) => api(`/requests/${id}`, { method: "PATCH", body: { archived } }),
    onSuccess: (_r, archived) => { refresh(); toast(archived ? "نیاز آرشیو شد" : "نیاز از آرشیو درآمد", "success"); }, onError,
  });
  const askArchive = async () => {
    const active = q.data?.leads.active ?? 0;
    const ok = await confirm.yes({
      title: "این نیاز آرشیو شود؟",
      message: active ? `${faNum(active)} سرنخ فعال دارد؛ سرنخ‌ها در پایپ‌لاین می‌مانند ولی نیاز از فهرست‌ها و آمار پنهان می‌شود. هر زمان می‌توانید برش گردانید.` : "نیاز از فهرست‌ها و آمار پنهان می‌شود و هر زمان می‌توانید برش گردانید.",
      confirmLabel: "بله، آرشیو شود",
    });
    if (ok) archive.mutate(true);
  };
  const askDelete = async () => {
    const n = q.data?.leads.total ?? 0;
    const ok = await confirm.yes({
      title: "این نیاز حذف شود؟",
      message: n ? `نیاز همراه با ${faNum(n)} سرنخ و تاریخچه‌اش برای همیشه پاک می‌شود و برگشت‌پذیر نیست.` : "نیاز برای همیشه پاک می‌شود و برگشت‌پذیر نیست.",
      confirmLabel: "بله، حذف شود", danger: true,
    });
    if (ok) remove.mutate();
  };
  const moveLead = useMutation({
    mutationFn: (v: { leadId: string; ownerId: string }) => api(`/leads/${v.leadId}`, { method: "PATCH", body: { ownerId: v.ownerId } }),
    onSuccess: refresh, onError,
  });

  const funnel = useMemo(() => {
    const cards = q.data?.leadCards ?? [];
    return STAGES.map((s) => ({ stage: s, n: cards.filter((c) => c.stage === s.id).length }));
  }, [q.data]);

  if (q.isPending) return <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>;
  if (q.isError || !q.data) {
    const notFound = q.error instanceof ApiError && q.error.status === 404;
    return (
      <div className="glass mx-auto max-w-md space-y-3 rounded-3xl p-8 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-surface text-mist"><SearchX size={22} /></span>
        <h2 className="text-[16px] font-black text-navy-deep">{notFound ? "این نیاز پیدا نشد" : "نیاز بارگذاری نشد"}</h2>
        <p className="text-[12px] font-bold leading-6 text-mist">
          {notFound ? "ممکن است حذف شده باشد یا مربوط به سازمان دیگری باشد و دسترسی دیدنش را نداشته باشید." : (q.error as Error)?.message ?? "دوباره امتحان کنید."}
        </p>
        <div className="flex justify-center gap-2 pt-1">
          {!notFound && <button onClick={() => q.refetch()} className="btn-ghost px-4 py-2 text-[12px]">تلاش دوباره</button>}
          <button onClick={() => navigate("/request")} className="btn-triboon px-4 py-2 text-[12px]">رفتن به فهرست نیازها</button>
        </div>
      </div>
    );
  }
  const r = q.data;
  const cards = r.leadCards ?? [];
  const showDetails = requestDetailsVisible(r);
  /** اگر سرنخ باز با مالک دیگر هست، صریح بپرسد سرنخ‌ها هم منتقل شوند یا نه (بدون دکمهٔ مبهم OK/Cancel). */
  const changeAssignee = async (v: string) => {
    if (!v || v === r.assigneeId) return;
    const name = assignees.data?.find((u) => u.id === v)?.name ?? "مسئول جدید";
    const movable = cards.filter((c) => c.stage !== "won" && c.stage !== "lost" && c.ownerId !== v).length;
    let cascadeLeads = false;
    if (movable > 0) {
      const pick = await confirm.choose({
        title: `مسئول نیاز: ${name}`,
        message: `این نیاز ${faNum(movable)} سرنخ باز دارد که مالکشان کس دیگری است.`,
        choices: [
          { value: "cascade", label: "نیاز و سرنخ‌های باز به او سپرده شوند", hint: `${faNum(movable)} سرنخ باز به ${name} منتقل می‌شود` },
          { value: "only", label: "فقط مسئول نیاز عوض شود", hint: "سرنخ‌های مسئول قبلی تا تغییر مالک در صف کارشناس جدید دیده نمی‌شوند." },
        ],
      });
      if (!pick) return;
      cascadeLeads = pick === "cascade";
    }
    assign.mutate({ assigneeId: v, cascadeLeads });
  };

  const progress = formatRequestProgress(r);
  const jumpDiscovery = () => {
    setSheet(null);
    document.getElementById("discovery")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const historyCount = timeline.data?.length ?? 0;
  const lastEvent = timeline.data?.[0];

  return (
    <div className="space-y-5">
      <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/request"))} className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-mist hover:text-navy">
        <ArrowRight size={14} /> بازگشت
      </button>

      {!ops && (
        <QuietCard compact icon={<ClipboardList size={13} />} title="مشخصات" meta={[r.title, REQUEST_STATUS_LABELS[r.status]].join(" · ")} onClick={() => setSheet("details")} />
      )}

      <Modal open={sheet === "details"} onClose={() => setSheet(null)} wide label="مشخصات نیاز">
        <div className="pe-8">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone={STATUS_TONE[r.status]}>{REQUEST_STATUS_LABELS[r.status]}</Chip>
              {r.archivedAt && <Chip tone="mist"><Archive size={11} /> آرشیو‌شده</Chip>}
            </div>
            <h2 className="mt-2 text-xl font-black text-navy-deep">{r.title}</h2>
            <p className="mt-1 text-[11.5px] font-bold text-mist">
              {[r.organization, r.products.map((p) => p.name).join("، ") || null, r.category, r.quantity, r.estimatedValue ? fmtShort(r.estimatedValue) : null, `ثبت ${fmtDate(new Date(r.createdAt))}`].filter(Boolean).join(" · ")}
            </p>
            {ops && (() => { const p = formatRequestProgress(r); return r.discovery || r.leads.won || r.leads.active ? <p className="mt-2"><Chip tone={p.tone}>{p.label}</Chip></p> : null; })()}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canAssign ? (
              <HoverTip align="end" text={r.assignee ? `مسئول: ${r.assignee}` : "بدون مسئول؛ برای انتخاب کلیک کنید"}>
                <span>
                  <Select value={r.assigneeId ?? ""} placeholder="بدون مسئول" ariaLabel="مسئول"
                    iconTrigger={r.assignee ? <Avatar name={r.assignee} color={colorFor(r.assignee)} size={28} tip={false} /> : <UserRoundPlus size={15} />}
                    onChange={(v) => void changeAssignee(v)}
                    options={assigneeSelectOptions(assignees.data, { id: r.assigneeId, name: r.assignee }, "بدون مسئول")} />
                </span>
              </HoverTip>
            ) : r.assignee ? (
              <span className="flex items-center gap-2 text-[12.5px] font-extrabold text-navy-deep"><Avatar name={r.assignee} color={colorFor(r.assignee)} size={24} /> {r.assignee}</span>
            ) : <Chip tone="mist">بدون مسئول</Chip>}
            {canAssign && (
              <HoverTip align="end" text={`وضعیت: ${REQUEST_STATUS_LABELS[r.status]}`}>
                <span>
                  <Select value={r.status} ariaLabel="وضعیت" onChange={(v) => setStatus.mutate(v)} iconTrigger={(() => { const { Icon, cls } = STATUS_ICON[r.status]; return <Icon size={15} className={cls} />; })()}
                    options={REQUEST_STATUSES.map((s) => ({ value: s, label: REQUEST_STATUS_LABELS[s] }))} />
                </span>
              </HoverTip>
            )}
            {ops && r.leads.total > 0 && (
              <HoverTip align="end" text="مشاهده در پایپ‌لاین">
                <Link to={`/pipeline?request=${r.id}`} aria-label="مشاهده در پایپ‌لاین" className="grid size-9 place-items-center rounded-full bg-surface text-mist transition hover:bg-vio hover:text-ink"><LayoutGrid size={15} /></Link>
              </HoverTip>
            )}
            {r.canEdit && (
              <HoverTip align="end" text="ویرایش مشخصات نیاز">
                <button type="button" aria-label="ویرایش مشخصات نیاز" onClick={() => detailsRef.current?.start()}
                  className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-[11px] font-extrabold text-navy transition hover:bg-vio hover:text-ink">
                  <Pencil size={14} /> ویرایش
                </button>
              </HoverTip>
            )}
            {ops && !r.archivedAt && (
              <HoverTip align="end" text="کشف تأمین‌کننده">
                <button type="button" onClick={jumpDiscovery} aria-label="کشف تأمین‌کننده" className="grid size-9 place-items-center rounded-full bg-surface text-mist transition hover:bg-vio hover:text-ink"><Radar size={15} /></button>
              </HoverTip>
            )}
            {canAssign && (
              <HoverTip align="end" text={r.archivedAt ? "بازگرداندن از آرشیو" : "آرشیو نیاز"}>
                <button type="button" aria-label={r.archivedAt ? "بازگرداندن از آرشیو" : "آرشیو نیاز"} onClick={() => (r.archivedAt ? archive.mutate(false) : void askArchive())} disabled={archive.isPending}
                  className="grid size-9 place-items-center rounded-full bg-surface text-mist transition hover:bg-vio hover:text-ink">{r.archivedAt ? <ArchiveRestore size={15} /> : <Archive size={15} />}</button>
              </HoverTip>
            )}
            {canAssign && (
              <HoverTip align="end" text="حذف نیاز">
                <button type="button" aria-label="حذف نیاز" onClick={() => void askDelete()} disabled={remove.isPending} className="grid size-9 place-items-center rounded-full bg-surface text-mist transition hover:bg-vio hover:text-ink hover:bg-rose-soft!"><Trash2 size={15} /></button>
              </HoverTip>
            )}
          </div>
        </div>

        {r.leads.total > 0 && (ops ? (
          /* فقط مرحله‌هایی که سرنخ دارند؛ کلیک = پایپ‌لاین همین نیاز */
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {funnel.filter(({ n }) => n > 0).map(({ stage, n }) => (
              <Link key={stage.id} to={`/pipeline?request=${r.id}`} title={`مشاهده در پایپ‌لاین: ${stage.title}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-navy/8 px-3 py-1 text-[11px] font-extrabold text-navy/80 transition hover:border-navy/20"
                style={{ background: stage.soft }}>
                <span className="text-[13px] font-black tabular-nums" style={{ color: stage.color }}>{faNum(n)}</span>{stage.title}
              </Link>
            ))}
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="کل سرنخ‌ها" n={r.leads.total} /><Stat label="در جریان" n={r.leads.active} /><Stat label="توافق" n={r.leads.won} /><Stat label="شکست" n={r.leads.lost} />
          </div>
        ))}

        {showDetails && (
          <div className="mt-4 border-t border-navy/8 pt-4">
            <RequestDetailsCard
              key={`${r.id}-${r.title}-${r.productId}-${r.attachments.length}`}
              ref={detailsRef}
              r={r}
              embedded
              showEditButton={false}
            />
          </div>
        )}
        </div>
      </Modal>

      {ops && (
        <Modal open={sheet === "leads"} onClose={() => setSheet(null)} wide label="سرنخ‌ها">
          <div className="pe-8">
            <h3 className="mb-3 text-[14px] font-black text-navy-deep">سرنخ‌ها <Chip tone="mist">{faNum(cards.length)}</Chip></h3>
            {cards.length === 0 && (
              <div className="space-y-3 py-4 text-center">
                <EmptyHint icon={<Radar size={20} />} text={
                  (r.discovery?.pendingCandidates ?? 0) > 0
                    ? `${faNum(r.discovery!.pendingCandidates)} پیشنهاد کشف آمادهٔ بررسی است؛ هنوز به پایپ‌لاین اضافه نشده`
                    : "هنوز تأمین‌کننده‌ای به این نیاز اضافه نشده"
                } />
                {!r.archivedAt && <NeedMoreInfo r={r} />}
                {r.status !== "done" && r.status !== "cancelled" && !r.archivedAt && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {(r.discovery?.pendingCandidates ?? 0) > 0 ? (
                      <button type="button" onClick={jumpDiscovery} className="btn-triboon px-5 py-2.5 text-[12.5px]"><Radar size={15} /> مشاهده پیشنهادهای کشف‌شده ({faNum(r.discovery!.pendingCandidates)})</button>
                    ) : !(r.discovery?.discoveryRunning) && (
                      <button type="button" onClick={jumpDiscovery} className="btn-triboon px-5 py-2.5 text-[12.5px]"><Radar size={15} /> شروع کشف تأمین‌کننده</button>
                    )}
                    {r.discovery?.discoveryRunning && (
                      <button type="button" onClick={jumpDiscovery} className="btn-ghost px-4 py-2 text-[12px] font-extrabold text-vio"><Loader size={14} className="inline animate-spin" /> مشاهده پیشرفت کشف</button>
                    )}
                  </div>
                )}
              </div>
            )}
            {cards.length > 0 && (r.discovery?.pendingCandidates ?? 0) > 0 && !r.archivedAt && (
              <p className="mb-3 text-center">
                <button type="button" onClick={jumpDiscovery} className="text-[11.5px] font-extrabold text-mint-deep underline">{faNum(r.discovery!.pendingCandidates)} پیشنهاد کشف دیگر در انتظار بررسی</button>
              </p>
            )}
            <div className="space-y-2">
              {cards.map((l) => {
                const st = stageById(l.stage);
                return (
                  <div key={l.id} className="light-inset flex flex-wrap items-center gap-2.5 rounded-2xl p-3">
                    <button onClick={() => { setSheet(null); setOpenLead(l.id); }} className="min-w-0 flex-1 text-start">
                      <div className="truncate text-right text-[12.5px] font-extrabold text-navy-deep" dir="auto">{l.supplierName}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-bold text-mist">
                        <PhoneCall size={10} /> {faNum(l.calls)} تماس{l.lastCallAt && ` · آخرین ${fmtAgo(l.lastCallAt)}`}
                        {l.nextFollowUpAt && ` · پیگیری ${fmtFollowUp(new Date(l.nextFollowUpAt))}`}
                      </div>
                    </button>
                    <span className="rounded-full px-2 py-1 text-[10px] font-black" style={{ background: st.soft, color: st.color }}>{st.title}</span>
                    {canAssign ? (
                      <Select pill value={l.ownerId ?? ""} ariaLabel="مسئول سرنخ" placeholder="بدون مسئول"
                        onChange={(v) => v && moveLead.mutate({ leadId: l.id, ownerId: v })}
                        options={assigneeSelectOptions(assignees.data, { id: l.ownerId, name: l.owner }, "بدون مسئول")} />
                    ) : l.owner ? <Chip tone="vio"><UserRound size={10} /> {l.owner}</Chip> : null}
                  </div>
                );
              })}
            </div>
          </div>
        </Modal>
      )}

      {ops && (
        <Modal open={sheet === "history"} onClose={() => setSheet(null)} wide label="تاریخچه">
          <div className="pe-8">
            <div className="mb-3 flex items-center gap-2">
              <h3 className="flex items-center gap-1.5 text-[14px] font-black text-navy-deep"><GitMerge size={14} className="text-mint" /> تاریخچه</h3>
              {minorCount > 0 && (
                <button type="button" onClick={() => setShowMinor((v) => !v)} aria-pressed={showMinor}
                  className={`ms-auto rounded-full px-3 py-1 text-[10.5px] font-extrabold transition ${showMinor ? "bg-mint/10 text-mint-deep" : "bg-surface text-mist hover:text-navy"}`}>
                  {showMinor ? "پنهان‌کردن رویدادهای جزئی" : `نمایش رویدادهای جزئی (${faNum(minorCount)})`}
                </button>
              )}
            </div>
            {timelineShown.length === 0 && <p className="text-[11.5px] font-bold text-mist">{timeline.data?.length ? "رویداد مهمی ثبت نشده" : "رویدادی ثبت نشده"}</p>}
            <ol className="relative max-h-[560px] space-y-3 overflow-y-auto before:absolute before:inset-y-1 before:right-[7px] before:w-px before:bg-navy/10">
              {timelineShown.map((t, i) => (
                <li key={i} className={`relative pr-6 ${t.important ? "" : "opacity-75"}`}>
                  <span className={`absolute right-0 top-1 size-[15px] rounded-full border bg-panel ${t.kind === "call" ? "border-vio/40" : t.important ? "border-mint/40" : "border-navy/20"}`} />
                  <p className="text-[11.5px] font-bold leading-5 text-navy" dir="auto">{t.supplier && <b className="text-navy-deep" dir="auto">{t.supplier} — </b>}{t.text}</p>
                  <p className="mt-0.5 text-[9.5px] font-bold text-mist">{fmtDate(new Date(t.at))} · {fmtTime(new Date(t.at))}{t.by ? ` · ${t.by}` : ""}{t.via === "mcp" ? " · از طریق MCP" : ""}</p>
                </li>
              ))}
            </ol>
          </div>
        </Modal>
      )}

      {ops && r.id > 0 && (
        <section id="discovery" className="scroll-mt-24">
          <Discovery lockedRequestId={r.id} stageDock={stageDock} tools={(
            <>
              <QuietCard compact icon={<ClipboardList size={13} />} title="مشخصات" meta={[r.title, REQUEST_STATUS_LABELS[r.status]].join(" · ")} onClick={() => setSheet("details")} />
              {ops && (
                <QuietCard compact icon={<Users size={13} />} title="سرنخ‌ها" meta={(r.discovery?.pendingCandidates ?? 0) > 0 ? `${faNum(cards.length)} سرنخ · ${faNum(r.discovery!.pendingCandidates)} پیشنهاد` : `${faNum(cards.length)} سرنخ · ${progress.label}`} onClick={() => setSheet("leads")} />
              )}
              {ops && (
                <QuietCard compact icon={<GitMerge size={13} />} title="تاریخچه" meta={timeline.isPending ? "…" : historyCount === 0 ? "رویدادی ثبت نشده" : lastEvent ? lastEvent.text : `${faNum(historyCount)} رویداد`} onClick={() => setSheet("history")} />
              )}
              {ops && <div ref={setStageDock} className="contents" />}
            </>
          )} />
        </section>
      )}
    </div>
  );
}

function Stat({ label, n }: { label: string; n: number }) {
  return (
    <div className="light-inset rounded-2xl p-3 text-center">
      <div className="text-[18px] font-black tabular-nums text-navy-deep">{faNum(n)}</div>
      <div className="text-[10px] font-extrabold text-navy/80">{label}</div>
    </div>
  );
}
