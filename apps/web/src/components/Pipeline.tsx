import type { WebState } from "./Discovery";
import { CompanyProfile, StartResearch } from "./CompanyProfile";
import { SeoAnalysisButton } from "./SeoAnalysisButton";
import { SeoTab } from "./supplier-intelligence/SupplierIntelligenceProfile";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { LeadMeetings } from "./LeadMeetings";
import { PipelineList } from "./PipelineList";
import { PipelineRequests } from "./PipelineRequests";
import { PipelineToolbar, leadMatchesPipelineSearch } from "./PipelineToolbar";
import { AnimatePresence, motion } from "framer-motion";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  AlertTriangle, Archive, Undo2, ArrowLeft, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronsLeft, CircleDot, Clock, Coins, ExternalLink, FileText, FoldHorizontal, Gauge, GitMerge, GripVertical, Handshake, MoreHorizontal, Pencil, Plus, Trash2, UserPlus, PhoneCall, Trophy, UserRound, X, XCircle,
} from "lucide-react";
import {
  LOST_REASONS, STAGES, WIN_PROBABILITIES, faNum, fmtAmountWords, fmtDate, fmtInput, addDaysIso, fmtFollowUp, fmtFollowUpCompact, fmtShort, fmtTime, fmtToman, followUpTone, formatContactPickerLabel, parseToman, suggestAmounts, tehranIsoDate, stageById, requestDiscoveryHref, winProbabilityInfo,
  type ActiveStageId, type BoardDto, type CallOutcome, type DealDto, type LeadCardDto, type RequestItemDto, type StageId,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { useApp } from "../lib/store";
import { DealFormModal, type DealFormTarget } from "./DealForm";
import { atTehran } from "../lib/followup";
import { JalaliDateInput } from "./JalaliDateInput";
import { TimeInput } from "./TimeInput";
import { LogCallModal, type LogCallTarget } from "./LogCallModal";
import { DealLinesSummary } from "../pages/Deals";
import { AddSupplierForm, ContactForm, type AddSupplierDone } from "../pages/Suppliers";
import { assigneeSelectOptions, useAssignees } from "../lib/assignees";
import { Avatar, Chip, colorFor, DetailModeToggle, Drawer, EmptyHint, HoverTip, Modal, PhoneActions, Select, initialOf, useDetailMode } from "./ui";
import { LeadCollaborationPanel } from "./LeadCollaboration";
import { UnpipelineModal, type DiscoveryTarget } from "./UnpipelineModal";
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
const STAGE_COLLAPSED_KEY = "pipeline.stageCollapsed";

function readStageColors(): Partial<Record<StageId, string>> {
  try { return JSON.parse(localStorage.getItem(STAGE_COLORS_KEY) || "{}") as Partial<Record<StageId, string>>; } catch { return {}; }
}

function readCollapsedStages(): Set<StageId> {
  try {
    const raw = localStorage.getItem(STAGE_COLLAPSED_KEY);
    if (!raw) return new Set();
    const ids = JSON.parse(raw) as StageId[];
    if (!Array.isArray(ids)) return new Set();
    return new Set(ids.filter((id) => STAGES.some((s) => s.id === id)));
  } catch { return new Set(); }
}

function persistCollapsedStages(next: Set<StageId>) {
  try { localStorage.setItem(STAGE_COLLAPSED_KEY, JSON.stringify([...next])); } catch { /* ذخیره‌سازی در دسترس نیست */ }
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
      if (e.target instanceof Element && e.target.closest('[aria-label="تقویم شمسی"]')) return;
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
  for (const k of ["leads", "deals", "dashboard", "requests", "calls", "discovery"]) qc.invalidateQueries({ queryKey: [k], refetchType: "all" });
  if (leadId) qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId], refetchType: "all" });
};

function patchLeadInBoardCache(qc: ReturnType<typeof useQueryClient>, leadId: string, patch: Partial<LeadCardDto>) {
  qc.setQueriesData<BoardDto>({ queryKey: ["leads", "board"] }, (old) => {
    if (!old) return old;
    const nextCols = { ...old.columns };
    for (const st of Object.keys(nextCols) as ActiveStageId[]) {
      const col = nextCols[st];
      if (col.cards.some((c) => c.id === leadId)) {
        nextCols[st] = { ...col, cards: col.cards.map((c) => (c.id === leadId ? { ...c, ...patch } : c)) };
      }
    }
    return { ...old, columns: nextCols };
  });
  qc.setQueryData<LeadDetail>(["leads", "detail", leadId], (old) => (old ? { ...old, ...patch } : old));
}

/* ---------- حرکت بین مرحله‌ها (مشترک بین تخته و کشو) ---------- */
export function useStageMove() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const can = useCan();
  const [lose, setLose] = useState<LeadCardDto | null>(null);
  const [winConfirm, setWinConfirm] = useState<LeadCardDto | null>(null);
  const [dealForm, setDealForm] = useState<DealFormTarget | null>(null);
  const move = useMutation({
    mutationFn: ({ id, stage, loseReason, wonEstimatedAmount, wonNote }: {
      id: string; stage: StageId; loseReason?: string; wonEstimatedAmount?: number | null; wonNote?: string | null;
    }) =>
      api(`/leads/${id}`, { method: "PATCH", body: { stage, loseReason, wonEstimatedAmount, wonNote } }),
    onSuccess: (_d, vars) => {
      invalidate(qc, vars.id);
      if (vars.stage === "won") toast("توافق موفق ثبت شد — جزئیات را در بخش توافق‌ها تکمیل کنید", "success");
    },
    onError: (e) => { toast(e instanceof ApiError ? e.message : "جابه‌جایی انجام نشد", "danger"); invalidate(qc); },
  });
  const request = (lead: LeadCardDto, stage: StageId) => {
    if (stage === lead.stage) return;
    if (stage === "won") setWinConfirm(lead);
    else if (stage === "lost") setLose(lead);
    else move.mutate({ id: lead.id, stage });
  };
  const layer = (
    <>
      <Modal open={!!winConfirm} onClose={() => setWinConfirm(null)} label="ثبت موفقیت">
        {winConfirm && (
          <WinConfirmForm
            lead={winConfirm}
            busy={move.isPending}
            canDeals={can("deals.manage")}
            onCancel={() => setWinConfirm(null)}
            onConfirm={(wonEstimatedAmount, wonNote) =>
              move.mutate(
                { id: winConfirm.id, stage: "won", wonEstimatedAmount, wonNote },
                { onSuccess: () => setWinConfirm(null) },
              )
            }
            onOpenDealNow={(amount, note) => {
              const targetLead = winConfirm;
              setWinConfirm(null);
              setDealForm({
                supplier: { id: targetLead.supplierId, name: targetLead.supplierName },
                leadId: targetLead.id,
                initialAmount: amount,
                initialNote: note,
              });
            }}
          />
        )}
      </Modal>
      <DealFormModal target={dealForm} onClose={() => setDealForm(null)} />
      <Modal open={!!lose} onClose={() => setLose(null)}>
        {lose && <LoseForm lead={lose} onCancel={() => setLose(null)} busy={move.isPending}
          onConfirm={(reason) => move.mutate({ id: lose.id, stage: "lost", loseReason: reason }, { onSuccess: () => setLose(null) })} />}
      </Modal>
    </>
  );
  return { request, layer, openDealForm: setDealForm };
}

