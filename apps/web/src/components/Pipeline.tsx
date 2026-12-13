import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { LeadMeetings } from "./LeadMeetings";
import { PipelineList } from "./PipelineList";
import { PipelineRequests } from "./PipelineRequests";
import { PipelineToolbar } from "./PipelineToolbar";
import { AnimatePresence, motion } from "framer-motion";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import {
  Archive, ArrowLeft, CalendarClock, Check, ChevronLeft, CircleAlert, Clock, Coins, MessageSquare, ExternalLink, GitMerge, GripVertical, MoreHorizontal, Plus, Trash2, UserPlus, PhoneCall, Trophy, UserRound, X, XCircle,
} from "lucide-react";
import {
  LOST_REASONS, OUTCOME_LABELS, STAGES, faNum, fmtDate, addDaysIso, fmtFollowUp, fmtShort, fmtTime, fmtToman, followUpTone, fmtAgo, tehranIsoDate, stageById,
  type ActiveStageId, type BoardDto, type CallOutcome, type DealDto, type LeadCardDto, type RequestItemDto, type StageId,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { useApp } from "../lib/store";
import { OUTCOME_TONE } from "../lib/outcomes";
import { DealFormModal, type DealFormTarget } from "./DealForm";
import { atTehran } from "../lib/followup";
import { LogCallModal, NoteModal, type LogCallTarget } from "./LogCallModal";
import { DealLinesSummary } from "../pages/Deals";
import { AddSupplierForm, ContactForm, type AddSupplierDone } from "../pages/Suppliers";
import { assigneeSelectOptions, useAssignees } from "../lib/assignees";
import { Avatar, Chip, colorFor, DetailModeToggle, Drawer, EmptyHint, HoverTip, Modal, PhoneActions, Select, initialOf, useDetailMode } from "./ui";
import { LeadCollaborationPanel } from "./LeadCollaboration";
import { UnpipelineModal } from "./UnpipelineModal";
import { useConfirm } from "./ConfirmDialog";

const STAGE_PALETTE = [
  { hex: "#64748b", label: "خاکستری" },
  { hex: "#d97706", label: "کهربایی" },
  { hex: "#ea580c", label: "نارنجی" },
  { hex: "#e11d48", label: "قرمز" },
  { hex: "#db2777", label: "صورتی" },
  { hex: "#a21caf", label: "ارغوانی" },
  { hex: "#6d3fc0", label: "بنفش" },
  { hex: "#2563eb", label: "آبی" },
  { hex: "#0284c7", label: "فیروزه‌ای" },
  { hex: "#0d9488", label: "سبز آبی" },
  { hex: "#007d6b", label: "سبز" },
  { hex: "#65a30d", label: "زیتونی" },
] as const;

const STAGE_COLORS_KEY = "pipeline.stageColors";
function readStageColors(): Partial<Record<StageId, string>> {
  try { return JSON.parse(localStorage.getItem(STAGE_COLORS_KEY) || "{}") as Partial<Record<StageId, string>>; } catch { return {}; }
}

function StageColorDot({ color, defaultColor, title, onPick }: {
  color: string; defaultColor: string; title: string; onPick: (hex: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !btn.current) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    const w = 188;
    setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.target instanceof Node && (btn.current?.contains(e.target) || box.current?.contains(e.target))) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return (
    <>
      <HoverTip text={`تغییر رنگ «${title}»`}>
        <button
          ref={btn}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={`تغییر رنگ ستون ${title}`}
          className="grid size-5 shrink-0 place-items-center rounded-full transition hover:bg-navy/10"
        >
          <span className="size-2.5 rounded-full shadow-sm ring-1 ring-black/10" style={{ background: color }} />
        </button>
      </HoverTip>
      {open && pos && createPortal(
        <div
          ref={box}
          style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 200 }}
          className="w-[188px] rounded-2xl border border-navy/14 bg-panel p-2.5 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.45)]"
        >
          <p className="mb-2 text-[10px] font-black text-mist">رنگ ستون «{title}»</p>
          <div className="grid grid-cols-6 gap-1.5">
            {STAGE_PALETTE.map((c) => {
              const active = color.toLowerCase() === c.hex.toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  title={c.label}
                  aria-label={c.label}
                  onClick={() => { onPick(c.hex); setOpen(false); }}
                  className={`grid size-6 place-items-center rounded-full transition hover:scale-110 ${active ? "ring-2 ring-navy-deep ring-offset-2 ring-offset-panel" : ""}`}
                  style={{ background: c.hex }}
                >
                  {active && <Check size={11} strokeWidth={3} className="text-white" />}
                </button>
              );
            })}
          </div>
          {color !== defaultColor && (
            <button
              type="button"
              onClick={() => { onPick(null); setOpen(false); }}
              className="mt-2.5 w-full rounded-lg border border-navy/10 py-1 text-[10.5px] font-extrabold text-mist transition hover:bg-surface hover:text-navy"
            >
              بازگشت به رنگ پیش‌فرض
            </button>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

const dateOf = (iso: string | null) => (iso ? new Date(iso) : null);
const COLUMN_ADD_STAGES = new Set<StageId>(["queued", "contacted", "negotiating", "meeting", "draft"]);
const invalidate = (qc: ReturnType<typeof useQueryClient>, leadId?: string) => {
  for (const k of ["leads", "dashboard", "requests", "calls", "discovery"]) qc.invalidateQueries({ queryKey: [k] });
  if (leadId) qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId] });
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
  const { setOpenLead, toast } = useApp();
  const can = useCan();
  const me = useMe();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const canSeeAll = can("settings.view");
  // کارشناس به‌طور پیش‌فرض فقط کارت‌های خودش را می‌بیند؛ مدیر کل تیم را
  const [ownerId, setOwnerId] = useState(canSeeAll ? "" : me.id);
  const [dragging, setDragging] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<StageId | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const { request, layer } = useStageMove();
  const [addTarget, setAddTarget] = useState<{ stage: ActiveStageId } | null>(null);
  const [archiveLeadId, setArchiveLeadId] = useState<string | null>(null);
  const [quickCall, setQuickCall] = useState<LogCallTarget | null>(null);
  const [stageColors, setStageColors] = useState<Partial<Record<StageId, string>>>(readStageColors);
  const pickStageColor = (id: StageId, hex: string | null) => {
    setStageColors((prev) => {
      const next = { ...prev };
      if (hex) next[id] = hex; else delete next[id];
      try { localStorage.setItem(STAGE_COLORS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };
  const colorOfStage = (s: (typeof STAGES)[number]) => stageColors[s.id] ?? s.color;
  const softOfStage = (s: (typeof STAGES)[number]) =>
    stageColors[s.id] ? `color-mix(in srgb, ${stageColors[s.id]} 8%, transparent)` : s.soft;

  const deleteLead = useMutation({
    mutationFn: (id: string) => api(`/leads/${id}`, { method: "DELETE" }),
    onSuccess: (_d, id) => {
      invalidate(qc, id);
      toast("سرنخ حذف شد", "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "حذف انجام نشد", "danger"),
  });

  const openQuickCall = async (d: LeadCardDto) => {
    let contacts: { id: string; label: string }[] = [];
    try {
      const detail = await api<LeadDetail>(`/leads/${d.id}`);
      contacts = detail.contacts.map((c) => ({ id: c.id, label: [c.name, c.phoneDisplay].filter(Boolean).join(" — ") || "بدون نام" }));
    } catch { /* با فهرست خالی باز می‌شود و کاربر می‌تواند مخاطب اضافه کند */ }
    setQuickCall({ leadId: d.id, supplierId: d.supplierId, title: `${d.supplierName} — ${d.requestTitle}`, contacts });
  };

  const onDeleteLead = async (d: LeadCardDto) => {
    setMenuFor(null);
    const ok = await confirm.yes({
      title: "حذف دائم سرنخ؟",
      message: `کارت «${d.supplierName}» از نیاز «${d.requestTitle}» برای همیشه حذف می‌شود. اگر فقط می‌خواهید از تخته خارج شود و سابقه بماند، از «آرشیو» استفاده کنید.`,
      confirmLabel: "حذف دائم",
      danger: true,
    });
    if (ok) deleteLead.mutate(d.id);
  };

  type View = "board" | "list" | "requests";
  const [view, setViewState] = useState<View>(() => { try { const v = localStorage.getItem("pipeline.view"); return v === "list" || v === "requests" ? v : "board"; } catch { return "board"; } });
  const setView = (v: View) => { setViewState(v); try { localStorage.setItem("pipeline.view", v); } catch { /* ذخیره‌سازی در دسترس نیست */ } };
  // فیلتر نیاز در آدرس (?request=12) می‌ماند تا لینک‌دادن و رفرش کار کند
  const [params, setParams] = useSearchParams();
  const requestId = Number(params.get("request")) || null;
  const setRequestId = (id: number | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set("request", String(id)); else n.delete("request"); return n; }, { replace: true });
  const reqs = useQuery({ queryKey: ["requests", "pipeline-picker"], queryFn: () => api<RequestItemDto[]>("/requests?status=active&limit=200"), staleTime: 60_000 });
  const reqOptions = useMemo(() => {
    const list = (reqs.data ?? []).map((r) => ({ value: String(r.id), label: r.title }));
    if (requestId && !list.some((o) => o.value === String(requestId))) list.unshift({ value: String(requestId), label: "نیاز انتخاب‌شده" });
    return list;
  }, [reqs.data, requestId]);
  const boardView = view === "requests" ? "board" : view;
  const board = useQuery({
    queryKey: ["leads", "board", ownerId, boardView, requestId],
    queryFn: () => api<BoardDto>(`/leads/board?${[ownerId ? `ownerId=${ownerId}` : "", requestId ? `requestId=${requestId}` : "", boardView === "list" ? "limit=400" : ""].filter(Boolean).join("&")}`),
  });
  const cols = board.data?.columns;
  const cardById = useMemo(() => {
    const m = new Map<string, LeadCardDto>();
    if (cols) for (const c of Object.values(cols)) for (const card of c.cards) m.set(card.id, card);
    return m;
  }, [cols]);

  const onPipelineAddDone = (result: AddSupplierDone) => {
    setAddTarget(null);
    if (result.requestId) setRequestId(result.requestId);
    setOwnerId("");
    if (result.leadId) setOpenLead(result.leadId);
  };

  const onDrop = (e: DragEvent, stage: StageId) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || dragging;
    setOverStage(null); setDragging(null);
    const lead = id ? cardById.get(id) : undefined;
    if (lead) request(lead, stage);
  };

  return (
    <div className="space-y-4">
      <section className="glass rounded-3xl px-5 py-3.5">
        <PipelineToolbar view={view} onView={setView} meId={me.id} meName={me.name} owners={board.data?.owners ?? []}
          ownerId={ownerId} onOwner={setOwnerId} requests={reqOptions} requestId={requestId} onRequest={setRequestId} />
      </section>

      {cols && view !== "requests" && (ownerId || requestId) && STAGES.every((st) => cols[st.id].total === 0) && (
        <p className="rounded-2xl border border-dashed border-navy/15 px-4 py-3 text-[12px] font-bold text-mist">با این فیلترها سرنخی پیدا نشد.</p>
      )}
      {view === "requests" && <PipelineRequests ownerId={ownerId} onPick={(id) => { setRequestId(id); setView("board"); }} />}

      {view !== "requests" && board.isPending && <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>}
      {view !== "requests" && board.isError && <p className="py-10 text-center text-[12px] font-bold text-rose-soft">بارگذاری تخته انجام نشد</p>}

      {cols && view === "list" && <PipelineList cols={cols} onOpen={setOpenLead} onMove={request} />}

      {cols && view === "board" && (
        <div className="relative">
          <div tabIndex={0} role="region" aria-label="ستون‌های کانبان (با کلیدهای جهت اسکرول می‌شود)" className="scroll-thin -mx-4 flex h-[calc(100dvh-200px)] min-h-[420px] snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 scroll-px-4 sm:scroll-px-6 lg:scroll-px-8">
            {STAGES.map((stage) => {
              const col = cols[stage.id];
              const isOver = overStage === stage.id;
              const canAddHere = COLUMN_ADD_STAGES.has(stage.id);
              const openAdd = () => canAddHere && setAddTarget({ stage: stage.id as ActiveStageId });
              const stColor = colorOfStage(stage);
              const stSoft = softOfStage(stage);
              return (
                <section
                  key={stage.id}
                  onDragOver={(e) => { e.preventDefault(); setOverStage(stage.id); }}
                  onDragLeave={() => setOverStage((s) => (s === stage.id ? null : s))}
                  onDrop={(e) => onDrop(e, stage.id)}
                  className={`flex h-full w-[238px] shrink-0 snap-start flex-col rounded-2xl border transition-all duration-200 sm:w-[248px] ${
                    isOver ? "scale-[1.015] border-mint/50 bg-mint/[0.04] shadow-lg" : "border-navy/8 bg-panel/55"}`}
                  style={{ background: isOver ? undefined : stSoft }}
                >
                  <header className="flex items-center gap-1.5 px-3 pb-2 pt-3">
                    <StageColorDot
                      color={stColor}
                      defaultColor={stage.color}
                      title={stage.title}
                      onPick={(hex) => pickStageColor(stage.id, hex)}
                    />
                    <h3 className="whitespace-nowrap text-[12px] font-black text-navy-deep">{stage.title}</h3>
                    <span className="shrink-0 rounded-full bg-panel/90 px-1.5 py-0.5 text-[10px] font-black tabular-nums" style={{ color: stColor }}>{faNum(col.total)}</span>
                    <span className="mr-auto min-w-0 truncate text-[9.5px] font-bold text-mist tabular-nums">{col.value > 0 ? fmtShort(col.value) : ""}</span>
                    {canAddHere && (
                      <HoverTip text={`افزودن به ${stage.title}`} align="end">
                        <button type="button" onClick={openAdd} aria-label={`افزودن تأمین‌کننده به ${stage.title}`}
                          className="grid size-6 shrink-0 place-items-center rounded-full text-mist transition hover:bg-vio/12 hover:text-vio">
                          <Plus size={15} strokeWidth={2.5} />
                        </button>
                      </HoverTip>
                    )}
                    <HoverTip text={stage.guide} align="end">
                      <button type="button" aria-label={`راهنمای مرحلهٔ ${stage.title}`} className="grid size-6 shrink-0 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy-deep"><CircleAlert size={14} /></button>
                    </HoverTip>
                  </header>
                  <p className="px-3.5 pb-2 text-[9.5px] font-bold text-navy/85">{stage.hint}</p>
                  <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 pb-3">
                    <AnimatePresence>
                      {col.cards.map((d) => (
                        <LeadCard key={d.id} lead={d} stageColor={stColor} stageColors={stageColors}
                          dragging={dragging === d.id} menuOpen={menuFor === d.id}
                          canDelete={can("leads.delete") || (d.calls === 0 && !d.meeting)}
                          onMenuToggle={() => setMenuFor((m) => (m === d.id ? null : d.id))} onMenuClose={() => setMenuFor(null)}
                          onDragStart={(e) => { e.dataTransfer.setData("text/plain", d.id); e.dataTransfer.effectAllowed = "move"; setDragging(d.id); }}
                          onDragEnd={() => { setDragging(null); setOverStage(null); }}
                          onMove={(s) => { setMenuFor(null); request(d, s); }}
                          onQuickCall={() => { setMenuFor(null); void openQuickCall(d); }}
                          onArchive={() => { setMenuFor(null); setArchiveLeadId(d.id); }}
                          onDelete={() => void onDeleteLead(d)}
                          onOpen={() => setOpenLead(d.id)} />
                      ))}
                    </AnimatePresence>
                    {col.total > col.cards.length && (
                      <p className="px-1 py-1 text-center text-[10px] font-bold text-mist">{faNum(col.total - col.cards.length)} مورد دیگر — از فیلتر کارشناس استفاده کنید</p>
                    )}
                    {col.cards.length === 0 && (
                      <EmptyHint
                        icon={stage.id === "won" ? <Trophy size={22} /> : stage.id === "lost" ? <XCircle size={22} /> : <GripVertical size={22} />}
                        text={isOver ? "رها کنید" : canAddHere ? "کارتی اینجا نیست — کلیک کنید یا بکشید و رها کنید" : "کارتی اینجا نیست — بکشید و رها کنید"}
                        onClick={!isOver && canAddHere ? openAdd : undefined}
                      />
                    )}
                    {canAddHere && (
                      <button type="button" onClick={openAdd}
                        className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-xl border border-transparent py-2 text-[11px] font-extrabold text-mist transition hover:border-navy/12 hover:bg-surface/60 hover:text-vio">
                        <Plus size={13} strokeWidth={2.5} /> افزودن تأمین‌کننده
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
      <Modal open={!!addTarget} onClose={() => setAddTarget(null)} wide label="افزودن تأمین‌کننده">
        {addTarget && (
          <AddSupplierForm
            pipelineMode
            initialRequestId={requestId}
            initialStage={addTarget.stage}
            onDone={onPipelineAddDone}
          />
        )}
      </Modal>
      <UnpipelineModal
        leadId={archiveLeadId}
        open={!!archiveLeadId}
        onClose={() => setArchiveLeadId(null)}
        onDone={() => {
          const id = archiveLeadId;
          setArchiveLeadId(null);
          invalidate(qc, id ?? undefined);
        }}
      />
      <LogCallModal target={quickCall} onClose={() => setQuickCall(null)} />
      {layer}
    </div>
  );
}

/* ---------- کارت ---------- */
function LeadCard({ lead: d, stageColor, stageColors, dragging, menuOpen, canDelete, onMenuToggle, onMenuClose, onDragStart, onDragEnd, onMove, onQuickCall, onArchive, onDelete, onOpen }: {
  lead: LeadCardDto; stageColor: string; stageColors: Partial<Record<StageId, string>>; dragging: boolean; menuOpen: boolean; canDelete: boolean;
  onMenuToggle: () => void; onMenuClose: () => void;
  onDragStart: (e: DragEvent) => void; onDragEnd: () => void;
  onMove: (s: StageId) => void; onQuickCall: () => void; onArchive: () => void; onDelete: () => void; onOpen: () => void;
}) {
  const follow = dateOf(d.nextFollowUpAt);
  const tone = followUpTone(follow);
  const isWon = d.stage === "won";
  const isLost = d.stage === "lost";
  const overdue = tone === "overdue" && !isWon && !isLost;
  const [moveOpen, setMoveOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; subFlip: boolean } | null>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!menuOpen || !menuBtn.current) { setMenuPos(null); return; }
    const r = menuBtn.current.getBoundingClientRect();
    const w = 176;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const top = Math.min(r.bottom + 6, window.innerHeight - 160);
    setMenuPos({ top, left, subFlip: left < 180 });
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) { setMoveOpen(false); return; }
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && (menuBtn.current?.contains(e.target) || menuBox.current?.contains(e.target))) return;
      setMoveOpen(false);
      onMenuClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setMoveOpen(false); onMenuClose(); }
    };
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && menuBox.current?.contains(e.target)) return;
      setMoveOpen(false);
      onMenuClose();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [menuOpen, onMenuClose]);
  return (
    <div draggable onDragStart={onDragStart} onDragEnd={onDragEnd} onClick={onOpen}
      role="button" tabIndex={0} aria-label={`باز کردن ${d.supplierName}`}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onOpen(); } }}
      className={`drag-card group relative cursor-pointer rounded-xl border bg-panel p-3 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-mint ${dragging ? "drag-ghost" : ""} ${menuOpen ? "z-30" : ""} ${
        isWon ? "border-growth/35" : isLost ? "border-rose-soft/25 opacity-75" : overdue ? "border-navy/10 border-s-2 border-s-rose-soft hover:border-mint/30" : "border-navy/10 hover:border-mint/30"}`}>
      {/* نوار اکشن شناور به سبک ClickUp روی هاور کارت */}
      <div
        className={`absolute left-2 top-2 z-20 flex items-center gap-0.5 rounded-lg border border-navy/12 bg-panel/95 p-0.5 shadow-sm backdrop-blur-sm transition-opacity ${
          menuOpen ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {!isWon && (
          <HoverTip text="توافق موفق" align="end">
            <button type="button" onClick={() => onMove("won")} aria-label="توافق موفق"
              className="grid size-6.5 place-items-center rounded-md text-mist transition hover:bg-growth/15 hover:text-growth">
              <Check size={14} strokeWidth={2.4} />
            </button>
          </HoverTip>
        )}
        {!isWon && !isLost && (
          <HoverTip text="ثبت تماس سریع" align="end">
            <button type="button" onClick={onQuickCall} aria-label="ثبت تماس سریع"
              className="grid size-6.5 place-items-center rounded-md text-mist transition hover:bg-mint/12 hover:text-mint">
              <PhoneCall size={13} />
            </button>
          </HoverTip>
        )}
        <div className="relative">
          <HoverTip text="اقدامات بیشتر" align="end">
            <button ref={menuBtn} type="button" onClick={onMenuToggle} aria-label="اقدامات بیشتر"
              className={`grid size-6.5 place-items-center rounded-md transition ${
                menuOpen ? "bg-surface text-navy-deep" : "text-mist hover:bg-surface hover:text-navy"
              }`}>
              <MoreHorizontal size={14} />
            </button>
          </HoverTip>
          {menuOpen && menuPos && createPortal(
            <motion.div
              ref={menuBox}
              initial={{ opacity: 0, y: -6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              style={{ position: "fixed", top: menuPos.top, left: menuPos.left, zIndex: 200 }}
              onClick={(e) => e.stopPropagation()}
              className="w-44 rounded-xl border border-navy/14 bg-panel p-1.5 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.45)]"
            >
              <div
                className="relative"
                onMouseEnter={() => setMoveOpen(true)}
                onMouseLeave={() => setMoveOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => setMoveOpen((v) => !v)}
                  aria-expanded={moveOpen}
                  aria-haspopup="menu"
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold text-navy transition ${moveOpen ? "bg-surface/80" : "hover:bg-surface/80"}`}
                >
                  <span className="flex-1 text-start">انتقال به</span>
                  <ChevronLeft size={13} className="text-mist" />
                </button>
                {moveOpen && (
                  <div className={`absolute top-0 z-10 ${menuPos.subFlip ? "left-full pl-1.5" : "right-full pr-1.5"}`}>
                    <div className="w-40 rounded-xl border border-navy/14 bg-panel p-1.5 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.45)]">
                      {STAGES.filter((s) => s.id !== d.stage).map((s) => (
                        <button key={s.id} type="button" onClick={() => { setMoveOpen(false); onMove(s.id); }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold text-navy transition hover:bg-surface/80">
                          <span className="size-2 rounded-full" style={{ background: stageColors[s.id] ?? s.color }} /> {s.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="my-1.5 border-t border-navy/10" />
              <button type="button" onClick={() => { setMoveOpen(false); onArchive(); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold text-navy transition hover:bg-surface/80">
                <Archive size={13} className="text-mist" /> آرشیو
              </button>
              {canDelete && (
                <button type="button" onClick={() => { setMoveOpen(false); onDelete(); }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold text-rose-deep transition hover:bg-rose-soft/12">
                  <Trash2 size={13} /> حذف دائم
                </button>
              )}
            </motion.div>,
            document.body,
          )}
        </div>
      </div>
      <motion.div layout initial={{ opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
        {isWon && <span className="absolute inset-x-0 top-0 h-0.5 rounded-t-xl bg-growth" />}
        {isLost && <span className="absolute inset-x-0 top-0 h-0.5 rounded-t-xl bg-rose-soft/70" />}
        <div className="min-w-0 text-start">
          <h4 className="truncate text-right text-[12px] font-black text-navy-deep" dir="auto">{d.supplierName}</h4>
          <p className="mt-0.5 truncate text-[10px] font-bold text-mist">{d.requestTitle}</p>
          {d.meeting && (
            <p className="mt-1 flex items-center gap-1 text-[9.5px] font-extrabold text-sky-soft">
              <CalendarClock size={10} /> {d.meeting.scheduledAt ? `جلسه: ${fmtDate(new Date(d.meeting.scheduledAt))} ${fmtTime(new Date(d.meeting.scheduledAt))}` : "جلسه: زمان‌بندی نشده"}
            </p>
          )}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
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
              <CalendarClock size={9.5} /> {fmtFollowUp(follow)}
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
    <Drawer open={!!openLeadId} onClose={() => setOpenLead(null)} wide>
      {openLeadId && <LeadDrawer leadId={openLeadId} />}
    </Drawer>
  );
}

interface LeadDetail extends LeadCardDto {
  loseNote: string | null;
  contacts: { id: string; name: string | null; phone: string | null; phoneDisplay: string | null; channel: string }[];
  callLog: { id: number; at: string | null; outcome: CallOutcome; note: string | null; by: string | null; contact: string | null }[];
  activity: { id: string; kind: "call" | "message" | "note"; at: string | null; outcome: CallOutcome | null; channel: string | null; direction: string | null; text: string | null; by: string | null; contact: string | null }[];
  deals: DealDto[];
}

function LeadDrawer({ leadId }: { leadId: string }) {
  const { setOpenLead } = useApp();
  const can = useCan();
  const detailMode = useDetailMode();
  const splitNarrow = detailMode === "drawer";
  const [mobileTab, setMobileTab] = useState<"actions" | "chat">("actions");
  const { request, layer } = useStageMove();
  const [call, setCall] = useState<LogCallTarget | null>(null);
  const [addContact, setAddContact] = useState(false);
  const [allContacts, setAllContacts] = useState(false);
  const [noteTarget, setNote] = useState<LogCallTarget | null>(null);
  const qcDrawer = useQueryClient();
  const { toast } = useApp();
  const assignees = useAssignees();
  const inv = () => invalidate(qcDrawer, leadId);
  const snooze = useMutation({
    mutationFn: (a: { minutes?: number; at?: string }) => api(`/leads/${leadId}/snooze`, { method: "POST", body: a }),
    onSuccess: () => { inv(); qcDrawer.invalidateQueries({ queryKey: ["calls"] }); toast("پیگیری به تعویق افتاد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const reassign = useMutation({
    mutationFn: (ownerId: string) => api(`/leads/${leadId}`, { method: "PATCH", body: { ownerId } }),
    onSuccess: () => { inv(); toast("کارشناس سرنخ عوض شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const q = useQuery({ queryKey: ["leads", "detail", leadId], queryFn: () => api<LeadDetail>(`/leads/${leadId}`) });
  if (q.isPending) return <p className="p-8 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>;
  if (q.isError) return <p className="p-8 text-center text-[12px] font-bold text-rose-soft">پیدا نشد</p>;
  const d = q.data;
  const st = stageById(d.stage);
  const follow = dateOf(d.nextFollowUpAt);
  const closed = d.stage === "won" || d.stage === "lost";
  // «مرحلهٔ بعد» از میان مراحل باز (تا پروپوزال) مشتق می‌شود، نه با اندیس ثابت
  const openStages = STAGES.filter((s) => s.id !== "won" && s.id !== "lost");
  const oi = openStages.findIndex((s) => s.id === d.stage);
  const next = oi >= 0 && oi < openStages.length - 1 ? openStages[oi + 1] : null;
  const contactOptions = d.contacts.map((c) => ({ id: c.id, label: [c.name, c.phoneDisplay].filter(Boolean).join(" — ") || "بدون نام" }));

  return (
    <>
      <header className="border-b border-navy/8 px-5 pb-4 pt-4" style={{ background: `linear-gradient(180deg, ${st.soft}, transparent)` }}>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-black text-white" style={{ background: st.color }}>
            {d.stage === "won" ? <Trophy size={11} /> : d.stage === "lost" ? <XCircle size={11} /> : <span className="size-1.5 rounded-full bg-white/90" />} {st.title}
          </span>
          <span className="ms-auto flex items-center gap-2">
            <DetailModeToggle />
            <button onClick={() => setOpenLead(null)} className="grid size-8 place-items-center rounded-full bg-panel/80 text-mist transition hover:text-navy" aria-label="بستن"><X size={15} /></button>
          </span>
        </div>
        <h3 className="mt-3 truncate text-right text-[20px] font-black leading-tight text-navy-deep" dir="auto">{d.supplierName}</h3>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-mist">
          <Link to={`/suppliers/${d.supplierId}`} onClick={() => setOpenLead(null)} className="flex items-center gap-1 text-vio hover:underline"><ExternalLink size={11} /> صفحهٔ تأمین‌کننده</Link>
          {d.domain && d.domain !== d.supplierName && <a href={`https://${d.domain}`} target="_blank" rel="noopener noreferrer" className="hover:text-navy" dir="ltr">{d.domain}</a>}
        </div>
      </header>

      {(splitNarrow || typeof window !== "undefined") && (
        <div className="flex shrink-0 gap-1 border-b border-navy/8 bg-panel px-3 py-2 sm:hidden">
          {([["actions", "اقدامات"], ["chat", "گفتگو"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setMobileTab(k)} aria-pressed={mobileTab === k}
              className={`flex-1 rounded-full py-2 text-[11px] font-extrabold ${mobileTab === k ? "bg-vio text-ink" : "bg-surface text-mist"}`}>{l}</button>
          ))}
        </div>
      )}
      {splitNarrow && (
        <div className="flex shrink-0 gap-1 border-b border-navy/8 bg-panel px-3 py-2 max-sm:hidden">
          {([["actions", "اقدامات"], ["chat", "گفتگو"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setMobileTab(k)} aria-pressed={mobileTab === k}
              className={`flex-1 rounded-full py-2 text-[11px] font-extrabold ${mobileTab === k ? "bg-vio text-ink" : "bg-surface text-mist"}`}>{l}</button>
          ))}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row-reverse">
        <div className={`${splitNarrow || mobileTab === "actions" ? "flex" : "hidden"} ${!splitNarrow ? "sm:flex" : ""} min-h-0 min-w-0 flex-1 flex-col sm:max-w-[55%] sm:flex-[55]`}>
      <div className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        {/* ۱) وضعیت: آخرین اقدام و موعد پیگیری، تا فروشنده بداند کار کجا مانده */}
        <section aria-label="وضعیت" className="space-y-2.5">
          {(() => {
            const last = d.activity[0];
            const KIND = { call: "تماس", message: "پیام", note: "یادداشت" } as const;
            const CH: Record<string, string> = { whatsapp: "واتساپ", telegram: "تلگرام", sms: "پیامک", email: "ایمیل", other: "" };
            return (
              <div className="rounded-2xl border border-navy/8 bg-surface/50 p-3.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] font-black text-mist">
                  {last ? <>آخرین اقدام: <span className="text-navy">{KIND[last.kind]}{last.kind === "message" && last.channel ? ` ${CH[last.channel]}` : ""}{last.kind === "message" ? (last.direction === "in" ? " (دریافتی)" : " (ارسالی)") : ""}</span></> : "آخرین اقدام"}
                  {last?.at && <span>· {fmtAgo(last.at)} · {fmtDate(new Date(last.at))}</span>}
                  {last?.by && <span>· {last.by}</span>}
                </div>
                {last ? (
                  <div className="mt-2">
                    {last.kind === "call" && last.outcome && <Chip tone={OUTCOME_TONE[last.outcome]}>{OUTCOME_LABELS[last.outcome]}</Chip>}
                    {last.text && <p className="mt-1.5 text-[13px] font-bold leading-6 text-navy-deep">«{last.text}»</p>}
                    {last.contact && <p className="mt-1 text-[10.5px] font-bold text-mist">با {last.contact}</p>}
                  </div>
                ) : <p className="mt-1.5 text-[12.5px] font-bold text-mist">هنوز اقدامی ثبت نشده — اولین تماس را بگیرید.</p>}
              </div>
            );
          })()}
          <div className="grid grid-cols-2 gap-2.5">
            <StatTile icon={<CalendarClock size={13} />} label="پیگیری بعدی" value={closed ? "—" : fmtFollowUp(follow) ?? "تعیین نشده"} warn={!closed && followUpTone(follow) === "overdue"} />
            <StatTile icon={<PhoneCall size={13} />} label="کل تماس‌ها" value={faNum(d.calls)} />
          </div>
          {!closed && can("pipeline.work") && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-extrabold text-mist">
              <Clock size={12} /> به تعویق بیندازید:
              {([[30, "۳۰ دقیقه"], [60, "۱ ساعت"], [180, "۳ ساعت"], [0, "فردا صبح"]] as const).map(([m, l]) => (
                <button key={l} type="button" disabled={snooze.isPending} onClick={() => snooze.mutate(m ? { minutes: m } : { at: atTehran(addDaysIso(tehranIsoDate(new Date()), 1), "10:00") })}
                  className="rounded-full border border-navy/12 bg-panel px-3 py-1 text-navy/80 transition hover:border-mint/50 hover:text-mint-deep disabled:opacity-50">{l}</button>
              ))}
            </div>
          )}
        </section>

        {/* ۲) مهم‌ترین کار بعدی: با چه کسی و با چه شماره‌ای تماس بگیرد */}
        <section aria-label="تماس">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-[11px] font-black text-navy">تماس بگیرید</h4>
            <button type="button" onClick={() => setAddContact(true)} className="inline-flex items-center gap-1 rounded-full bg-vio/8 px-2.5 py-1 text-[10.5px] font-extrabold text-vio transition hover:bg-vio/14"><UserPlus size={12} /> افزودن مخاطب</button>
          </div>
          {d.contacts.length === 0 && <p className="rounded-2xl border border-dashed border-navy/15 p-4 text-center text-[12px] font-bold text-mist">مخاطبی ثبت نشده؛ هنگام «ثبت تماس» می‌توانید مخاطب اضافه کنید.</p>}
          <ul className="space-y-2">
            {d.contacts.slice(0, allContacts ? 12 : 3).map((c, i) => (
              <li key={c.id} className={`flex items-center gap-3 rounded-2xl border p-3 ${i === 0 ? "border-mint/40 bg-mint/[0.05]" : "border-navy/8 bg-panel"}`}>
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-[13px] font-black text-navy">{initialOf(c.name ?? "؟")}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-extrabold text-navy-deep">{c.name ?? "بدون نام"}</span>
                  {!c.phone && <span className="text-[11px] font-bold text-mist">{c.channel === "whatsapp" ? "واتس‌اپ" : c.channel === "meet" ? "گوگل میت" : "بدون شماره"}</span>}
                </span>
                {c.phone && <PhoneActions phone={c.phone} display={c.phoneDisplay} />}
              </li>
            ))}
            {d.contacts.length > 3 && <li className="text-center"><button type="button" onClick={() => setAllContacts((v) => !v)} className="text-[11.5px] font-extrabold text-vio hover:underline">{allContacts ? "نمایش کمتر" : `نمایش ${faNum(d.contacts.length - 3)} مخاطب دیگر`}</button></li>}
          </ul>
        </section>

        {/* جلسه‌ها: چندتا برای هر سرنخ؛ مرحلهٔ «جلسه» با ثبت اولین جلسه می‌آید */}
        <LeadMeetings leadId={leadId} closed={closed} />

        {/* ۳) زمینه: کم‌استفاده‌تر، فشرده */}
        <section aria-label="زمینه" className="divide-y divide-navy/6 rounded-2xl border border-navy/8 bg-panel">
          <Link to={`/request/${d.requestId}`} onClick={() => setOpenLead(null)} className="group flex items-center gap-2.5 px-3.5 py-2.5 transition hover:bg-surface/60">
            <GitMerge size={14} className="shrink-0 text-vio" />
            <span className="text-[10.5px] font-black text-mist">نیاز</span>
            <span className="min-w-0 flex-1 truncate text-[12px] font-extrabold text-navy-deep">{d.requestTitle}{d.organization && <span className="font-bold text-mist"> · {d.organization}</span>}</span>
            <ArrowLeft size={13} className="shrink-0 text-mist transition group-hover:-translate-x-0.5" />
          </Link>
          <div className="flex items-center gap-2.5 px-3.5 py-2">
            <UserRound size={14} className="shrink-0 text-mist" />
            <span className="text-[10.5px] font-black text-mist">کارشناس</span>
            <span className="ms-auto min-w-0">
              {can("requests.assign") && !closed ? (
                <Select pill value={d.ownerId ?? ""} ariaLabel="کارشناس" placeholder="بدون کارشناس" onChange={(v) => v && reassign.mutate(v)}
                  options={assigneeSelectOptions(assignees.data, { id: d.ownerId, name: d.owner }, "بدون کارشناس")} />
              ) : <span className="text-[12px] font-extrabold text-navy-deep">{d.owner ?? "بدون کارشناس"}</span>}
            </span>
          </div>
          {d.estimatedValue ? (
            <div className="flex items-center gap-2.5 px-3.5 py-2.5"><Coins size={14} className="shrink-0 text-mist" /><span className="text-[10.5px] font-black text-mist">ارزش برآوردی</span><span className="ms-auto text-[12px] font-extrabold text-navy-deep">{fmtShort(d.estimatedValue)}</span></div>
          ) : null}
        </section>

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

      </div>

      {!closed && can("pipeline.work") && (
        <footer className="shrink-0 space-y-2 border-t border-navy/8 bg-panel p-4">
          <button onClick={() => setCall({ leadId: d.id, supplierId: d.supplierId, title: `${d.supplierName} — ${d.requestTitle}`, contacts: contactOptions })} className="btn-triboon w-full justify-center py-3.5 text-[14px]">
            <PhoneCall size={16} /> ثبت تماس
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setNote({ leadId: d.id, supplierId: d.supplierId, title: `${d.supplierName} — ${d.requestTitle}`, contacts: contactOptions })} className="btn-ghost justify-center py-2.5 text-[12px]"><MessageSquare size={14} /> پیام یا یادداشت</button>
            {next ? <button onClick={() => request(d, next.id)} className="btn-ghost justify-center py-2.5 text-[12px]">مرحله بعد: {next.title} <ArrowLeft size={13} /></button> : <span />}
          </div>
          {can("deals.manage") && (
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => request(d, "won")} className="btn-ghost justify-center border-growth/40 py-2 text-[11.5px] text-growth-deep! hover:border-growth!"><Trophy size={14} /> ثبت توافق</button>
              <button onClick={() => request(d, "lost")} className="rounded-full border border-rose-soft/30 bg-rose-soft/5 py-2 text-[11.5px] font-extrabold text-rose-deep transition hover:bg-rose-soft/12"><XCircle size={13} className="ml-1 inline" /> ثبت شکست</button>
            </div>
          )}
        </footer>
      )}
        </div>
        <div className={`${splitNarrow || mobileTab === "chat" ? "flex" : "hidden"} ${!splitNarrow ? "sm:flex" : ""} min-h-0 min-w-0 flex-1 sm:max-w-[45%] sm:flex-[45]`}>
          <LeadCollaborationPanel leadId={leadId} enabled />
        </div>
      </div>
      <LogCallModal target={call} onClose={() => setCall(null)} />
      <NoteModal target={noteTarget} onClose={() => setNote(null)} />
      <Modal open={addContact} onClose={() => setAddContact(false)} label="افزودن مخاطب">
        {addContact && <ContactForm supplierId={d.supplierId} onDone={() => setAddContact(false)} />}
      </Modal>
      {layer}
    </>
  );
}

function StatTile({ icon, label, value, warn = false }: { icon: React.ReactNode; label: string; value: string; warn?: boolean }) {
  return (
    <div className={`rounded-2xl border p-3 ${warn ? "border-rose-soft/30 bg-rose-soft/[0.07]" : "border-navy/8 bg-surface/50"}`}>
      <div className={`flex items-center gap-1.5 text-[10px] font-black ${warn ? "text-rose-deep" : "text-mist"}`}>{icon} {label}</div>
      <div className={`mt-1.5 truncate text-[13.5px] font-black ${warn ? "text-rose-deep" : "text-navy-deep"}`}>{value}</div>
    </div>
  );
}

/* ---------- مودال شکست ---------- */
function LoseForm({ lead, onConfirm, onCancel, busy }: { lead: LeadCardDto; onConfirm: (reason: string) => void; onCancel: () => void; busy: boolean }) {
  const [reason, setReason] = useState<string>(LOST_REASONS[0]);
  const [note, setNote] = useState("");
  return (
    <div>
      <span className="grid size-12 place-items-center rounded-2xl bg-rose-soft/10 text-rose-deep"><XCircle size={22} /></span>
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
