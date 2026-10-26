import { useMemo, useState, type DragEvent } from "react";
import { PipelineList } from "./PipelineList";
import { AnimatePresence, motion } from "framer-motion";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import {
  ArrowLeft, CalendarClock, ExternalLink, GitMerge, GripVertical, LayoutGrid, List, MoreVertical, PhoneCall, Trophy, X, XCircle,
} from "lucide-react";
import {
  LOST_REASONS, OUTCOME_LABELS, STAGES, faNum, fmtDate, fmtShort, fmtTime, fmtToman, followUpTone, relDay, stageById,
  type BoardDto, type CallOutcome, type DashboardDto, type DealDto, type LeadCardDto, type StageId,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { useApp } from "../lib/store";
import { OUTCOME_TONE } from "../lib/outcomes";
import { DealFormModal, type DealFormTarget } from "./DealForm";
import { LogCallModal, type LogCallTarget } from "./LogCallModal";
import { DealLinesSummary } from "../pages/Deals";
import { assigneeSelectOptions, useAssignees } from "../lib/assignees";
import { Avatar, Chip, colorFor, DetailModeToggle, Drawer, EmptyHint, Modal, PhoneActions, Select } from "./ui";

const dateOf = (iso: string | null) => (iso ? new Date(iso) : null);
const invalidate = (qc: ReturnType<typeof useQueryClient>) => {
  for (const k of ["leads", "dashboard", "requests", "calls"]) qc.invalidateQueries({ queryKey: [k] });
};

/* ---------- حرکت بین مرحله‌ها (مشترک بین تخته و کشو) ---------- */
export function useStageMove() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [lose, setLose] = useState<LeadCardDto | null>(null);
  const [win, setWin] = useState<DealFormTarget | null>(null);
  const move = useMutation({
    mutationFn: ({ id, stage, loseReason }: { id: string; stage: StageId; loseReason?: string }) =>
      api(`/leads/${id}`, { method: "PATCH", body: { stage, loseReason } }),
    onSuccess: () => invalidate(qc),
    onError: (e) => { toast(e instanceof ApiError ? e.message : "جابه‌جایی انجام نشد", "danger"); invalidate(qc); },
  });
  const request = (lead: LeadCardDto, stage: StageId) => {
    if (stage === lead.stage) return;
    if (stage === "won") setWin({ supplier: { id: lead.supplierId, name: lead.supplierName }, leadId: lead.id });
    else if (stage === "lost") setLose(lead);
    else move.mutate({ id: lead.id, stage });
  };
  const layer = (
    <>
      <DealFormModal target={win} onClose={() => setWin(null)} />
      <Modal open={!!lose} onClose={() => setLose(null)}>
        {lose && <LoseForm lead={lose} onCancel={() => setLose(null)} busy={move.isPending}
          onConfirm={(reason) => move.mutate({ id: lose.id, stage: "lost", loseReason: reason }, { onSuccess: () => setLose(null) })} />}
      </Modal>
    </>
  );
  return { request, layer };
}

