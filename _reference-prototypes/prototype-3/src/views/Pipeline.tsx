import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftRight,
  CalendarClock,
  Check,
  Handshake,
  MessageSquare,
  Percent,
  Phone,
  PhoneCall,
  Send,
  ShieldCheck,
  StickyNote,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { cn } from "../utils/cn";
import { useApp } from "../store";
import {
  LOSS_REASONS,
  nextStageOf,
  QUICK_LOGS,
  stageById,
  STAGES,
  type ActivityKind,
  type Lead,
  type StageId,
} from "../lib/data";
import { faGroup, faNum, parseAmount, formatAmountInput, tomanChip, tomanShort } from "../lib/format";
import { AvatarInitial, FieldLabel, Kicker, Reveal, StageDots } from "../components/ui";

/* ═══ متای نوع رویداد ═══ */

const KIND_META: Record<ActivityKind, { hex: string; icon: React.ElementType; label: string }> = {
  call: { hex: "#0b3d59", icon: PhoneCall, label: "تماس" },
  note: { hex: "#3d6b8c", icon: StickyNote, label: "یادداشت" },
  move: { hex: "#d97706", icon: ArrowLeftRight, label: "انتقال" },
  deal: { hex: "#008a76", icon: Handshake, label: "توافق" },
  lost: { hex: "#e11d48", icon: XCircle, label: "ناموفق" },
  enrich: { hex: "#006b5c", icon: ShieldCheck, label: "اعتبارسنجی" },
};

/* ═══ کارت لید ═══ */