export default function Pipeline() {
  const { setOpenLead, toast } = useApp();
  const can = useCan();
  const me = useMe();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [ownerId, setOwnerId] = useState("");
  const [pipelineSearch, setPipelineSearch] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<StageId | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const { request, layer } = useStageMove();
  const [addTarget, setAddTarget] = useState<{ stage: ActiveStageId } | null>(null);
  const navigate = useNavigate();
  const [archiveLeadId, setArchiveLeadId] = useState<string | null>(null);
  const [quickCall, setQuickCall] = useState<LogCallTarget | null>(null);
  const [stageColors, setStageColors] = useState<Partial<Record<StageId, string>>>(readStageColors);
  const [collapsedStages, setCollapsedStages] = useState<Set<StageId>>(readCollapsedStages);
  const toggleStageCollapsed = (id: StageId) => {
    setCollapsedStages((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      persistCollapsedStages(next);
      return next;
    });
  };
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

  const snoozeCard = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { minutes?: number; at?: string } }) =>
      api<{ nextFollowUpAt: string }>(`/leads/${id}/snooze`, { method: "POST", body }),
    onSuccess: (res, { id }) => {
      if (res?.nextFollowUpAt) patchLeadInBoardCache(qc, id, { nextFollowUpAt: res.nextFollowUpAt });
      invalidate(qc, id);
      toast("زمان پیگیری ثبت شد", "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });

  const openQuickCall = async (d: LeadCardDto) => {
    let contacts: { id: string; label: string }[] = [];
    try {
      const detail = await api<LeadDetail>(`/leads/${d.id}`);
      contacts = detail.contacts.map((c) => ({ id: c.id, label: formatContactPickerLabel(c) }));
    } catch { /* با فهرست خالی باز می‌شود و کاربر می‌تواند مخاطب اضافه کند */ }
    setQuickCall({ leadId: d.id, supplierId: d.supplierId, title: `${d.supplierName} — ${d.requestTitle}`, contacts });
  };

  const onDeleteLead = async (d: LeadCardDto) => {
    setMenuFor(null);
    const ok = await confirm.yes({
      title: "حذف دائم سرنخ؟",
      message: `کارت «${d.supplierName}» از نیاز «${d.requestTitle}» برای همیشه حذف می‌شود. اگر فقط می‌خواهید از تخته خارج شود و سابقه بماند، از «خروج از پایپ‌لاین» استفاده کنید.`,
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
  const displayCols = useMemo((): BoardDto["columns"] | undefined => {
    if (!cols) return undefined;
    const q = pipelineSearch.trim();
    if (!q) return cols;
    const filtered = {} as BoardDto["columns"];
    for (const st of STAGES) {
      const col = cols[st.id];
      const cards = col.cards.filter((d) => leadMatchesPipelineSearch(d, q));
      filtered[st.id] = { ...col, cards, total: cards.length };
    }
    return filtered;
  }, [cols, pipelineSearch]);
  const cardById = useMemo(() => {
    const m = new Map<string, LeadCardDto>();
    const source = displayCols ?? cols;
    if (source) for (const c of Object.values(source)) for (const card of c.cards) m.set(card.id, card);
    return m;
  }, [cols, displayCols]);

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
    <div className="-mt-0.5 space-y-2 lg:-mt-1">
      <section aria-label="نوار ابزار پایپ‌لاین" className="relative z-20">
        <PipelineToolbar view={view} onView={setView} meId={me.id} meName={me.name} owners={board.data?.owners ?? []}
          ownerId={ownerId} onOwner={setOwnerId} requests={reqOptions} requestId={requestId} onRequest={setRequestId}
          search={pipelineSearch} onSearch={setPipelineSearch} />
      </section>

      {displayCols && view !== "requests" && pipelineSearch.trim() && STAGES.every((st) => displayCols[st.id].cards.length === 0) && (
        <p className="rounded-2xl border border-dashed border-navy/15 px-4 py-3 text-[12px] font-bold text-mist">سرنخی با «{pipelineSearch.trim()}» در این تخته نیست.</p>
      )}

      {cols && view !== "requests" && (ownerId || requestId) && !pipelineSearch.trim() && STAGES.every((st) => cols[st.id].total === 0) && (
        <p className="rounded-2xl border border-dashed border-navy/15 px-4 py-3 text-[12px] font-bold text-mist">با این فیلترها سرنخی پیدا نشد.</p>
      )}
      {view === "requests" && <PipelineRequests ownerId={ownerId} onPick={(id) => { setRequestId(id); setView("board"); }} />}

      {view !== "requests" && board.isPending && <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>}
      {view !== "requests" && board.isError && <p className="py-10 text-center text-[12px] font-bold text-rose-soft">بارگذاری تخته انجام نشد</p>}

      {displayCols && view === "list" && (
        <PipelineList cols={displayCols} onOpen={setOpenLead} onMove={request} search={pipelineSearch} onSearch={setPipelineSearch} />
      )}

      {displayCols && view === "board" && (
        <div className="relative">
          <div tabIndex={0} role="region" aria-label="ستون‌های کانبان (با کلیدهای جهت اسکرول می‌شود)" className="scroll-thin -mx-4 flex h-[calc(100dvh-200px)] min-h-[420px] sm:h-[calc(100dvh-168px)] snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-ms-[26px] lg:ps-[26px] lg:-me-8 lg:pe-8 scroll-px-4 sm:scroll-px-6 lg:scroll-ps-[26px] lg:scroll-pe-8">
            {STAGES.map((stage) => {
              const col = displayCols[stage.id];
              const isOver = overStage === stage.id;
              const canAddHere = COLUMN_ADD_STAGES.has(stage.id);
              const openAdd = () => canAddHere && setAddTarget({ stage: stage.id as ActiveStageId });
              const stColor = colorOfStage(stage);
              const stSoft = softOfStage(stage);
              const collapsed = collapsedStages.has(stage.id);
              return (
                <section
                  key={stage.id}
                  aria-expanded={!collapsed}
                  onDragOver={(e) => { e.preventDefault(); setOverStage(stage.id); }}
                  onDragLeave={() => setOverStage((s) => (s === stage.id ? null : s))}
                  onDrop={(e) => onDrop(e, stage.id)}
                  className={`flex h-full shrink-0 snap-start flex-col rounded-2xl border transition-[width,transform,box-shadow] duration-200 ${
                    collapsed ? "w-[44px]" : "w-[238px] sm:w-[248px]"
                  } ${isOver ? "scale-[1.015] border-mint/50 bg-mint/[0.04] shadow-lg" : "border-navy/8 bg-panel/55"}`}
                  style={{ background: isOver ? undefined : stSoft }}
                >
                  {collapsed ? (
                    <button
                      type="button"
                      onClick={() => toggleStageCollapsed(stage.id)}
                      title={`باز کردن — ${stage.title} (${faNum(col.total)})`}
                      aria-label={`باز کردن ستون ${stage.title}، ${faNum(col.total)} مورد`}
                      className={`group relative flex min-h-0 flex-1 flex-col items-center gap-2 px-1 pb-3 pt-2.5 outline-none transition hover:bg-navy/[0.04] ${
                        isOver ? "bg-mint/[0.06]" : ""
                      }`}
                    >
                      <span className="absolute inset-y-3 start-0 w-[3px] rounded-full opacity-80" style={{ background: stColor }} aria-hidden />
                      <ChevronsLeft size={15} strokeWidth={2.25} className="shrink-0 text-mist transition group-hover:text-navy-deep" />
                      <span
                        className="shrink-0 rounded-full bg-panel/95 px-1.5 py-0.5 text-[9px] font-black tabular-nums shadow-sm"
                        style={{ color: stColor }}
                      >
                        {faNum(col.total)}
                      </span>
                      <span
                        className="min-h-0 flex-1 text-center text-[11px] font-black leading-tight text-navy-deep [writing-mode:vertical-rl]"
                        style={{ textOrientation: "mixed" }}
                      >
                        {stage.title}
                      </span>
                      {isOver && (
                        <span className="shrink-0 pb-1 text-[9px] font-black text-mint [writing-mode:vertical-rl]">رها کنید</span>
                      )}
                    </button>
                  ) : (
                    <>
                      <header className="flex items-center gap-1.5 px-3 pb-2 pt-3">
                        <StageColorDot
                          color={stColor}
                          defaultColor={stage.color}
                          title={stage.title}
                          onPick={(hex) => pickStageColor(stage.id, hex)}
                        />
                        <h3 className="whitespace-nowrap text-[12px] font-black text-navy-deep">{stage.title}</h3>
                        <span className="shrink-0 rounded-full bg-panel/90 px-1.5 py-0.5 text-[10px] font-black tabular-nums" style={{ color: stColor }}>{faNum(col.total)}</span>
                        <span className="mr-auto" />
                        <div className="flex shrink-0 items-center gap-0.5">
                          <HoverTip text="جمع کردن ستون" align="end">
                            <button
                              type="button"
                              onClick={() => toggleStageCollapsed(stage.id)}
                              aria-label={`جمع کردن ستون ${stage.title}`}
                              className="grid size-6 shrink-0 place-items-center rounded-full text-mist transition hover:bg-navy/8 hover:text-navy-deep"
                            >
                              <FoldHorizontal size={14} strokeWidth={2.25} />
                            </button>
                          </HoverTip>
                          {canAddHere && (
                            <HoverTip text={`افزودن به ${stage.title}`} align="end">
                              <button type="button" onClick={openAdd} aria-label={`افزودن تأمین‌کننده به ${stage.title}`}
                                className="grid size-6 shrink-0 place-items-center rounded-full text-mist transition hover:bg-vio/12 hover:text-vio">
                                <Plus size={15} strokeWidth={2.5} />
                              </button>
                            </HoverTip>
                          )}
                        </div>
                      </header>
                      <p className="px-3.5 pb-2 text-[9.5px] font-bold text-navy/85">{stage.hint}</p>
                      <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 pb-3">
                        <AnimatePresence>
                          {col.cards.map((d) => (
                            <LeadCard key={d.id} lead={d} stageColor={stColor} stageColors={stageColors}
                              dragging={dragging === d.id} menuOpen={menuFor === d.id}
                              canDelete={can("leads.delete") || (d.calls === 0 && !d.meeting)}
                              canWork={can("pipeline.work")}
                              snoozeBusy={snoozeCard.isPending}
                              onSnooze={(body, onDone) => snoozeCard.mutate({ id: d.id, body }, { onSuccess: onDone })}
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
                        {!pipelineSearch.trim() && col.total > col.cards.length && (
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
                    </>
                  )}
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
        onDone={(target) => {
          const id = archiveLeadId;
          setArchiveLeadId(null);
          invalidate(qc, id ?? undefined);
          if (target) navigate(requestDiscoveryHref(target.requestId, { candidate: target.candidateId }));
          toast(target ? "به کشف برگشت و سوابق حفظ شد" : "سرنخ بایگانی شد", "success");
        }}
      />
      <LogCallModal target={quickCall} onClose={() => setQuickCall(null)} />
      {layer}
    </div>
  );
}

/* ---------- کارت ---------- */
function LeadCard({ lead: d, stageColor, stageColors, dragging, menuOpen, canDelete, canWork, snoozeBusy, onSnooze, onMenuToggle, onMenuClose, onDragStart, onDragEnd, onMove, onQuickCall, onArchive, onDelete, onOpen }: {
  lead: LeadCardDto; stageColor: string; stageColors: Partial<Record<StageId, string>>; dragging: boolean; menuOpen: boolean; canDelete: boolean; canWork: boolean; snoozeBusy: boolean;
  onSnooze: (a: { minutes?: number; at?: string }, onDone: () => void) => void;
  onMenuToggle: () => void; onMenuClose: () => void;
  onDragStart: (e: DragEvent) => void; onDragEnd: () => void;
  onMove: (s: StageId) => void; onQuickCall: () => void; onArchive: () => void; onDelete: () => void; onOpen: () => void;
}) {
  const follow = dateOf(d.nextFollowUpAt);
  const tone = followUpTone(follow);
  const isWon = d.stage === "won";
  const isLost = d.stage === "lost";
  const isOpen = !isWon && !isLost;
  const overdue = isOpen && tone === "overdue";
  const noFollowUp = isOpen && tone === "none";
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
      className={`drag-card group relative cursor-pointer overflow-hidden rounded-xl border px-3.5 pt-3.5 pb-2.5 transition-all focus-visible:outline-2 focus-visible:outline-mint ${dragging ? "drag-ghost" : ""} ${menuOpen ? "z-30" : ""} ${
        isWon
          ? "border-growth/35 bg-panel shadow-sm hover:shadow-md"
          : isLost
            ? "border-rose-soft/25 bg-panel opacity-75 shadow-sm hover:shadow-md"
            : overdue
              ? "border-rose-soft/35 bg-panel shadow-[0_2px_10px_-4px_rgba(225,29,72,0.2)] hover:border-rose-soft/65 hover:shadow-[0_6px_16px_-6px_rgba(225,29,72,0.28)]"
              : noFollowUp
                ? "border-rose-soft/30 bg-panel shadow-[0_2px_10px_-4px_rgba(225,29,72,0.14)] hover:border-rose-soft/60 hover:shadow-[0_6px_16px_-6px_rgba(225,29,72,0.22)]"
                : "border-navy/10 bg-panel shadow-sm hover:border-mint/30 hover:shadow-md"
      }`}
      style={
        overdue
          ? { backgroundColor: "color-mix(in srgb, var(--color-rose-soft) 5.5%, var(--color-panel))" }
          : noFollowUp
            ? { backgroundColor: "color-mix(in srgb, var(--color-rose-soft) 4%, var(--color-panel))" }
            : undefined
      }>
      {(overdue || noFollowUp) && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 right-0 w-[3.5px] ${overdue ? "bg-rose-soft" : "bg-rose-soft/75"}`}
        />
      )}
      {/* نوار اکشن شناور به سبک ClickUp روی هاور کارت */}
      <div
        className={`absolute left-2 top-2 z-20 flex items-center gap-0.5 rounded-md border border-navy/12 bg-panel/95 p-0.5 shadow-sm backdrop-blur-sm transition-opacity ${
          menuOpen ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {!isWon && (
          <HoverTip text="توافق موفق" align="end">
            <button type="button" onClick={() => onMove("won")} aria-label="توافق موفق"
              className="grid h-[18px] w-5 place-items-center rounded text-mist transition hover:bg-growth/15 hover:text-growth">
              <Check size={12} strokeWidth={2.4} />
            </button>
          </HoverTip>
        )}
        {!isWon && !isLost && (
          <HoverTip text="ثبت تماس سریع" align="end">
            <button type="button" onClick={onQuickCall} aria-label="ثبت تماس سریع"
              className="grid h-[18px] w-5 place-items-center rounded text-mist transition hover:bg-mint/12 hover:text-mint">
              <PhoneCall size={11} />
            </button>
          </HoverTip>
        )}
        <div className="relative">
          <HoverTip text="اقدامات بیشتر" align="end">
            <button ref={menuBtn} type="button" onClick={onMenuToggle} aria-label="اقدامات بیشتر"
              className={`grid h-[18px] w-5 place-items-center rounded transition ${
                menuOpen ? "bg-surface text-navy-deep" : "text-mist hover:bg-surface hover:text-navy"
              }`}>
              <MoreHorizontal size={12} />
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
                <Archive size={13} className="text-mist" /> خروج از پایپ‌لاین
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
      <motion.div layout initial={{ opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} className="flex min-h-[90px] flex-col justify-between">
        <div>
          {isWon && <span className="absolute inset-x-0 top-0 h-0.5 rounded-t-xl bg-growth" />}
          {isLost && <span className="absolute inset-x-0 top-0 h-0.5 rounded-t-xl bg-rose-soft/70" />}
          <div className="min-w-0 text-start">
            <h4 className="truncate text-right text-[12px] font-black text-navy-deep" dir="auto">{d.supplierName}</h4>
            <p className="mt-1 truncate text-[10px] font-bold text-mist">{d.requestTitle}</p>
            {d.meeting && (
              <p className="mt-1.5 flex items-center gap-1 text-[9.5px] font-extrabold text-sky-soft">
                <CalendarClock size={10} /> {d.meeting.scheduledAt ? `جلسه: ${fmtDate(new Date(d.meeting.scheduledAt))} ${fmtTime(new Date(d.meeting.scheduledAt))}` : "جلسه: زمان‌بندی نشده"}
              </p>
            )}
          </div>
          {(d.organization || (isLost && d.loseReason)) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {d.organization && <span className="rounded-md px-1.5 py-0.5 text-[9px] font-black" style={{ background: stageColor + "1a", color: stageColor }}>{d.organization}</span>}
              {isLost && d.loseReason && <Chip tone="rose">{d.loseReason}</Chip>}
            </div>
          )}
        </div>
        <div className="mt-4 flex items-center justify-between gap-1.5 border-t border-navy/6 pt-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {d.owner && <Avatar name={d.owner} color={colorFor(d.owner)} size={20} />}
            {isOpen && (() => {
              const prob = winProbabilityInfo(d.winProbability);
              return prob ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-black tabular-nums" style={{ background: prob.color + "1a", color: prob.color }}>
                  <span className="size-1.5 rounded-full" style={{ background: prob.color }} /> {faNum(prob.value)}٪
                </span>
              ) : null;
            })()}
            {isWon && !d.hasDeal && d.wonEstimatedAmount ? (
              <span className="inline-flex shrink-0 items-center rounded-md bg-growth/12 px-1.5 py-0.5 text-[9px] font-black tabular-nums text-growth-deep">
                ~{fmtShort(d.wonEstimatedAmount)}
              </span>
            ) : null}
          </div>
          {isOpen && (
            <div onClick={(e) => e.stopPropagation()} className="shrink-0">
              <FollowUpField
                follow={follow}
                closed={false}
                canWork={canWork}
                busy={snoozeBusy}
                onSnooze={onSnooze}
                variant="card"
              />
            </div>
          )}
          {isWon && !d.hasDeal && (
            <HoverTip text="جزئیات مالی توافق هنوز در بخش «توافق‌ها» ثبت نشده" align="end" delay={600}>
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[9px] font-black text-amber-700 dark:text-amber-300">
                <Clock size={9.5} className="shrink-0" /> جزئیات توافق
              </span>
            </HoverTip>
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

function LeadDiscoveryReports({ target }: { target: DiscoveryTarget }) {
  const { requestId, candidateId } = target;
  const report = useQuery({
    queryKey: ["discovery", requestId],
    queryFn: () => api<WebState>(`/discovery/${requestId}`),
    refetchInterval: q => {
      const data = q.state.data;
      const row = data?.added.find(item => item.web?.id === candidateId)?.web
        ?? data?.candidates.find(item => item.id === candidateId)
        ?? data?.saved?.find(item => item.id === candidateId);
      return row?.profile?.status === "pending" ? 3000 : false;
    },
  });
  const web = report.data?.added.find(row => row.web?.id === candidateId)?.web
    ?? report.data?.candidates.find(row => row.id === candidateId)
    ?? report.data?.saved?.find(row => row.id === candidateId);
  if (!web) return <p className="text-xs text-mist" role="status">{report.isPending ? "در حال دریافت اطلاعات شرکت…" : "گزارش کشف در دسترس نیست."}</p>;
  const seoSections = web.seoSections ?? {};
  const hasSeo = !!web.seoAnalysis || [seoSections.on_page_seo, seoSections.technical_seo, seoSections.open_page_score, seoSections.backlink_evidence, seoSections.broken_links].some(section => section?.status === "done");
  const seoWeb = { ...web, dataSources: web.dataSources as import("@triboon/shared").SupplierDataSource[] | undefined };
  return (
    <div className="min-w-0 space-y-4">
      <section className="rounded-2xl border border-navy/10 bg-surface p-4">
        <h3 className="mb-3 text-sm font-black text-navy-deep">معرفی شرکت</h3>
        {web.profile ? <CompanyProfile discovery profile={web.profile} requestId={requestId} />
          : <StartResearch domain={web.domain} name={web.name} requestId={requestId} />}
      </section>
      {web.aiReason && <p className="text-xs leading-6 text-navy"><strong>دلیل پیشنهاد</strong> · {web.aiReason}</p>}
      <section className="space-y-3">
        <h3 className="text-sm font-black text-navy-deep">گزارش‌های سئو</h3>
        {hasSeo ? <SeoTab web={seoWeb} requestId={requestId} /> : (
          <div className="space-y-3 rounded-2xl border border-dashed border-vio/30 bg-vio/5 p-4">
            <p className="text-sm font-extrabold text-navy-deep">هنوز تحلیل سئو انجام نشده</p>
            <p className="text-xs font-medium leading-6 text-mist">همان تحلیل سئوی کارت کشف است و بخش‌های داخلی، فنی و خارجی را جدا انتخاب می‌کند.</p>
            <SeoAnalysisButton requestId={requestId} candidateId={web.id} name={web.name} domain={web.domain} />
          </div>
        )}
      </section>
    </div>
  );
}

interface LeadDetail extends LeadCardDto {
  discovery?: DiscoveryTarget | null;
  loseNote: string | null;
  supplierNotes: string | null;
  lastCalledContactId?: string | null;
  noAnswerFollowUpDays?: number;
  contacts: {
    id: string; name: string | null; role: string | null; phone: string | null; phoneRaw: string | null; phoneDisplay: string | null;
    phoneExtension: string | null; phoneExtensionDisplay: string | null; attnName: string | null; channel: "tel" | "whatsapp" | "meet";
  }[];
  callLog: { id: number; at: string | null; outcome: CallOutcome; note: string | null; by: string | null; contact: string | null }[];
  activity: { id: string; kind: "call" | "message" | "note"; at: string | null; outcome: CallOutcome | null; channel: string | null; direction: string | null; text: string | null; by: string | null; contact: string | null }[];
  deals: DealDto[];
}

function LeadDrawer({ leadId }: { leadId: string }) {
  const { setOpenLead, toast } = useApp();
  const can = useCan();
  const confirm = useConfirm();
  const detailMode = useDetailMode();
  const splitNarrow = detailMode === "drawer";
  const [mobileTab, setMobileTab] = useState<"actions" | "chat">("actions");
  const { request, layer, openDealForm } = useStageMove();
  const [callTrigger, setCallTrigger] = useState<{ contactId?: string; seq: number } | null>(null);
  const [contactModal, setContactModal] = useState<{ edit?: LeadDetail["contacts"][number] } | null>(null);
  const [allContacts, setAllContacts] = useState(false);
  const navigate = useNavigate();
  const [returnOpen, setReturnOpen] = useState(false);
  const qcDrawer = useQueryClient();
  const assignees = useAssignees();
  const inv = () => invalidate(qcDrawer, leadId);
  const removeContact = useMutation({
    mutationFn: ({ supplierId, cid }: { supplierId: string; cid: string }) => api(`/suppliers/${supplierId}/contacts/${cid}`, { method: "DELETE" }),
    onSuccess: () => { inv(); qcDrawer.invalidateQueries({ queryKey: ["suppliers"] }); qcDrawer.invalidateQueries({ queryKey: ["contacts"] }); toast("مخاطب حذف شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "حذف انجام نشد", "danger"),
  });
  const snooze = useMutation({
    mutationFn: (a: { minutes?: number; at?: string }) => api<{ nextFollowUpAt: string }>(`/leads/${leadId}/snooze`, { method: "POST", body: a }),
    onSuccess: (res) => {
      if (res?.nextFollowUpAt) patchLeadInBoardCache(qcDrawer, leadId, { nextFollowUpAt: res.nextFollowUpAt });
      inv();
      qcDrawer.invalidateQueries({ queryKey: ["calls"] });
      toast("پیگیری به تعویق افتاد", "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const reassign = useMutation({
    mutationFn: (ownerId: string) => api(`/leads/${leadId}`, { method: "PATCH", body: { ownerId } }),
    onSuccess: () => { inv(); toast("کارشناس سرنخ عوض شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const setProbability = useMutation({
    mutationFn: (winProbability: number | null) => api(`/leads/${leadId}`, { method: "PATCH", body: { winProbability } }),
    onSuccess: (_res, winProbability) => {
      patchLeadInBoardCache(qcDrawer, leadId, { winProbability });
      inv();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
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
  const contactOptions = d.contacts.map((c) => ({ id: c.id, label: formatContactPickerLabel(c) }));

  return (
    <>
      <header className="flex items-start justify-between gap-3 border-b border-navy/8 px-5 py-3.5" style={{ background: `linear-gradient(180deg, ${st.soft}, transparent)` }}>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-right text-[19px] font-black leading-tight text-navy-deep" dir="auto">{d.supplierName}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-mist">
            <Link to={`/suppliers/${d.supplierId}`} onClick={() => setOpenLead(null)} className="flex items-center gap-1 text-vio hover:underline"><ExternalLink size={11} /> صفحهٔ تأمین‌کننده</Link>
            {d.domain && d.domain !== d.supplierName && <a href={`https://${d.domain}`} target="_blank" rel="noopener noreferrer" className="hover:text-navy" dir="ltr">{d.domain}</a>}
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-2">
          <DetailModeToggle />
          <button onClick={() => setOpenLead(null)} className="grid size-8 place-items-center rounded-full bg-panel/80 text-mist transition hover:text-navy" aria-label="بستن"><X size={15} /></button>
        </span>
      </header>

      <div className={`flex shrink-0 gap-1 border-b border-navy/8 bg-panel px-3 py-2 ${splitNarrow ? "" : "sm:hidden"}`}>
        {([["actions", "اقدامات"], ["chat", "گفتگو"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setMobileTab(k)} aria-pressed={mobileTab === k}
            className={`flex-1 rounded-full py-2 text-[11px] font-extrabold transition ${mobileTab === k ? "bg-vio text-ink" : "bg-surface text-mist hover:text-navy"}`}>{l}</button>
        ))}
      </div>
      <div className={`flex min-h-0 flex-1 flex-col ${splitNarrow ? "" : "sm:flex-row"}`}>
        <div className={`${mobileTab === "actions" ? "flex" : "hidden"} ${splitNarrow ? "" : "sm:flex sm:max-w-[62%] sm:flex-[62]"} min-h-0 min-w-0 flex-1 flex-col`}>
      <div className="scroll-thin min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
        {/* ۱) گرید مشخصات کلیدی به سبک ClickUp */}
        <section aria-label="مشخصات سرنخ" className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
          {/* وضعیت (Status + مرحله بعد + تیک توافق موفق) */}
          <div className="flex items-center gap-3 min-h-8">
            <span className="flex w-22 shrink-0 items-center gap-1.5 text-[11px] font-extrabold text-mist"><CircleDot size={13} /> وضعیت</span>
            <LeadStatusControl
              stage={d.stage}
              next={next}
              closed={closed}
              locked={d.stage === "won" && d.deals.length > 0}
              canWork={can("pipeline.work")}
              onSelect={(s) => request(d, s)}
            />
          </div>

          {/* مسئول */}
          <div className="flex items-center gap-3 min-h-8">
            <span className="flex w-22 shrink-0 items-center gap-1.5 text-[11px] font-extrabold text-mist"><UserRound size={13} /> مسئول</span>
            <div className="min-w-0 flex-1">
              {can("requests.assign") && !closed ? (
                <Select pill value={d.ownerId ?? ""} ariaLabel="کارشناس" placeholder="بدون کارشناس" onChange={(v) => v && reassign.mutate(v)}
                  options={assigneeSelectOptions(assignees.data, { id: d.ownerId, name: d.owner }, "بدون کارشناس")} />
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-extrabold text-navy-deep">
                  {d.owner && <Avatar name={d.owner} color={colorFor(d.owner)} size={20} />}
                  {d.owner ?? "بدون کارشناس"}
                </span>
              )}
            </div>
          </div>

          {/* پیگیری بعدی */}
          <div className="flex items-center gap-3 min-h-8">
            <span className="flex w-22 shrink-0 items-center gap-1.5 text-[11px] font-extrabold text-mist"><CalendarClock size={13} /> پیگیری بعدی</span>
            <FollowUpField
              follow={follow}
              closed={closed}
              canWork={can("pipeline.work")}
              busy={snooze.isPending}
              onSnooze={(a, onDone) => snooze.mutate(a, { onSuccess: onDone })}
            />
          </div>

          {/* نیاز */}
          <div className="flex items-center gap-3 min-h-8">
            <span className="flex w-22 shrink-0 items-center gap-1.5 text-[11px] font-extrabold text-mist"><GitMerge size={13} /> نیاز</span>
            <Link to={`/request/${d.requestId}`} onClick={() => setOpenLead(null)} className="group flex min-w-0 flex-1 items-center gap-1 text-[12px] font-extrabold text-navy-deep transition hover:text-vio">
              <span className="truncate">{d.requestTitle}</span>
              {d.organization && <span className="shrink-0 text-[10.5px] font-bold text-mist">· {d.organization}</span>}
              <ArrowLeft size={12} className="shrink-0 text-mist transition group-hover:-translate-x-0.5 group-hover:text-vio" />
            </Link>
          </div>

          {/* احتمال موفقیت */}
          <div className="flex items-center gap-3 min-h-8">
            <span className="flex w-22 shrink-0 items-center gap-1.5 text-[11px] font-extrabold text-mist"><Gauge size={13} /> احتمال موفقیت</span>
            <WinProbabilityField
              value={d.winProbability ?? null}
              disabled={closed || !can("pipeline.work") || setProbability.isPending}
              onChange={(v) => setProbability.mutate(v)}
            />
          </div>

          {/* ارزش برآوردی (در صورت وجود) */}
          {d.estimatedValue ? (
            <div className="flex items-center gap-3 min-h-8">
              <span className="flex w-22 shrink-0 items-center gap-1.5 text-[11px] font-extrabold text-mist"><Coins size={13} /> ارزش</span>
              <span className="text-[12px] font-extrabold text-navy-deep tabular-nums">{fmtShort(d.estimatedValue)}</span>
            </div>
          ) : null}
        </section>

        {/* ۲) یادداشت کلی مشتری (ذخیرهٔ خودکار روی پروفایل تأمین‌کننده) */}
        <SupplierNoteBox
          key={d.supplierId}
          supplierId={d.supplierId}
          leadId={leadId}
          initialNotes={d.supplierNotes ?? ""}
          editable={can("pipeline.work")}
        />

        {/* ۲) مهم‌ترین کار بعدی: با چه کسی و با چه شماره‌ای تماس بگیرد */}
        <section aria-label="تماس">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-[11px] font-black text-navy">تماس بگیرید</h4>
            {can("pipeline.work") && (
              <button type="button" onClick={() => setContactModal({})} className="inline-flex items-center gap-1 rounded-full bg-vio/8 px-2.5 py-1 text-[10.5px] font-extrabold text-vio transition hover:bg-vio/14"><UserPlus size={12} /> افزودن مخاطب</button>
            )}
          </div>
          {d.contacts.length === 0 && <p className="rounded-2xl border border-dashed border-navy/15 p-4 text-center text-[12px] font-bold text-mist">مخاطبی ثبت نشده؛ هنگام «ثبت تماس» می‌توانید مخاطب اضافه کنید.</p>}
          <ul className="space-y-2">
            {d.contacts.slice(0, allContacts ? 12 : 3).map((c, i) => (
              <li key={c.id} className={`group flex items-center gap-2.5 rounded-2xl border p-3 ${i === 0 ? "border-mint/40 bg-mint/[0.05]" : "border-navy/8 bg-panel"}`}>
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-[13px] font-black text-navy">{initialOf(c.name ?? "؟")}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-extrabold text-navy-deep">{c.name ?? c.attnName ?? "بدون نام"}</span>
                    {(c.attnName || c.role) && (
                      <span className="truncate text-[10.5px] font-bold text-mist">
                        · {[c.attnName, c.role].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                  {!c.phone && <span className="text-[11px] font-bold text-mist">{c.channel === "whatsapp" ? "واتس‌اپ" : c.channel === "meet" ? "گوگل میت" : "بدون شماره"}</span>}
                </span>
                {c.phone && (
                  <PhoneActions
                    phone={c.phone}
                    phoneExtension={c.phoneExtension}
                    display={c.phoneDisplay}
                    onDial={!closed && can("pipeline.work") ? () => {
                      setCallTrigger((prev) => ({ contactId: c.id, seq: (prev?.seq ?? 0) + 1 }));
                      if (splitNarrow) setMobileTab("chat");
                    } : undefined}
                  />
                )}
                {can("pipeline.work") && (
                  <span className="flex shrink-0 items-center gap-0.5">
                    <HoverTip text="ویرایش مخاطب">
                      <button type="button" onClick={() => setContactModal({ edit: c })} aria-label={`ویرایش ${c.name ?? "مخاطب"}`}
                        className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy">
                        <Pencil size={13} />
                      </button>
                    </HoverTip>
                    <HoverTip text="حذف مخاطب">
                      <button
                        type="button"
                        disabled={removeContact.isPending}
                        onClick={async () => {
                          if (await confirm.yes({
                            title: "مخاطب حذف شود؟",
                            message: `«${c.name ?? c.phoneDisplay ?? "بدون نام"}» از مخاطب‌های ${d.supplierName} حذف می‌شود.`,
                            confirmLabel: "حذف مخاطب",
                            danger: true,
                          })) removeContact.mutate({ supplierId: d.supplierId, cid: c.id });
                        }}
                        aria-label={`حذف ${c.name ?? "مخاطب"}`}
                        className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-rose-soft/12 hover:text-rose-deep disabled:opacity-50"
                      >
                        <Trash2 size={13} />
                      </button>
                    </HoverTip>
                  </span>
                )}
              </li>
            ))}
            {d.contacts.length > 3 && <li className="text-center"><button type="button" onClick={() => setAllContacts((v) => !v)} className="text-[11.5px] font-extrabold text-vio hover:underline">{allContacts ? "نمایش کمتر" : `نمایش ${faNum(d.contacts.length - 3)} مخاطب دیگر`}</button></li>}
          </ul>
        </section>

        {/* جلسه‌ها: چندتا برای هر سرنخ؛ مرحلهٔ «جلسه» با ثبت اولین جلسه می‌آید */}
        <LeadMeetings leadId={leadId} closed={closed} />

        {d.stage === "won" && d.deals.length === 0 && (
          <div className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.08] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex items-center gap-1.5 text-[12px] font-black text-amber-800 dark:text-amber-300">
                  <Clock size={14} className="shrink-0" /> جزئیات توافق هنوز ثبت نشده
                </p>
                {d.wonEstimatedAmount ? (
                  <p className="text-[11px] font-extrabold text-navy-deep tabular-nums">
                    مبلغ تقریبی: {fmtToman(d.wonEstimatedAmount)}
                  </p>
                ) : null}
                {d.wonNote && <p className="text-[11px] font-bold leading-5 text-navy">{d.wonNote}</p>}
              </div>
              {can("deals.manage") && (
                <button
                  type="button"
                  onClick={() => openDealForm({
                    supplier: { id: d.supplierId, name: d.supplierName },
                    leadId: d.id,
                    initialAmount: d.wonEstimatedAmount ?? d.estimatedValue,
                    initialNote: d.wonNote,
                  })}
                  className="btn-triboon shrink-0 px-3.5 py-2 text-[11.5px]"
                >
                  <Handshake size={14} /> ثبت جزئیات توافق
                </button>
              )}
            </div>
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
        {d.discovery && (
          <section aria-label="اطلاعات کشف" className="space-y-4 border-t border-navy/10 pt-5">
            <LeadDiscoveryReports target={d.discovery} />
            {!closed && can("pipeline.work") && (
              <button type="button" onClick={() => setReturnOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-panel px-3 text-xs font-bold text-navy-deep shadow-sm ring-1 ring-navy/10 hover:text-growth-deep">
                <Undo2 size={14} /> بازگرداندن به کشف
              </button>
            )}
            <UnpipelineModal leadId={leadId} open={returnOpen} onClose={() => setReturnOpen(false)}
              onDone={(target) => {
                setReturnOpen(false);
                setOpenLead(null);
                inv();
                if (target) navigate(requestDiscoveryHref(target.requestId, { candidate: target.candidateId }));
                toast(target ? "به کشف برگشت و سوابق حفظ شد" : "سرنخ بایگانی شد", "success");
              }} />
          </section>
        )}

      </div>
        </div>
        <div className={`${mobileTab === "chat" ? "flex" : "hidden"} ${splitNarrow ? "" : "sm:flex sm:max-w-[38%] sm:flex-[38]"} min-h-0 min-w-0 flex-1`}>
          <LeadCollaborationPanel
            leadId={leadId}
            enabled={!splitNarrow || mobileTab === "chat"}
            canLogCall={!closed && can("pipeline.work")}
            leadStage={d.stage}
            contacts={contactOptions}
            defaultContactId={d.lastCalledContactId ?? undefined}
            noAnswerFollowUpDays={d.noAnswerFollowUpDays}
            callTrigger={callTrigger}
            onCallLogged={({ stage, nextFollowUpAt }) => {
              patchLeadInBoardCache(qcDrawer, leadId, {
                stage: stage as StageId,
                ...(nextFollowUpAt !== null ? { nextFollowUpAt } : {}),
              });
              inv();
            }}
          />
        </div>
      </div>
      <Modal open={!!contactModal} onClose={() => setContactModal(null)} label={contactModal?.edit ? "ویرایش مخاطب" : "افزودن مخاطب"}>
        {contactModal && (
          <ContactForm
            key={contactModal.edit?.id ?? "new"}
            supplierId={d.supplierId}
            edit={contactModal.edit}
            onDone={() => setContactModal(null)}
          />
        )}
      </Modal>
      {layer}
    </>
  );
}

/* ---------- کنترل ترکیبی وضعیت (سبک ClickUp: مرحله + مرحله بعد + تیک توافق) ---------- */
function LeadStatusControl({
  stage, next, closed, locked = false, canWork, onSelect,
}: {
  stage: StageId; next: (typeof STAGES)[number] | null; closed: boolean; locked?: boolean;
  canWork: boolean; onSelect: (s: StageId) => void;
}) {
  const st = stageById(stage);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !btn.current) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    const w = 188;
    setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[aria-label="تقویم شمسی"]')) return;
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

  const showNext = !closed && canWork && !!next;
  const canChangeStage = canWork && !locked;
  return (
    <div className="flex items-center gap-1.5">
      <div className="inline-flex items-stretch overflow-hidden rounded-lg shadow-xs" style={{ background: st.color }}>
        <button
          ref={btn}
          type="button"
          disabled={!canChangeStage}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-black text-white transition hover:brightness-105 disabled:cursor-default"
        >
          {stage === "won" ? <Trophy size={11} /> : stage === "lost" ? <XCircle size={11} /> : <span className="size-1.5 rounded-full bg-white/90" />}
          <span>{st.title}</span>
          {canChangeStage && <ChevronDown size={12} className="opacity-80" />}
        </button>
        {showNext && (
          <HoverTip text={`مرحله بعد: ${next.title}`}>
            <button
              type="button"
              onClick={() => onSelect(next.id)}
              aria-label={`مرحله بعد: ${next.title}`}
              className="grid place-items-center border-s border-white/25 px-1.5 text-white transition hover:bg-black/15"
            >
              <ChevronLeft size={13} strokeWidth={2.6} />
            </button>
          </HoverTip>
        )}
      </div>
      {!closed && canWork && (
        <HoverTip text="توافق موفق">
          <button
            type="button"
            onClick={() => onSelect("won")}
            aria-label="توافق موفق"
            className="grid size-7 place-items-center rounded-lg border border-navy/12 bg-surface/70 text-mist transition hover:border-growth hover:bg-growth hover:text-white"
          >
            <Check size={14} strokeWidth={2.6} />
          </button>
        </HoverTip>
      )}
      {open && pos && createPortal(
        <div
          ref={box}
          style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 200 }}
          className="w-[188px] rounded-xl border border-navy/14 bg-panel p-1.5 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.45)]"
        >
          {STAGES.map((s) => {
            const active = s.id === stage;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => { setOpen(false); if (!active) onSelect(s.id); }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                  active ? "bg-surface text-navy-deep" : "text-navy hover:bg-surface/80"
                }`}
              >
                <span className="size-2 rounded-full" style={{ background: s.color }} />
                <span className="flex-1 text-start">{s.title}</span>
                {active && <Check size={12} className="text-vio" />}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}

/* ---------- فیلد کلیکی پیگیری بعدی (پاپ‌اور تعویق سریع + تقویم شمسی و ساعت) ---------- */
function FollowUpField({
  follow, closed, canWork, busy, onSnooze, variant = "field",
}: {
  follow: Date | null; closed: boolean; canWork: boolean; busy: boolean;
  onSnooze: (a: { minutes?: number; at?: string }, onDone: () => void) => void;
  variant?: "field" | "card";
}) {
  const [open, setOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [day, setDay] = useState(() => tehranIsoDate(follow ?? new Date()));
  const [time, setTime] = useState("10:00");
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);

  const tone = closed ? "none" : followUpTone(follow);
  const overdue = !closed && tone === "overdue";
  const label = closed ? "—" : fmtFollowUp(follow) ?? "تعیین نشده";
  const customOk = !!day && /^\d{2}:\d{2}$/.test(time) && new Date(atTehran(day, time)).getTime() > Date.now() - 60_000;
  const oneHourLaterHint = useMemo(
    () => fmtTime(new Date(Date.now() + 60 * 60_000)),
    [open],
  );

  useEffect(() => {
    if (!open) setCustomOpen(false);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !btn.current) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    const w = customOpen ? 272 : 188;
    const h = customOpen ? 160 : 172;
    const up = window.innerHeight - r.bottom < h && r.top > h;
    setPos({ top: up ? r.top - 6 : r.bottom + 6, left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), up });
  }, [open, customOpen]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[aria-label="تقویم شمسی"]')) return;
      if (e.target instanceof Node && (btn.current?.contains(e.target) || box.current?.contains(e.target))) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (closed || !canWork) {
    if (variant === "card") return null;
    return <span className="text-[12px] font-extrabold text-mist">{label}</span>;
  }

  const fullFollow = fmtFollowUp(follow);
  const cardTip = tone === "none"
    ? "تاریخ پیگیری تعیین نشده — کلیک برای تنظیم"
    : `${fullFollow ?? "پیگیری"} — کلیک برای تغییر`;

  const trigger = variant === "card" ? (
    <HoverTip text={cardTip} align="end" delay={1000}>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={cardTip}
        className={`inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full font-black tabular-nums transition ${
          tone === "none"
            ? "size-6 bg-amber-500/15 text-amber-500 ring-1 ring-amber-500/35 hover:bg-amber-500/25"
            : tone === "overdue"
              ? "gap-1 bg-rose-soft px-2 py-0.5 text-[9.5px] text-white shadow-xs hover:brightness-105"
              : tone === "today"
                ? "gap-1 bg-growth px-2 py-0.5 text-[9.5px] text-white shadow-xs hover:brightness-105"
                : "gap-1 bg-surface px-2 py-0.5 text-[9.5px] text-mist hover:bg-navy/10 hover:text-navy"
        }`}
      >
        {tone === "none" ? (
          <AlertTriangle size={12.5} className="shrink-0" />
        ) : (
          <>
            <CalendarClock size={10} className="shrink-0" />
            <span>{fmtFollowUpCompact(follow)}</span>
          </>
        )}
      </button>
    </HoverTip>
  ) : (
    <button
      ref={btn}
      type="button"
      onClick={() => setOpen((v) => !v)}
      aria-expanded={open}
      className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-extrabold transition ${
        overdue
          ? "bg-rose-soft/10 text-rose-deep hover:bg-rose-soft/18"
          : tone === "today"
            ? "bg-growth/12 text-growth-deep hover:bg-growth/18"
            : follow
              ? "text-navy-deep hover:bg-surface"
              : "bg-rose-soft/8 text-rose-deep hover:bg-rose-soft/14"
      }`}
    >
      {tone === "none" && <AlertTriangle size={12} className="shrink-0 text-amber-500" />}
      <span>{label}</span>
      <ChevronDown size={12} className="opacity-60" />
    </button>
  );

  return (
    <>
      {trigger}
      {open && pos && createPortal(
        <div
          ref={box}
          style={{ position: "fixed", left: pos.left, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), zIndex: 200 }}
          onClick={(e) => e.stopPropagation()}
          className={`rounded-xl border border-navy/14 bg-panel shadow-[0_14px_38px_-10px_rgba(0,0,0,0.45)] ${customOpen ? "w-[272px] p-3" : "w-[188px] p-1.5"}`}
        >
          {!customOpen ? (
            <div className="space-y-0.5">
              {([
                { label: "۱ ساعت بعد", hint: oneHourLaterHint, payload: () => ({ minutes: 60 }) },
                { label: "فردا صبح", hint: "۱۰:۰۰", payload: () => ({ at: atTehran(addDaysIso(tehranIsoDate(new Date()), 1), "10:00") }) },
                { label: "۳ روز دیگر", hint: "۱۰:۰۰", payload: () => ({ at: atTehran(addDaysIso(tehranIsoDate(new Date()), 3), "10:00") }) },
              ] as const).map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={busy}
                  onClick={() => onSnooze(item.payload(), () => setOpen(false))}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-extrabold text-navy transition hover:bg-surface/80 hover:text-navy-deep disabled:opacity-50"
                >
                  <span>{item.label}</span>
                  {item.hint && <span className="text-[10px] font-bold text-mist tabular-nums">{item.hint}</span>}
                </button>
              ))}
              <div className="my-1 border-t border-navy/10" />
              <button
                type="button"
                disabled={busy}
                onClick={() => setCustomOpen(true)}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-extrabold text-vio transition hover:bg-vio/8 disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock size={12.5} />
                  زمان دلخواه
                </span>
                <ChevronLeft size={12} className="opacity-70" />
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-black text-navy-deep">انتخاب تاریخ و ساعت</span>
                <button
                  type="button"
                  onClick={() => setCustomOpen(false)}
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-extrabold text-mist transition hover:bg-surface hover:text-navy"
                >
                  بازگشت
                </button>
              </div>
              <div className="grid grid-cols-[1fr_84px] gap-2">
                <JalaliDateInput value={day} onChange={setDay} showPeriod={false} />
                <TimeInput value={time} onChange={setTime} ariaLabel="ساعت پیگیری" />
              </div>
              <button
                type="button"
                disabled={!customOk || busy}
                onClick={() => onSnooze({ at: atTehran(day, time) }, () => setOpen(false))}
                className="btn-triboon w-full justify-center py-2 text-[11.5px] disabled:opacity-50"
              >
                ثبت
              </button>
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

/* ---------- انتخابگر احتمال موفقیت (۴ سطح رنگی + درصد معادل) ---------- */
function WinProbabilityField({
  value, disabled, onChange,
}: {
  value: number | null; disabled: boolean; onChange: (v: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const current = winProbabilityInfo(value);

  useLayoutEffect(() => {
    if (!open || !btn.current) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    const w = 188;
    setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[aria-label="تقویم شمسی"]')) return;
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
      <button
        ref={btn}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-extrabold transition disabled:cursor-default ${
          current ? "hover:brightness-95" : "text-mist hover:bg-surface hover:text-navy"
        }`}
        style={current ? { background: current.color + "18", color: current.color } : undefined}
      >
        {current ? (
          <>
            <span className="size-2 rounded-full" style={{ background: current.color }} />
            <span>{current.label} · {faNum(current.value)}٪</span>
          </>
        ) : (
          <span>تعیین نشده</span>
        )}
        {!disabled && <ChevronDown size={12} className="opacity-65" />}
      </button>
      {open && pos && createPortal(
        <div
          ref={box}
          role="listbox"
          style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 200 }}
          className="w-[188px] rounded-xl border border-navy/14 bg-panel p-1.5 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.45)]"
        >
          {WIN_PROBABILITIES.map((p) => {
            const active = value === p.value;
            return (
              <button
                key={p.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => { setOpen(false); if (!active) onChange(p.value); }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-extrabold transition ${
                  active ? "bg-surface text-navy-deep" : "text-navy hover:bg-surface/80"
                }`}
              >
                <span className="size-2 rounded-full" style={{ background: p.color }} />
                <span className="flex-1 text-start">{p.label}</span>
                <span className="text-[10.5px] font-bold text-mist tabular-nums">{faNum(p.value)}٪</span>
                {active && <Check size={12} className="text-vio" />}
              </button>
            );
          })}
          {value != null && (
            <>
              <div className="my-1 border-t border-navy/10" />
              <button
                type="button"
                onClick={() => { setOpen(false); onChange(null); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-mist transition hover:bg-surface hover:text-navy"
              >
                تعیین نشده
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

/* ---------- یادداشت کلی مشتری (ذخیرهٔ خودکار روی suppliers.notes) ---------- */
function SupplierNoteBox({
  supplierId, leadId, initialNotes, editable,
}: {
  supplierId: string; leadId: string; initialNotes: string; editable: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [val, setVal] = useState(initialNotes);
  const [savedAt, setSavedAt] = useState<number>(0);
  const lastSaved = useRef(initialNotes);

  useEffect(() => {
    setVal(initialNotes);
    lastSaved.current = initialNotes;
  }, [initialNotes]);

  const save = useMutation({
    mutationFn: (notes: string) => api(`/suppliers/${supplierId}`, { method: "PATCH", body: { notes: notes.trim() || null } }),
    onSuccess: (_d, notes) => {
      lastSaved.current = notes;
      setSavedAt(Date.now());
      qc.invalidateQueries({ queryKey: ["leads", "detail", leadId] });
      qc.invalidateQueries({ queryKey: ["suppliers"] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره یادداشت انجام نشد", "danger"),
  });

  const onBlur = () => {
    if (!editable || val.trim() === lastSaved.current.trim()) return;
    save.mutate(val);
  };

  return (
    <section aria-label="یادداشت کلی" className="rounded-2xl border border-navy/10 bg-surface/35 p-3 transition-colors focus-within:border-vio/40 focus-within:bg-panel">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-black text-navy">
          <FileText size={13} className="text-mist" /> یادداشت کلی
        </span>
        {save.isPending ? (
          <span className="text-[10px] font-bold text-mist">در حال ذخیره…</span>
        ) : savedAt > 0 && val.trim() === lastSaved.current.trim() ? (
          <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-growth"><Check size={11} /> ذخیره شد</span>
        ) : null}
      </div>
      <textarea
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onBlur={onBlur}
        readOnly={!editable}
        rows={2}
        maxLength={3000}
        placeholder="توضیحات یا یادداشت کلی دربارهٔ این تأمین‌کننده بنویسید…"
        className="w-full resize-y bg-transparent text-[12px] font-bold leading-6 text-navy-deep placeholder:text-mist/70 focus:outline-none"
      />
    </section>
  );
}

/* ---------- مودال سبک تأیید موفقیت (مبلغ تقریبی و خلاصه اختیاری) ---------- */
function WinConfirmForm({
  lead, busy, canDeals, onConfirm, onOpenDealNow, onCancel,
}: {
  lead: LeadCardDto; busy: boolean; canDeals: boolean;
  onConfirm: (amount: number | null, note: string | null) => void;
  onOpenDealNow: (amount: number | null, note: string | null) => void;
  onCancel: () => void;
}) {
  const [amount, setAmount] = useState(() => (lead.estimatedValue ? fmtInput(String(lead.estimatedValue)) : ""));
  const [note, setNote] = useState("");
  const parsed = parseToman(amount);
  const suggestions = suggestAmounts(parsed);
  const words = parsed >= 1000 ? fmtAmountWords(parsed) : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm(parsed > 0 ? parsed : null, note.trim() || null);
      }}
    >
      <span className="grid size-12 place-items-center rounded-2xl bg-growth/12 text-growth-deep">
        <Trophy size={22} />
      </span>
      <h3 className="mt-3 text-lg font-black text-navy-deep" dir="auto">توافق با {lead.supplierName} موفق شد؟</h3>
      <p className="mt-1 text-[11.5px] font-bold text-mist">{lead.requestTitle}</p>

      <div className="mt-5 space-y-3.5">
        <div>
          <label className="mb-1.5 flex items-center justify-between text-[11.5px] font-black text-navy">
            <span>مبلغ تقریبی توافق (تومان)</span>
            <span className="text-[10px] font-bold text-mist">اختیاری</span>
          </label>
          <input
            value={amount}
            onChange={(e) => setAmount(fmtInput(e.target.value))}
            dir="ltr"
            inputMode="numeric"
            autoFocus
            placeholder="مثلاً ۵۰۰,۰۰۰,۰۰۰"
            className="field text-left font-black tabular-nums"
          />
          {suggestions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {suggestions.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setAmount(fmtInput(String(v)))}
                  className="rounded-full border border-growth/30 bg-growth/8 px-2.5 py-0.5 text-[10.5px] font-extrabold text-growth-deep transition hover:bg-growth/15"
                >
                  {fmtAmountWords(v)}
                </button>
              ))}
            </div>
          )}
          <p className="mt-1.5 text-[10.5px] font-bold text-mist">
            {words ? <span className="font-extrabold text-growth-deep">{words} · </span> : null}
            صرفاً برآوردی است؛ جزئیات مالی و کمیسیون در بخش «توافق‌ها» ثبت می‌شود.
          </p>
        </div>

        <div>
          <label className="mb-1.5 flex items-center justify-between text-[11.5px] font-black text-navy">
            <span>خلاصهٔ توافق</span>
            <span className="text-[10px] font-bold text-mist">اختیاری</span>
          </label>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="مثلاً: ۱۰ دستگاه لپ‌تاپ در ازای رپورتاژ و بک‌لینک"
            className="field text-[12px]"
          />
        </div>
      </div>

      <div className="mt-5 flex gap-2.5">
        <button
          type="submit"
          disabled={busy}
          className="flex-1 rounded-full bg-growth py-3 text-[12.5px] font-extrabold text-white shadow-[0_8px_20px_-8px_rgba(0,125,107,0.55)] transition hover:brightness-105 disabled:opacity-50"
        >
          {busy ? "در حال ثبت…" : "ثبت موفقیت"}
        </button>
        <button type="button" onClick={onCancel} className="btn-ghost px-5 py-3 text-[12px]">انصراف</button>
      </div>

      {canDeals && (
        <div className="mt-3 text-center">
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpenDealNow(parsed > 0 ? parsed : null, note.trim() || null)}
            className="inline-flex items-center gap-1 text-[11px] font-extrabold text-vio hover:underline disabled:opacity-50"
          >
            <Handshake size={12.5} /> همین حالا جزئیات کامل توافق را هم ثبت می‌کنم
          </button>
        </div>
      )}
    </form>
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