export default function Pipeline() {
  const { setOpenLead } = useApp();
  const can = useCan();
  const me = useMe();
  const canSeeAll = can("settings.view");
  // کارشناس به‌طور پیش‌فرض فقط کارت‌های خودش را می‌بیند؛ مدیر کل تیم را
  const [ownerId, setOwnerId] = useState(canSeeAll ? "" : me.id);
  const [dragging, setDragging] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<StageId | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const { request, layer } = useStageMove();

  const [view, setViewState] = useState<"board" | "list">(() => { try { return localStorage.getItem("pipeline.view") === "list" ? "list" : "board"; } catch { return "board"; } });
  const setView = (v: "board" | "list") => { setViewState(v); try { localStorage.setItem("pipeline.view", v); } catch { /* ذخیره‌سازی در دسترس نیست */ } };
  const board = useQuery({
    queryKey: ["leads", "board", ownerId, view],
    queryFn: () => api<BoardDto>(`/leads/board?${[ownerId ? `ownerId=${ownerId}` : "", view === "list" ? "limit=400" : ""].filter(Boolean).join("&")}`),
  });
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api<DashboardDto>("/dashboard"), enabled: can("dashboard.view") });

  const cols = board.data?.columns;
  const cardById = useMemo(() => {
    const m = new Map<string, LeadCardDto>();
    if (cols) for (const c of Object.values(cols)) for (const card of c.cards) m.set(card.id, card);
    return m;
  }, [cols]);

  const active = cols ? STAGES.filter((s) => s.id !== "won" && s.id !== "lost").reduce((n, s) => n + cols[s.id].total, 0) : 0;
  const talkValue = cols ? cols.negotiating.value + cols.draft.value : 0;

  const onDrop = (e: DragEvent, stage: StageId) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || dragging;
    setOverStage(null); setDragging(null);
    const lead = id ? cardById.get(id) : undefined;
    if (lead) request(lead, stage);
  };

  return (
    <div className="space-y-4">
      <section className="glass flex flex-wrap items-center gap-x-6 gap-y-3 rounded-3xl px-5 py-4">
        <Stat label="کارت فعال" value={faNum(active)} color="var(--color-vio)" />
        <Divider />
        <Stat label="ارزش در مذاکره" value={talkValue > 0 ? fmtShort(talkValue) : "—"} color="#d97706" />
        <Divider />
        <Stat label="پیگیری سررسیده" value={dash.data ? faNum(dash.data.kpis.dueNow) : "—"} color="#c8193f" />
        <Divider />
        <Stat label="توافق ماه" value={dash.data ? `${faNum(dash.data.kpis.monthDeals)} · ${fmtShort(dash.data.kpis.monthDealsValue)}` : "—"} color="#008a76" />
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <div className="me-2 flex rounded-full border border-navy/12 bg-panel p-0.5" role="group" aria-label="نحوهٔ نمایش">
            {([["board", "تخته", LayoutGrid], ["list", "لیست", List]] as const).map(([id, label, Icon]) => (
              <button key={id} onClick={() => setView(id)} aria-pressed={view === id}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold transition ${view === id ? "bg-vio text-white" : "text-mist hover:text-navy"}`}><Icon size={13} /> {label}</button>
            ))}
          </div>
          <span className="text-[10px] font-black text-mist">کارشناس:</span>
          <FilterChip on={ownerId === ""} onClick={() => setOwnerId("")}>همه</FilterChip>
          {board.data?.owners.map((o) => (
            <FilterChip key={o.id} on={ownerId === o.id} onClick={() => setOwnerId(o.id)}>{o.id === me.id ? `${o.name} (من)` : o.name}</FilterChip>
          ))}
        </div>
      </section>

      {board.isPending && <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>}
      {board.isError && <p className="py-10 text-center text-[12px] font-bold text-rose-soft">بارگذاری تخته انجام نشد</p>}

      {cols && view === "list" && <PipelineList cols={cols} onOpen={setOpenLead} onMove={request} />}

      {cols && view === "board" && (
        <div className="relative">
          <div className="scroll-thin -mx-4 flex h-[calc(100dvh-235px)] min-h-[420px] snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 scroll-px-4 sm:scroll-px-6 lg:scroll-px-8">
            {STAGES.map((stage) => {
              const col = cols[stage.id];
              const isOver = overStage === stage.id;
              return (
                <section
                  key={stage.id}
                  onDragOver={(e) => { e.preventDefault(); setOverStage(stage.id); }}
                  onDragLeave={() => setOverStage((s) => (s === stage.id ? null : s))}
                  onDrop={(e) => onDrop(e, stage.id)}
                  className={`flex h-full w-[280px] shrink-0 snap-start flex-col rounded-2xl border transition-all duration-200 sm:w-[292px] ${
                    isOver ? "scale-[1.015] border-mint/50 bg-mint/[0.04] shadow-lg" : "border-navy/8 bg-panel/55"}`}
                  style={{ background: isOver ? undefined : stage.soft }}
                >
                  <header className="flex items-center gap-2 px-3.5 pb-2.5 pt-3.5">
                    <span className="size-2.5 rounded-full shadow-sm" style={{ background: stage.color }} />
                    <h3 className="text-[12.5px] font-black text-navy-deep">{stage.title}</h3>
                    <span className="rounded-full bg-panel/90 px-2 py-0.5 text-[10px] font-black tabular-nums" style={{ color: stage.color }}>{faNum(col.total)}</span>
                    <span className="mr-auto text-[9.5px] font-bold text-mist/80 tabular-nums">{col.value > 0 ? fmtShort(col.value) : ""}</span>
                  </header>
                  <p className="px-3.5 pb-2 text-[9px] font-bold text-mist/70">{stage.hint}</p>
                  <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 pb-3">
                    <AnimatePresence>
                      {col.cards.map((d) => (
                        <LeadCard key={d.id} lead={d} stageColor={stage.color}
                          dragging={dragging === d.id} menuOpen={menuFor === d.id}
                          onMenuToggle={() => setMenuFor((m) => (m === d.id ? null : d.id))} onMenuClose={() => setMenuFor(null)}
                          onDragStart={(e) => { e.dataTransfer.setData("text/plain", d.id); e.dataTransfer.effectAllowed = "move"; setDragging(d.id); }}
                          onDragEnd={() => { setDragging(null); setOverStage(null); }}
                          onMove={(s) => { setMenuFor(null); request(d, s); }}
                          onOpen={() => setOpenLead(d.id)} />
                      ))}
                    </AnimatePresence>
                    {col.total > col.cards.length && (
                      <p className="px-1 py-1 text-center text-[10px] font-bold text-mist">{faNum(col.total - col.cards.length)} مورد دیگر — از فیلتر کارشناس استفاده کنید</p>
                    )}
                    {col.cards.length === 0 && (
                      <EmptyHint icon={stage.id === "won" ? <Trophy size={22} /> : stage.id === "lost" ? <XCircle size={22} /> : <GripVertical size={22} />}
                        text={isOver ? "رها کنید" : "کارتی اینجا نیست — بکشید و رها کنید"} />
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
      {layer}
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div>
      <div className="text-[9.5px] font-black text-mist">{label}</div>
      <div className="mt-0.5 text-[13.5px] font-black tabular-nums" style={{ color }}>{value}</div>
    </div>
  );
}
const Divider = () => <span className="hidden h-8 w-px bg-navy/10 sm:block" />;
function FilterChip({ children, on, onClick }: { children: React.ReactNode; on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`rounded-full border px-3 py-1 text-[10.5px] font-extrabold transition ${on ? "border-vio bg-vio text-white" : "border-navy/12 bg-panel text-mist hover:text-navy"}`}>
      {children}
    </button>
  );
}

/* ---------- کارت ---------- */
function LeadCard({ lead: d, stageColor, dragging, menuOpen, onMenuToggle, onMenuClose, onDragStart, onDragEnd, onMove, onOpen }: {
  lead: LeadCardDto; stageColor: string; dragging: boolean; menuOpen: boolean;
  onMenuToggle: () => void; onMenuClose: () => void;
  onDragStart: (e: DragEvent) => void; onDragEnd: () => void; onMove: (s: StageId) => void; onOpen: () => void;
}) {
  const follow = dateOf(d.nextFollowUpAt);
  const tone = followUpTone(follow);
  const isWon = d.stage === "won";
  const isLost = d.stage === "lost";
  const overdue = tone === "overdue" && !isWon && !isLost;
  return (
    <div draggable onDragStart={onDragStart} onDragEnd={onDragEnd}
      className={`drag-card group relative rounded-xl border bg-panel p-3 shadow-sm transition-shadow hover:shadow-md ${dragging ? "drag-ghost" : ""} ${
        isWon ? "border-growth/35" : isLost ? "border-rose-soft/25 opacity-75" : overdue ? "border-navy/10 border-s-2 border-s-rose-soft hover:border-mint/30" : "border-navy/10 hover:border-mint/30"}`}>
      <motion.div layout initial={{ opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
        {isWon && <span className="absolute inset-x-0 top-0 h-0.5 rounded-t-xl bg-growth" />}
        {isLost && <span className="absolute inset-x-0 top-0 h-0.5 rounded-t-xl bg-rose-soft/70" />}
        <div className="flex items-start gap-2">
          <button onClick={onOpen} className="min-w-0 flex-1 text-start">
            <div className="flex items-center gap-1.5">
              <h4 className="truncate text-[12px] font-black text-navy-deep" dir="ltr">{d.supplierName}</h4>
            </div>
            <p className="mt-0.5 truncate text-[10px] font-bold text-mist">{d.requestTitle}</p>
          </button>
          <div className="relative shrink-0">
            <button onClick={onMenuToggle} aria-label="انتقال"
              className="grid size-6.5 place-items-center rounded-lg text-mist/50 transition hover:bg-surface hover:text-navy sm:opacity-0 sm:group-hover:opacity-100">
              <MoreVertical size={14} />
            </button>
            <AnimatePresence>
              {menuOpen && (
                <>
                  <button className="fixed inset-0 z-20 cursor-default" onClick={onMenuClose} aria-label="بستن منو" />
                  <motion.div initial={{ opacity: 0, y: -6, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.96 }}
                    className="glass-strong absolute left-0 top-full z-30 mt-1 w-44 rounded-xl p-1.5">
                    <p className="px-2.5 pb-1 pt-1.5 text-[9px] font-black text-mist/80">انتقال به…</p>
                    {STAGES.filter((s) => s.id !== d.stage).map((s) => (
                      <button key={s.id} onClick={() => onMove(s.id)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold text-navy transition hover:bg-surface/80">
                        <span className="size-2 rounded-full" style={{ background: s.color }} /> {s.title}
                      </button>
                    ))}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="ltr rounded-md bg-vio/8 px-1.5 py-0.5 text-[8.5px] font-black text-vio">{d.requestCode}</span>
          {d.organization && <span className="rounded-md px-1.5 py-0.5 text-[9px] font-black" style={{ background: stageColor + "1a", color: stageColor }}>{d.organization}</span>}
          {isLost && d.loseReason && <Chip tone="rose">{d.loseReason}</Chip>}
        </div>
        <div className="mt-2.5 flex items-center justify-between border-t border-navy/6 pt-2">
          <div className="flex items-center gap-2">
            {d.owner && <Avatar name={d.owner} color={colorFor(d.owner)} size={20} />}
            <span className="flex items-center gap-1 text-[9.5px] font-bold text-mist"><PhoneCall size={10} /> {faNum(d.calls)}</span>
            {d.estimatedValue ? <span className="text-[10px] font-black tabular-nums text-navy">{fmtShort(d.estimatedValue)}</span> : null}
          </div>
          {!isWon && !isLost && follow && (
            <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-black ${
              tone === "overdue" ? "bg-rose-soft/10 text-rose-deep" : tone === "today" ? "bg-gold/15 text-gold-deep" : "bg-surface text-mist"}`}>
              <CalendarClock size={9.5} /> {relDay(follow)}
            </span>
          )}
        </div>
      </motion.div>
    </div>
  );
}