const LeadCard: React.FC<{
  lead: Lead;
  onOpen: (id: string) => void;
}> = ({ lead, onOpen }) => {
  const { setDragLeadId } = useApp();
  const won = lead.stage === "won";
  const lost = lead.stage === "lost";
  const today = lead.next?.startsWith("امروز");

  return (
    <motion.button
      layout
      layoutId={lead.id}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      draggable
      onDragStart={(e) => {
        setDragLeadId(lead.id);
        (e as unknown as React.DragEvent).dataTransfer?.setData("text/plain", lead.id);
      }}
      onDragEnd={() => setDragLeadId(null)}
      onClick={() => onOpen(lead.id)}
      className={cn(
        "group relative w-full cursor-grab rounded-2xl border bg-white p-3 text-right shadow-sm transition-all duration-200 lg:cursor-grab",
        "hover:-translate-y-0.5 hover:shadow-[0_14px_28px_-14px_rgba(0,53,68,.35)] active:cursor-grabbing",
        won
          ? "border-growth/35 bg-growth/[0.05]"
          : lost
            ? "border-rose-soft/30 bg-rose-soft/[0.04]"
            : "border-navy/10 hover:border-mint/30"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h5 className="truncate text-[12.5px] font-extrabold text-navy-deep">{lead.company}</h5>
          <p className="mt-0.5 truncate text-[9.5px] font-bold text-mist">{lead.requestTitle}</p>
        </div>
        <span
          className="grid size-8 shrink-0 place-items-center rounded-lg text-[10px] font-extrabold fa-tnum"
          style={{
            background: `${stageById(lead.stage).hex}14`,
            color: stageById(lead.stage).hex,
          }}
          title="امتیاز کشف"
        >
          {faNum(lead.score)}
        </span>
      </div>

      <div className="mt-2 flex items-center gap-1.5 text-[10px] font-bold text-mist">
        <Phone size={10} />
        <span className="truncate">{lead.contact}</span>
        <span className="ltr fa-tnum shrink-0">{lead.phone}</span>
      </div>

      {lead.next && !won && !lost && (
        <div
          className={cn(
            "mt-2 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[10px] font-extrabold",
            today ? "bg-mint/[0.08] text-mint-deep" : "bg-ink-2 text-navy/80"
          )}
        >
          <CalendarClock size={11} />
          اقدام بعدی: {lead.next}
          {today && <span className="relative mr-auto flex size-1.5"><span className="absolute size-full animate-ping rounded-full bg-mint opacity-60" /><span className="relative size-1.5 rounded-full bg-mint" /></span>}
        </div>
      )}

      {won && lead.value && (
        <div className="mt-2 flex items-center justify-between rounded-lg bg-growth/10 px-2 py-1.5 text-[10.5px] font-extrabold text-growth-deep">
          <span className="flex items-center gap-1">
            <Wallet size={11} />
            {tomanChip(lead.value)}
          </span>
          <span className="fa-tnum">کمیسیون {faNum(lead.commissionPct ?? 0)}٪</span>
        </div>
      )}

      {lost && lead.reason && (
        <div className="mt-2 truncate rounded-lg bg-rose-soft/10 px-2 py-1.5 text-[10px] font-extrabold text-rose-deep">
          دلیل: {lead.reason}
        </div>
      )}

      <div className="mt-2.5 flex items-center justify-between border-t border-navy/5 pt-2">
        <StageDots stage={lead.stage} />
        <span className="text-[9px] font-bold text-mist/80">{lead.addedAt}</span>
      </div>
    </motion.button>
  );
};

/* ═══ ستون پایپ‌لاین ═══ */

const Column: React.FC<{
  stage: (typeof STAGES)[number];
  leads: Lead[];
  onOpen: (id: string) => void;
  onDropTo: (leadId: string, stage: StageId) => void;
}> = ({ stage, leads, onOpen, onDropTo }) => {
  const { dragLeadId } = useApp();
  const [over, setOver] = useState(false);
  const won = stage.id === "won";
  const lostWip = stage.id === "lost";
  const totalValue = won ? leads.reduce((a, l) => a + (l.value ?? 0), 0) : 0;

  return (
    <div
      className={cn(
        "flex w-[286px] shrink-0 snap-start flex-col rounded-[22px] border transition-all duration-200 md:w-[300px]",
        over
          ? "border-mint/50 bg-mint/[0.05] shadow-[0_0_0_4px_rgba(200,25,63,.08)]"
          : "border-navy/8 bg-ink-2/70"
      )}
      onDragOver={(e) => {
        if (dragLeadId) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (dragLeadId) onDropTo(dragLeadId, stage.id);
      }}
    >
      <div className="flex items-center gap-2 px-3.5 pb-2.5 pt-3.5">
        <span
          className="size-2.5 rounded-full"
          style={{ background: stage.hex, boxShadow: `0 0 0 3px ${stage.hex}1f` }}
        />
        <span className="truncate text-[12.5px] font-extrabold text-navy-deep">{stage.title}</span>
        <span
          className="grid min-w-5 place-items-center rounded-full px-1.5 py-0.5 text-[10px] font-extrabold fa-tnum"
          style={{ background: stage.soft, color: stage.hex }}
        >
          {faNum(leads.length)}
        </span>
        {won && totalValue > 0 && (
          <span className="mr-auto truncate text-[9.5px] font-extrabold text-growth-deep fa-tnum">
            {tomanChip(totalValue)}
          </span>
        )}
      </div>
      <p className="border-b border-navy/5 px-3.5 pb-2.5 text-[9.5px] font-bold text-mist/80">
        {stage.hint}
      </p>

      <div className="thin-scrollbar flex flex-1 flex-col gap-2.5 overflow-y-auto p-2.5 lg:max-h-[calc(100dvh-320px)]">
        <AnimatePresence mode="popLayout">
          {leads.map((l) => (
            <LeadCard key={l.id} lead={l} onOpen={onOpen} />
          ))}
        </AnimatePresence>
        {leads.length === 0 && (
          <div
            className={cn(
              "grid place-items-center rounded-2xl border-2 border-dashed px-3 py-8 text-center text-[10.5px] font-bold transition-colors",
              lostWip ? "border-rose-soft/25 text-rose-soft/60" : "border-navy/12 text-mist/60"
            )}
          >
            {over ? "اینجا رها کنید" : "کارت‌ها را این‌جا رها کنید"}
          </div>
        )}
      </div>
    </div>
  );
};

/* ═══ مودال پایه ═══ */

const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}> = ({ open, onClose, children, wide }) => (
  <AnimatePresence>
    {open && (
      <>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[75] bg-navy-deep/40 backdrop-blur-sm"
        />
        <div className="pointer-events-none fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center">
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.97 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              "glass-strong pointer-events-auto w-full overflow-hidden rounded-[24px]",
              wide ? "max-w-lg" : "max-w-md"
            )}
            role="dialog"
            aria-modal
          >
            {children}
          </motion.div>
        </div>
      </>
    )}
  </AnimatePresence>
);

/* ═══ مودال ثبت توافق ═══ */

const DealModal: React.FC<{ lead: Lead | null; onClose: () => void }> = ({ lead, onClose }) => {
  const { closeDeal } = useApp();
  const [amount, setAmount] = useState<number>(0);
  const [pct, setPct] = useState(3);

  const open = !!lead;
  const commission = Math.round((amount * pct) / 100);

  const confirm = () => {
    if (!lead || amount <= 0) return;
    closeDeal(lead.id, amount, pct);
    setAmount(0);
    setPct(3);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose}>
      {lead && (
        <div>
          <div className="relative bg-growth-deep p-5 text-white">
            <div className="bg-dots absolute inset-0 opacity-20" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,.3) 1px, transparent 1.2px)" }} />
            <div className="relative flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="grid size-10 place-items-center rounded-xl bg-white/15">
                  <Handshake size={18} />
                </span>
                <div>
                  <h4 className="text-[15px] font-extrabold">ثبت توافق تهاتر</h4>
                  <p className="text-[11px] font-bold text-white/75">{lead.company}</p>
                </div>
              </div>
              <button onClick={onClose} className="grid size-8 place-items-center rounded-lg bg-white/10 transition hover:bg-white/20" aria-label="بستن">
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="space-y-5 p-5">
            <div>
              <FieldLabel required hint="ارزش نهایی توافق">مبلغ توافق</FieldLabel>
              <div className="field flex items-center gap-2 px-4 py-1">
                <Wallet size={16} className="shrink-0 text-growth-deep" />
                <input
                  autoFocus
                  inputMode="numeric"
                  className="w-full bg-transparent py-3 text-[16px] font-extrabold outline-none fa-tnum"
                  placeholder="۰"
                  value={amount ? faGroup(amount) : ""}
                  onChange={(e) => setAmount(parseAmount(formatAmountInput(e.target.value)))}
                />
                <span className="shrink-0 text-[11px] font-extrabold text-mist">تومان</span>
              </div>
              {amount > 0 && (
                <p className="mt-1.5 text-[11px] font-bold text-growth-deep">{tomanShort(amount)}</p>
              )}
            </div>

            <div>
              <FieldLabel hint="نرخ کمیسیون این نوع تهاتر (۰ تا ۶٪)">کمیسیون فروشگاه</FieldLabel>
              <div className="grid grid-cols-3 gap-2">
                {[2, 3, 6].map((v) => (
                  <button
                    key={v}
                    onClick={() => setPct(v)}
                    className={cn(
                      "rounded-xl border px-2 py-3 text-center transition-all",
                      pct === v ? "border-growth/50 bg-growth/[0.08]" : "border-navy/12 bg-white hover:border-navy/30"
                    )}
                  >
                    <Percent size={12} className={cn("mx-auto mb-1", pct === v ? "text-growth-deep" : "text-mist")} />
                    <span className={cn("block text-[15px] font-extrabold fa-tnum", pct === v ? "text-growth-deep" : "text-navy")}>
                      {faNum(v)}٪
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-growth/[0.07] px-4 py-3">
              <span className="text-[11.5px] font-extrabold text-navy">کمیسیون این ماه برای فروشگاه</span>
              <span className="text-[14px] font-extrabold text-growth-deep fa-tnum">
                {commission ? tomanShort(commission) : "—"}
              </span>
            </div>

            <button
              onClick={confirm}
              disabled={amount <= 0}
              className="btn-triboon w-full bg-growth py-3.5 text-[13.5px] hover:bg-growth-deep"
              style={{ boxShadow: "0 10px 24px -8px rgba(0,138,118,.55)" }}
            >
              <Check size={16} strokeWidth={3} />
              تأیید و ثبت در لیست تهاتر
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};

/* ═══ مودال ناموفق ═══ */

const LostModal: React.FC<{ lead: Lead | null; onClose: () => void }> = ({ lead, onClose }) => {
  const { loseDeal } = useApp();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const open = !!lead;

  const confirm = () => {
    if (!lead || !reason) return;
    loseDeal(lead.id, reason, note || undefined);
    setReason("");
    setNote("");
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose}>
      {lead && (
        <div className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="grid size-10 place-items-center rounded-xl bg-rose-soft/10 text-rose-soft">
                <XCircle size={18} />
              </span>
              <div>
                <h4 className="text-[15px] font-extrabold text-navy-deep">خروج از چرخهٔ تهاتر</h4>
                <p className="text-[11px] font-bold text-mist">{lead.company}</p>
              </div>
            </div>
            <button onClick={onClose} className="btn-ghost size-8 rounded-lg p-0" aria-label="بستن">
              <X size={14} />
            </button>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <FieldLabel required hint="برای گزارش‌دهی و تحلیل قیف">دلیل ناموفقی</FieldLabel>
              <div className="flex flex-wrap gap-2">
                {LOSS_REASONS.map((r) => (
                  <button
                    key={r}
                    onClick={() => setReason(r)}
                    className={cn(
                      "rounded-full border px-3.5 py-2 text-[11px] font-extrabold transition-all",
                      reason === r
                        ? "border-rose-soft/60 bg-rose-soft/[0.08] text-rose-deep"
                        : "border-navy/12 bg-white text-navy/80 hover:border-navy/30"
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <FieldLabel hint="اختیاری">یادداشت بایگانی</FieldLabel>
              <textarea
                rows={2}
                className="field resize-none px-4 py-3 text-[12.5px] font-medium leading-6"
                placeholder="جزئیات بیشتر برای حافظهٔ سازمانی تهاتر…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <button
              onClick={confirm}
              disabled={!reason}
              className="btn-triboon w-full bg-rose-soft py-3.5 text-[13.5px] hover:bg-rose-deep"
              style={{ boxShadow: "0 10px 24px -8px rgba(225,29,72,.5)" }}
            >
              بایگانی به‌عنوان ناموفق
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};

/* ═══ دراور لید ═══ */

const LeadDrawer: React.FC<{
  lead: Lead | null;
  onClose: () => void;
  onDeal: (l: Lead) => void;
  onLost: (l: Lead) => void;
}> = ({ lead, onClose, onDeal, onLost }) => {
  const { moveLead, logActivity } = useApp();
  const [note, setNote] = useState("");
  const open = !!lead;
  const next = lead ? nextStageOf(lead.stage) : null;
  const done = lead?.stage === "won" || lead?.stage === "lost";

  const submitNote = () => {
    if (!lead || !note.trim()) return;
    logActivity(lead.id, "note", note.trim());
    setNote("");
  };

  return (
    <AnimatePresence>
      {open && lead && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[72] bg-navy-deep/35 backdrop-blur-[3px]"
          />
          <motion.aside
            initial={{ x: "-105%" }}
            animate={{ x: 0 }}
            exit={{ x: "-105%" }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-y-0 left-0 z-[74] flex w-full max-w-full flex-col bg-white shadow-2xl sm:max-w-[440px] lg:max-w-[480px]"
            role="dialog"
            aria-label={`جزئیات لید ${lead.company}`}
          >
            {/* سربرگ دراور */}
            <div className="relative overflow-hidden bg-navy-deep p-5 text-white">
              <div
                className="absolute inset-0 opacity-60"
                style={{
                  background: `radial-gradient(360px 140px at 90% 0%, ${stageById(lead.stage).hex}44, transparent 60%)`,
                }}
              />
              <div className="relative">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <AvatarInitial name={lead.company} size={48} className="!rounded-2xl ring-2 ring-white/20" />
                    <div>
                      <h4 className="text-[16px] font-extrabold">{lead.company}</h4>
                      <p className="mt-0.5 text-[10.5px] font-bold text-white/65">{lead.field}</p>
                    </div>
                  </div>
                  <button onClick={onClose} className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/10 transition hover:bg-white/20" aria-label="بستن">
                    <X size={15} />
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-1.5">
                  {STAGES.filter((s) => s.id !== "lost").map((s) => (
                    <button
                      key={s.id}
                      onClick={() => (s.id === "won" ? onDeal(lead) : moveLead(lead.id, s.id))}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-[10px] font-extrabold transition-all",
                        lead.stage === s.id
                          ? "bg-white text-navy-deep shadow"
                          : "bg-white/10 text-white/75 hover:bg-white/20"
                      )}
                    >
                      {s.title}
                    </button>
                  ))}
                  <button
                    onClick={() => onLost(lead)}
                    className={cn(
                      "rounded-full px-3 py-1.5 text-[10px] font-extrabold transition-all",
                      lead.stage === "lost"
                        ? "bg-rose-soft text-white"
                        : "bg-white/10 text-white/75 hover:bg-rose-soft/60"
                    )}
                  >
                    ناموفق
                  </button>
                </div>
              </div>
            </div>

            <div className="thin-scrollbar flex-1 overflow-y-auto">
              {/* اطلاعات تماس */}
              <div className="grid grid-cols-2 gap-2.5 border-b border-navy/8 p-4">
                <a
                  href={`tel:${lead.phone}`}
                  onClick={(e) => e.preventDefault()}
                  className="flex items-center gap-2.5 rounded-2xl border border-navy/10 bg-ink-2/60 p-3 transition hover:border-mint/30 hover:bg-white"
                >
                  <span className="grid size-9 place-items-center rounded-xl bg-mint text-white">
                    <Phone size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[11.5px] font-extrabold text-navy-deep">{lead.contact}</span>
                    <span className="ltr block text-right text-[10px] font-bold text-mist fa-tnum">{lead.phone}</span>
                  </span>
                </a>
                <div className="flex items-center gap-2.5 rounded-2xl border border-navy/10 bg-ink-2/60 p-3">
                  <span className="grid size-9 place-items-center rounded-xl bg-vio text-white">
                    <CalendarClock size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] font-bold text-mist">اقدام بعدی</span>
                    <span className="block truncate text-[11.5px] font-extrabold text-navy-deep">
                      {lead.next ?? "تعیین نشده"}
                    </span>
                  </span>
                </div>
              </div>

              {/* درخواست مرتبط */}
              <div className="border-b border-navy/8 p-4">
                <div className="flex items-center justify-between rounded-2xl bg-surface/70 px-4 py-3">
                  <div className="min-w-0">
                    <span className="text-[9.5px] font-extrabold text-mist">درخواست مرتبط</span>
                    <p className="truncate text-[12.5px] font-extrabold text-navy-deep">{lead.requestTitle}</p>
                  </div>
                  <span className="ltr shrink-0 rounded-md bg-navy-deep px-2 py-1 text-[9px] font-extrabold text-white">
                    {lead.requestId}
                  </span>
                </div>
              </div>

              {/* اکشن‌ها */}
              {!done && (
                <div className="grid grid-cols-2 gap-2 border-b border-navy/8 p-4">
                  {next && (
                    <button
                      onClick={() => moveLead(lead.id, next)}
                      className="btn-triboon col-span-2 py-3 text-[12.5px]"
                    >
                      انتقال به مرحلهٔ بعد: «{stageById(next).title}»
                    </button>
                  )}
                  <button
                    onClick={() => onDeal(lead)}
                    className="rounded-xl border border-growth/40 bg-growth/[0.07] py-2.5 text-[12px] font-extrabold text-growth-deep transition hover:bg-growth/[0.14]"
                  >
                    <Handshake size={14} className="mb-0.5 ml-1 inline" />
                    ثبت توافق
                  </button>
                  <button
                    onClick={() => onLost(lead)}
                    className="rounded-xl border border-rose-soft/40 bg-rose-soft/[0.06] py-2.5 text-[12px] font-extrabold text-rose-deep transition hover:bg-rose-soft/[0.12]"
                  >
                    <XCircle size={14} className="mb-0.5 ml-1 inline" />
                    ناموفق — بایگانی
                  </button>
                </div>
              )}
              {lead.stage === "won" && (
                <div className="border-b border-navy/8 p-4">
                  <div className="flex items-center justify-between rounded-2xl bg-growth/[0.08] px-4 py-3.5">
                    <span className="flex items-center gap-2 text-[12px] font-extrabold text-growth-deep">
                      <Handshake size={16} />
                      توافق ثبت‌شده در لیست تهاتر
                    </span>
                    <span className="text-[14px] font-extrabold text-growth-deep fa-tnum">
                      {lead.value ? tomanShort(lead.value) : ""}
                    </span>
                  </div>
                </div>
              )}
              {lead.stage === "lost" && (
                <div className="border-b border-navy/8 p-4">
                  <div className="rounded-2xl bg-rose-soft/[0.07] px-4 py-3.5 text-[12px] font-extrabold text-rose-deep">
                    <XCircle size={16} className="mb-0.5 ml-1.5 inline" />
                    بایگانی به‌عنوان ناموفق — {lead.reason}
                  </div>
                </div>
              )}

              {/* ثبت سریع */}
              {!done && (
                <div className="border-b border-navy/8 p-4">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold text-navy-deep">
                    <MessageSquare size={13} className="text-mint" />
                    ثبت گزارش تماس / یادداشت
                  </div>
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {QUICK_LOGS.map((q) => (
                      <button
                        key={q.label}
                        onClick={() => logActivity(lead.id, q.kind, q.label)}
                        className="rounded-full border border-navy/12 bg-ink-2/70 px-3 py-1.5 text-[10.5px] font-bold text-navy transition hover:border-mint/35 hover:bg-mint/[0.06] hover:text-mint-deep"
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                  <div className="field flex items-center gap-2 px-3 py-1">
                    <input
                      className="w-full bg-transparent py-2.5 text-[12.5px] font-medium outline-none"
                      placeholder="خلاصهٔ تماس یا یادداشت دستی…"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && submitNote()}
                    />
                    <button
                      onClick={submitNote}
                      disabled={!note.trim()}
                      className="grid size-8 shrink-0 place-items-center rounded-lg bg-mint text-white transition disabled:opacity-40"
                      aria-label="ثبت"
                    >
                      <Send size={13} />
                    </button>
                  </div>
                </div>
              )}

              {/* تایم‌لاین */}
              <div className="p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[11px] font-extrabold text-navy-deep">تایم‌لاین تعامل</span>
                  <Kicker className="text-[8px]">TIMELINE</Kicker>
                </div>
                <div className="relative space-y-4 pr-4">
                  <span className="absolute bottom-2 right-[7px] top-1.5 w-px bg-gradient-to-b from-mint/30 via-navy/12 to-transparent" />
                  {[...lead.activities].map((a) => {
                      const meta = KIND_META[a.kind];
                      const Icon = meta.icon;
                      return (
                        <div key={a.id} className="relative">
                          <span
                            className="absolute -right-4 top-0.5 grid size-4 place-items-center rounded-full text-white ring-4 ring-white"
                            style={{ background: meta.hex }}
                          >
                            <Icon size={8.5} />
                          </span>
                          <div className="rounded-xl bg-ink-2/70 px-3 py-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[9.5px] font-extrabold" style={{ color: meta.hex }}>
                                {meta.label}
                              </span>
                              <span className="text-[9px] font-bold text-mist/80">{a.at}</span>
                            </div>
                            <p className="mt-1 text-[11.5px] font-semibold leading-5.5 text-navy/95">{a.text}</p>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};

/* ═══ صفحهٔ پایپ‌لاین ═══ */

export const Pipeline: React.FC = () => {
  const { leads, moveLead, openLeadId, setOpenLeadId, dragLeadId } = useApp();
  const [dealFor, setDealFor] = useState<Lead | null>(null);
  const [lostFor, setLostFor] = useState<Lead | null>(null);

  const byStage = useMemo(() => {
    const map = Object.fromEntries(STAGES.map((s) => [s.id, [] as Lead[]])) as Record<StageId, Lead[]>;
    for (const l of leads) map[l.stage].push(l);
    return map;
  }, [leads]);

  const active = leads.filter((l) => l.stage !== "won" && l.stage !== "lost");
  const wonCount = byStage.won.length;
  const lostCount = byStage.lost.length;
  const rate = wonCount + lostCount ? Math.round((wonCount / (wonCount + lostCount)) * 100) : 0;
  const wonValue = byStage.won.reduce((a, l) => a + (l.value ?? 0), 0);
  const openLead = leads.find((l) => l.id === openLeadId) ?? null;

  const dropTo = (leadId: string, stage: StageId) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.stage === stage) return;
    if (stage === "won") setDealFor(lead);
    else if (stage === "lost") setLostFor(lead);
    else moveLead(leadId, stage);
  };

  const scrollToStage = (id: StageId) => {
    document.getElementById(`col-${id}`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  return (
    <div className="space-y-4 md:space-y-5">
      {/* سربرگ آمار */}
      <Reveal>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { label: "لید فعال در چرخه", value: faNum(active.length), sub: "نیازمند اقدام امروز", hex: "#0b3d59" },
            { label: "توافق این ماه", value: faNum(wonCount), sub: tomanShort(wonValue), hex: "#008a76" },
            { label: "نرخ موفقیت", value: `٪${faNum(rate)}`, sub: "توافق ÷ خروجی چرخه", hex: "#c8193f" },
            { label: "میانگین چرخه", value: faNum(13), sub: "روز از تماس تا تصمیم", hex: "#d97706" },
          ].map((s) => (
            <div key={s.label} className="glass rounded-2xl p-3.5 transition-transform duration-300 hover:-translate-y-0.5 md:p-4">
              <span className="text-[10.5px] font-extrabold text-mist">{s.label}</span>
              <div className="mt-1 text-[22px] font-extrabold leading-none fa-tnum" style={{ color: s.hex }}>
                {s.value}
              </div>
              <span className="mt-1.5 block truncate text-[9.5px] font-bold text-mist/90">{s.sub}</span>
            </div>
          ))}
        </div>
      </Reveal>

      {/* ناوبری مراحل (موبایل) */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto lg:hidden">
        {STAGES.map((s) => (
          <button
            key={s.id}
            onClick={() => scrollToStage(s.id)}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-navy/10 bg-white px-3.5 py-2 text-[11px] font-extrabold text-navy"
          >
            <span className="size-2 rounded-full" style={{ background: s.hex }} />
            {s.title}
            <span className="rounded-full px-1.5 text-[10px] fa-tnum" style={{ background: s.soft, color: s.hex }}>
              {faNum(byStage[s.id].length)}
            </span>
          </button>
        ))}
      </div>

      {/* برد کانبان */}
      <Reveal delay={0.06}>
        <div className="relative rounded-[24px]">
          {dragLeadId && (
            <div className="pointer-events-none absolute -top-2 right-1 z-10 rounded-full bg-navy-deep px-3.5 py-1.5 text-[10px] font-extrabold text-white shadow-lg">
              رها کنید روی مرحلهٔ مقصد…
            </div>
          )}
          <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 md:snap-none lg:no-scrollbar">
            {STAGES.map((s) => (
              <div key={s.id} id={`col-${s.id}`} className="snap-start">
                <Column stage={s} leads={byStage[s.id]} onOpen={setOpenLeadId} onDropTo={dropTo} />
              </div>
            ))}
          </div>
        </div>
      </Reveal>

      <p className="flex items-center gap-2 text-[10.5px] font-bold text-mist">
        <span className="size-1.5 animate-pulse-dot rounded-full bg-mint" />
        دادهٔ زندهٔ نمایشی — کارت‌ها را بین ستون‌ها بکشید (در دسکتاپ) یا از داخل کارت مرحله را عوض کنید. نتیجه در گزارش ماهانه و کمیسیون اثر می‌گذارد.
      </p>

      {/* دراور و مودال‌ها */}
      <LeadDrawer
        lead={openLead}
        onClose={() => setOpenLeadId(null)}
        onDeal={(l) => {
          setDealFor(l);
          setOpenLeadId(null);
        }}
        onLost={(l) => {
          setLostFor(l);
          setOpenLeadId(null);
        }}
      />
      <DealModal lead={dealFor} onClose={() => setDealFor(null)} />
      <LostModal lead={lostFor} onClose={() => setLostFor(null)} />
    </div>
  );
};