/* ---------- لایهٔ سراسری: کشوی جزئیات سرنخ ---------- */
export function LeadLayer() {
  const { openLeadId, setOpenLead } = useApp();
  return (
    <Drawer open={!!openLeadId} onClose={() => setOpenLead(null)}>
      {openLeadId && <LeadDrawer leadId={openLeadId} />}
    </Drawer>
  );
}

interface LeadDetail extends LeadCardDto {
  loseNote: string | null;
  contacts: { id: string; name: string | null; phone: string | null; phoneDisplay: string | null; channel: string }[];
  callLog: { id: number; at: string | null; outcome: CallOutcome; note: string | null; by: string | null; contact: string | null }[];
  deals: DealDto[];
}

function LeadDrawer({ leadId }: { leadId: string }) {
  const { setOpenLead } = useApp();
  const can = useCan();
  const { request, layer } = useStageMove();
  const [call, setCall] = useState<LogCallTarget | null>(null);
  const qcDrawer = useQueryClient();
  const { toast } = useApp();
  const assignees = useAssignees();
  const reassign = useMutation({
    mutationFn: (ownerId: string) => api(`/leads/${leadId}`, { method: "PATCH", body: { ownerId } }),
    onSuccess: () => { invalidate(qcDrawer); toast("کارشناس سرنخ عوض شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const q = useQuery({ queryKey: ["leads", "detail", leadId], queryFn: () => api<LeadDetail>(`/leads/${leadId}`) });
  if (q.isPending) return <p className="p-8 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>;
  if (q.isError) return <p className="p-8 text-center text-[12px] font-bold text-rose-soft">پیدا نشد</p>;
  const d = q.data;
  const st = stageById(d.stage);
  const follow = dateOf(d.nextFollowUpAt);
  const closed = d.stage === "won" || d.stage === "lost";
  const idx = STAGES.findIndex((s) => s.id === d.stage);
  const next = idx >= 0 && idx < 4 ? STAGES[idx + 1] : null;
  const contactOptions = d.contacts.map((c) => ({ id: c.id, label: [c.name, c.phoneDisplay].filter(Boolean).join(" — ") || "بدون نام" }));

  return (
    <>
      <header className="flex items-start justify-between gap-3 border-b border-navy/8 p-5 pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ background: st.color }} />
            <span className="text-[10px] font-black" style={{ color: st.color }}>{st.title}</span>
          </div>
          <h3 className="mt-1.5 truncate text-[16px] font-black text-navy-deep" dir="ltr">{d.supplierName}</h3>
          <Link to={`/suppliers/${d.supplierId}`} onClick={() => setOpenLead(null)} className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-bold text-vio hover:underline">
            <ExternalLink size={11} /> صفحهٔ تأمین‌کننده
          </Link>
        </div>
        <div className="flex items-center gap-2">
          <DetailModeToggle />
          <button onClick={() => setOpenLead(null)} className="grid size-8 place-items-center rounded-full bg-surface text-mist hover:text-navy" aria-label="بستن"><X size={15} /></button>
        </div>
      </header>

      <div className="scroll-thin flex-1 space-y-4 overflow-y-auto p-5">
        <div className="grid grid-cols-2 gap-2">
          <InfoBox label="تماس‌های ثبت‌شده" value={faNum(d.calls)} />
          {can("requests.assign") && !closed ? (
            <div className="light-inset rounded-xl border p-3">
              <div className="mb-1 text-[9px] font-black text-mist">کارشناس</div>
              <Select pill value={d.ownerId ?? ""} ariaLabel="کارشناس" placeholder="بدون کارشناس" onChange={(v) => v && reassign.mutate(v)}
                options={assigneeSelectOptions(assignees.data, { id: d.ownerId, name: d.owner }, "بدون کارشناس")} />
            </div>
          ) : <InfoBox label="کارشناس" value={d.owner ?? "بدون کارشناس"} />}
          <InfoBox label="پیگیری بعدی" value={closed ? "—" : relDay(follow) ?? "تعیین نشده"} warn={!closed && followUpTone(follow) === "overdue"} />
          <InfoBox label="ارزش برآوردی" value={d.estimatedValue ? fmtShort(d.estimatedValue) : "نامشخص"} />
        </div>

        <div className="light-inset-muted rounded-2xl p-3.5">
          <p className="text-[9.5px] font-black text-mist">نیاز متصل</p>
          <p className="mt-1 text-[11.5px] font-extrabold text-navy">
            <span className="ltr mr-1 rounded bg-vio/8 px-1.5 py-0.5 text-[8.5px] font-black text-vio">{d.requestCode}</span>
            {d.requestTitle}{d.organization && <span className="font-bold text-mist"> · {d.organization}</span>}
          </p>
        </div>

        {d.contacts.length > 0 && (
          <div className="space-y-1.5">
            {d.contacts.slice(0, 3).map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 text-[11.5px] font-bold text-navy">
                <span>{c.name ?? "بدون نام"}</span>
                {c.phone ? <PhoneActions phone={c.phone} display={c.phoneDisplay} size="sm" />
                  : <span className="text-mist">{c.channel === "whatsapp" ? "واتس‌اپ" : c.channel === "meet" ? "گوگل میت" : "بدون شماره"}</span>}
              </div>
            ))}
          </div>
        )}

        {d.deals.map((deal) => (
          <div key={deal.id} className="rounded-2xl border border-growth/30 bg-growth/6 p-4">
            <p className="flex items-center gap-1.5 text-[11.5px] font-black text-growth-deep"><Trophy size={14} /> توافق ثبت‌شده · {fmtToman(deal.total)}</p>
            <div className="mt-2"><DealLinesSummary deal={deal} /></div>
          </div>
        ))}
        {d.stage === "lost" && (
          <div className="rounded-2xl border border-rose-soft/25 bg-rose-soft/5 p-4">
            <p className="flex items-center gap-1.5 text-[11.5px] font-black text-rose-deep"><XCircle size={14} /> شکست — {d.loseReason}</p>
            {d.loseNote && <p className="mt-1.5 text-[11px] font-bold leading-6 text-navy">{d.loseNote}</p>}
          </div>
        )}

        {can("pipeline.work") && !closed && (
          <button onClick={() => setCall({ leadId: d.id, title: `${d.supplierName} — ${d.requestTitle}`, contacts: contactOptions })} className="btn-triboon w-full justify-center py-2.5 text-[12px]">
            <PhoneCall size={14} /> ثبت تماس
          </button>
        )}

        <div>
          <h4 className="mb-3 flex items-center gap-1.5 text-[11px] font-black text-navy"><GitMerge size={13} className="text-mint" /> تاریخچهٔ تماس</h4>
          {d.callLog.length === 0 && <p className="text-[11px] font-bold text-mist">تماسی ثبت نشده</p>}
          <ol className="relative space-y-3 before:absolute before:inset-y-1 before:right-[9px] before:w-px before:bg-navy/10">
            {d.callLog.map((a) => (
              <li key={a.id} className="relative pr-7">
                <span className="absolute right-0 top-0.5 grid size-[19px] place-items-center rounded-full border border-vio/25 bg-panel"><PhoneCall size={10} className="text-vio" /></span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip tone={OUTCOME_TONE[a.outcome]}>{OUTCOME_LABELS[a.outcome]}</Chip>
                  {a.contact && <span className="text-[10px] font-bold text-mist">با {a.contact}</span>}
                </div>
                {a.note && <p className="mt-1 text-[11px] font-bold leading-5 text-navy">{a.note}</p>}
                <p className="mt-0.5 text-[9px] font-bold text-mist/70">{a.at ? `${fmtDate(new Date(a.at))} · ${fmtTime(new Date(a.at))}` : "تاریخ نامشخص"}{a.by ? ` · ${a.by}` : ""}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {!closed && can("deals.manage") && (
        <footer className="space-y-2 border-t border-navy/8 p-4">
          <div className="flex gap-2">
            {next && (
              <button onClick={() => request(d, next.id)} className="btn-triboon flex-1 py-2.5 text-[11.5px]">مرحله بعد: {next.title} <ArrowLeft size={13} /></button>
            )}
            <button onClick={() => request(d, "won")} className="btn-ghost flex-1 border-growth/40 py-2.5 text-[11.5px] text-growth-deep! hover:border-growth!"><Trophy size={14} /> ثبت توافق</button>
          </div>
          <button onClick={() => request(d, "lost")} className="w-full rounded-full border border-rose-soft/30 bg-rose-soft/5 py-2 text-[11px] font-extrabold text-rose-deep transition hover:bg-rose-soft/12">
            <XCircle size={13} className="ml-1 inline" /> ثبت شکست با دلیل
          </button>
        </footer>
      )}
      <LogCallModal target={call} onClose={() => setCall(null)} />
      {layer}
    </>
  );
}

function InfoBox({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${warn ? "border-rose-soft/30 bg-rose-soft/5" : "light-inset"}`}>
      <div className="text-[9px] font-black text-mist">{label}</div>
      <div className={`mt-1 truncate text-[11.5px] font-extrabold ${warn ? "text-rose-deep" : "text-navy-deep"}`}>{value}</div>
    </div>
  );
}

/* ---------- مودال شکست ---------- */
function LoseForm({ lead, onConfirm, onCancel, busy }: { lead: LeadCardDto; onConfirm: (reason: string) => void; onCancel: () => void; busy: boolean }) {
  const [reason, setReason] = useState<string>(LOST_REASONS[0]);
  const [note, setNote] = useState("");
  return (
    <div>
      <span className="grid size-12 place-items-center rounded-2xl bg-rose-soft/10 text-rose-soft"><XCircle size={22} /></span>
      <h3 className="mt-3 text-lg font-black text-navy-deep">بستن به‌عنوان شکست</h3>
      <p className="mt-1 text-[11.5px] font-bold text-mist" dir="auto">{lead.supplierName} — دلیل را ثبت کنید تا حافظهٔ تهاتر کامل بماند.</p>
      <div className="mt-5 space-y-1.5">
        {LOST_REASONS.map((r) => (
          <button key={r} onClick={() => setReason(r)}
            className={`flex w-full items-center gap-3 rounded-xl border-2 px-3.5 py-2.5 text-start text-[11.5px] font-extrabold transition ${
              reason === r ? "border-rose-soft bg-rose-soft/6 text-rose-deep" : "border-navy/10 bg-panel text-navy hover:border-navy/25"}`}>
            <span className={`grid size-4 shrink-0 place-items-center rounded-full border-2 ${reason === r ? "border-rose-soft" : "border-navy/25"}`}>
              {reason === r && <span className="size-1.5 rounded-full bg-rose-soft" />}
            </span>
            {r}
          </button>
        ))}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="توضیح تکمیلی (اختیاری)…" className="field mt-2 resize-none text-[11.5px]" />
      </div>
      <div className="mt-5 flex gap-2.5">
        <button disabled={busy} onClick={() => onConfirm(note.trim() ? `${reason} — ${note.trim()}`.slice(0, 200) : reason)}
          className="flex-1 rounded-full bg-rose-soft py-3 text-[12.5px] font-extrabold text-white shadow-[0_8px_20px_-8px_rgba(225,29,72,0.6)] transition hover:bg-rose-deep disabled:opacity-50">ثبت شکست</button>
        <button onClick={onCancel} className="btn-ghost px-5 py-3 text-[12px]">انصراف</button>
      </div>
    </div>
  );
}
