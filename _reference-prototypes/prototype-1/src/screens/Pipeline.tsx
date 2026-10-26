import { AnimatePresence, motion } from "framer-motion";
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Flag,
  GripVertical,
  KanbanSquare,
  List,
  Phone,
  Sparkles,
  Timer,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/utils/cn";
import { compact, daysBetween, fa, toman } from "@/lib/format";
import { OWNERS, STAGES, type Lead, type Stage } from "@/lib/data";
import { useApp } from "@/store";
import { Avatar, Btn, Card, Pill, Reveal, SectionHeader } from "@/components/ui";
import { LeadDrawer } from "@/screens/LeadDrawer";
import { OutcomeDialog, type ClosingState } from "@/screens/OutcomeDialog";

export function PipelineScreen() {
  const {
    leads,
    requests,
    activeRequestId,
    setActiveRequest,
    supplier,
    moveLead,
    toast,
    openLeadId: openLead,
    setOpenLeadId: setOpenLead,
  } = useApp();

  const [scope, setScope] = useState<string>(activeRequestId || "all");
  const [view, setView] = useState<"kanban" | "list">("kanban");
  const [owner, setOwner] = useState("همه");
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<Stage | null>(null);
  const [closing, setClosing] = useState<ClosingState | null>(null);

  const scoped = scope === "all";
  const req = requests.find((r) => r.id === scope);

  const pool = useMemo(
    () =>
      leads.filter(
        (l) =>
          (scoped || l.requestId === scope) && (owner === "همه" || l.owner === owner)
      ),
    [leads, scope, scoped, owner]
  );

  const open = pool.filter((l) => l.stage !== "won" && l.stage !== "lost");
  const won = pool.filter((l) => l.stage === "won");
  const lost = pool.filter((l) => l.stage === "lost");
  const conversion = won.length + lost.length > 0 ? (won.length / (won.length + lost.length)) * 100 : 0;

  const requestMove = (lead: Lead, stage: Stage) => {
    if (lead.stage === stage) return;
    if (stage === "won" || stage === "lost") {
      setClosing({ leadId: lead.id, kind: stage });
      return;
    }
    moveLead(lead.id, stage);
    toast({
      tone: "sky",
      title: `منتقل به «${STAGES.find((s) => s.key === stage)?.label}»`,
      detail: supplier(lead.supplierId)?.name,
    });
  };

  const lead = leads.find((l) => l.id === openLead) ?? null;

  return (
    <div className="space-y-5">
      <Reveal>
        <SectionHeader
          kicker="Call Pipeline"
          title="پایپ‌لاین تماس و پیگیری"
          desc="از کشف تا توافق. هر تماس، پیگیری و نتیجه ثبت می‌شود تا تصمیم روی داده باشد نه حافظهٔ کارشناس."
          tone="vio"
          icon={<KanbanSquare size={18} />}
        />
      </Reveal>

      {/* ---------- فیلترها ---------- */}
      <Reveal delay={0.05}>
        <Card className="p-3 md:p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
              <FilterChip on={scoped} onClick={() => setScope("all")} label="همهٔ نیازها" />
              {requests.map((r) => (
                <FilterChip
                  key={r.id}
                  on={scope === r.id}
                  onClick={() => {
                    setScope(r.id);
                    setActiveRequest(r.id);
                  }}
                  label={r.title}
                  count={leads.filter((l) => l.requestId === r.id).length}
                />
              ))}
            </div>

            <div className="flex items-center gap-2 lg:ms-auto">
              <select
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="field !h-9 !w-auto cursor-pointer !rounded-full !py-0 text-[11px]"
              >
                <option>همه</option>
                {OWNERS.map((o) => (
                  <option key={o.name}>{o.name}</option>
                ))}
              </select>

              <div className="flex items-center gap-1 rounded-full bg-surface/70 p-1">
                {(
                  [
                    ["kanban", <KanbanSquare size={13} key="k" />],
                    ["list", <List size={13} key="l" />],
                  ] as const
                ).map(([k, icon]) => (
                  <button
                    key={k}
                    onClick={() => setView(k)}
                    className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10.5px] font-extrabold transition"
                    style={{
                      background: view === k ? "#fff" : "transparent",
                      color: view === k ? "#004557" : "#5b6472",
                      boxShadow: view === k ? "0 1px 4px rgba(0,45,74,0.14)" : undefined,
                    }}
                  >
                    {icon}
                    <span className="hidden sm:inline">{k === "kanban" ? "کانبان" : "لیست"}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[rgba(0,45,74,0.06)] pt-3 sm:grid-cols-4">
            <Metric icon={<Timer size={13} />} label="در جریان" value={fa(open.length)} tone="vio" />
            <Metric
              icon={<TrendingUp size={13} />}
              label="ارزش در جریان"
              value={compact(open.reduce((s, l) => s + l.value, 0))}
              tone="gold"
            />
            <Metric
              icon={<Trophy size={13} />}
              label="توافق موفق"
              value={`${fa(won.length)} · ${compact(won.reduce((s, l) => s + (l.outcome?.value ?? l.value), 0))}`}
              tone="growth"
            />
            <Metric
              icon={<Phone size={13} />}
              label="نرخ تبدیل"
              value={`${fa(Math.round(conversion))}٪`}
              tone="mint"
              hint={`از ${fa(won.length + lost.length)} پروندهٔ بسته‌شده`}
            />
          </div>
        </Card>
      </Reveal>

      {req && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[rgba(200,25,63,0.16)] bg-[rgba(200,25,63,0.04)] px-3.5 py-2.5">
          <Sparkles size={14} className="text-mint" />
          <p className="text-[11px] text-navy">
            نیاز فعال: <b>{req.title}</b> — مهلت {req.neededBy} · ارزش {toman(req.valueEstimate)}
          </p>
          <Pill className="ms-auto">{fa(req.matched)} تأمین‌کننده کشف‌شده</Pill>
        </div>
      )}

      {/* ---------- کانبان ---------- */}
      {view === "kanban" ? (
        <div className="no-scrollbar snap-x snap-mandatory -mx-4 overflow-x-auto px-4 pb-3 md:mx-0 md:px-0">
          <div className="flex min-w-max gap-3 md:min-w-0">
            {STAGES.map((s) => {
              const items = pool.filter((l) => l.stage === s.key);
              const isOver = overStage === s.key;
              return (
                <div
                  key={s.key}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOverStage(s.key);
                  }}
                  onDragLeave={() => setOverStage((p) => (p === s.key ? null : p))}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = dragId ?? e.dataTransfer.getData("text/plain");
                    const l = leads.find((x) => x.id === id);
                    setOverStage(null);
                    setDragId(null);
                    if (l) requestMove(l, s.key);
                  }}
                  className={cn(
                    "flex w-[82vw] shrink-0 snap-start flex-col rounded-3xl border transition sm:w-[320px] md:w-auto md:min-w-[226px] md:flex-1"
                  )}
                  style={{
                    background: isOver ? "rgba(200,25,63,0.05)" : "rgba(255,255,255,0.62)",
                    borderColor: isOver ? "rgba(200,25,63,0.45)" : "rgba(0,45,74,0.08)",
                    boxShadow: isOver ? "inset 0 0 0 1px rgba(200,25,63,0.2)" : undefined,
                  }}
                >
                  <div
                    className="flex items-center gap-2 rounded-t-3xl border-b px-3 py-2.5"
                    style={{ background: s.bg, borderColor: s.border }}
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                    <p className="min-w-0 flex-1 truncate text-[11.5px] font-extrabold" style={{ color: s.color }}>
                      {s.label}
                    </p>
                    <span
                      className="grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-extrabold text-white"
                      style={{ background: s.color }}
                    >
                      {fa(items.length)}
                    </span>
                  </div>

                  <div className="flex max-h-[62vh] flex-1 flex-col gap-2 overflow-y-auto p-2.5">
                    <AnimatePresence mode="popLayout">
                      {items.map((l) => (
                        <LeadCard
                          key={l.id}
                          lead={l}
                          onOpen={() => setOpenLead(l.id)}
                          onDragStart={(id) => setDragId(id)}
                          dragging={dragId === l.id}
                          onQuickMove={(dir) => {
                            const i = STAGES.findIndex((s2) => s2.key === l.stage);
                            const next = STAGES[Math.min(STAGES.length - 1, Math.max(0, i + dir))];
                            if (next.key !== l.stage) requestMove(l, next.key);
                          }}
                        />
                      ))}
                    </AnimatePresence>
                    {items.length === 0 && (
                      <div className="grid place-items-center gap-1.5 rounded-2xl border border-dashed border-[rgba(0,45,74,0.12)] p-5 text-center">
                        <p className="text-[10px] text-mist">خالی</p>
                        <p className="text-[9px] leading-4 text-mist/70">کارت را اینجا رها کنید</p>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-[rgba(0,45,74,0.06)] px-3 py-2">
                    <p className="text-[9.5px] font-bold text-mist">
                      {compact(items.reduce((s2, l) => s2 + l.value, 0))} تومان
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* ---------- لیست ---------- */
        <div className="space-y-6">
          {STAGES.map((s) => {
            const items = pool.filter((l) => l.stage === s.key);
            if (!items.length) return null;
            return (
              <div key={s.key}>
                <div className="mb-2.5 flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                  <h3 className="text-[12px] font-extrabold" style={{ color: s.color }}>
                    {s.label}
                  </h3>
                  <span className="text-[10px] text-mist">{fa(items.length)} پرونده</span>
                  <span className="h-px flex-1 bg-[rgba(0,45,74,0.08)]" />
                  <span className="text-[10px] font-bold text-mist">
                    {compact(items.reduce((s2, l) => s2 + l.value, 0))} تومان
                  </span>
                </div>
                <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                  {items.map((l) => (
                    <LeadCard key={l.id} lead={l} onOpen={() => setOpenLead(l.id)} list />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ---------- راهنمای تعامل ---------- */}
      <div className="hidden items-center justify-center gap-2 text-[10px] text-mist lg:flex">
        <GripVertical size={13} />
        کارت‌ها را با کشیدن و رها کردن بین مراحل جابه‌جا کنید — روی موبایل از دکمه‌های داخل کارت
        استفاده کنید.
      </div>

      <LeadDrawer
        lead={lead}
        onClose={() => setOpenLead(null)}
        onMove={(st) => {
          if (lead) requestMove(lead, st);
        }}
        onRequestClose={(kind) => lead && setClosing({ leadId: lead.id, kind })}
      />

      <OutcomeDialog
        state={closing}
        onClose={() => setClosing(null)}
        onDone={() => {
          const won = closing?.kind === "won";
          setClosing(null);
          setOpenLead(null);
          toast(
            won
              ? { tone: "growth", title: "توافق ثبت شد 🎉", detail: "در لیست تهاتر و گزارش ماهانه ثبت شد", celebrate: true }
              : { tone: "gold", title: "پرونده بسته شد", detail: "دلیل شکست در حافظهٔ سازمانی ثبت شد" }
          );
        }}
      />

      {/* دکمه ثبت تماس سریع روی موبایل */}
      <div className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-4 z-40 md:hidden">
        <Btn
          className="shadow-[0_12px_28px_-12px_rgba(0,69,87,0.6)]"
          onClick={() => {
            const target = open.find((l) => l.nextAction) ?? open[0];
            if (target) setOpenLead(target.id);
          }}
        >
          <Phone size={15} /> ثبت تماس
        </Btn>
      </div>
    </div>
  );
}

/* ------------------------------ Metric ------------------------------ */

function Metric({
  icon,
  label,
  value,
  tone,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone: "mint" | "growth" | "gold" | "vio";
  hint?: string;
}) {
  const colors = { mint: "#c8193f", growth: "#008a76", gold: "#d97706", vio: "#0b3d59" };
  return (
    <div className="light-inset flex items-center gap-2.5 rounded-2xl p-2.5">
      <span
        className="grid h-8 w-8 shrink-0 place-items-center rounded-xl"
        style={{ background: `${colors[tone]}14`, color: colors[tone] }}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="truncate text-[9.5px] text-mist">{label}</p>
        <p className="truncate text-[13px] font-extrabold tabular-nums text-navy-deep">{value}</p>
        {hint && <p className="truncate text-[9px] text-mist/80">{hint}</p>}
      </div>
    </div>
  );
}

function FilterChip({
  on,
  onClick,
  label,
  count,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  count?: number;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold transition",
        on ? "shadow-[0_6px_18px_-14px_rgba(200,25,63,0.8)]" : "hover:border-[rgba(0,45,74,0.22)]"
      )}
      style={{
        background: on ? "#c8193f" : "#fff",
        borderColor: on ? "#c8193f" : "rgba(0,45,74,0.12)",
        color: on ? "#fff" : "#004557",
      }}
    >
      <span className="max-w-[170px] truncate">{label}</span>
      {count !== undefined && (
        <span
          className="rounded-full px-1.5 text-[9.5px] font-extrabold"
          style={{ background: on ? "rgba(255,255,255,0.24)" : "#e6eef3" }}
        >
          {fa(count)}
        </span>
      )}
    </button>
  );
}

/* ----------------------------- LeadCard ----------------------------- */

function LeadCard({
  lead,
  onOpen,
  onDragStart,
  dragging,
  onQuickMove,
  list,
}: {
  lead: Lead;
  onOpen: () => void;
  onDragStart?: (id: string) => void;
  dragging?: boolean;
  onQuickMove?: (dir: number) => void;
  list?: boolean;
}) {
  const { supplier, requests } = useApp();
  const sup = supplier(lead.supplierId);
  const req = requests.find((r) => r.id === lead.requestId);
  const owner = OWNERS.find((o) => o.name === lead.owner);
  const days = daysBetween(lead.stageSince);
  const stale = days >= 4 && lead.stage !== "won" && lead.stage !== "lost";

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: dragging ? 0.5 : 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      draggable
      onDragStart={(e) => {
        (e as unknown as React.DragEvent).dataTransfer?.setData("text/plain", lead.id);
        onDragStart?.(lead.id);
      }}
      onClick={onOpen}
      className={cn(
        "group relative cursor-pointer rounded-2xl border bg-white p-3 text-right shadow-[0_1px_2px_rgba(0,45,74,0.05)] transition hover:border-[rgba(200,25,63,0.3)] hover:shadow-[0_14px_30px_-20px_rgba(0,45,74,0.45)]",
        dragging && "opacity-50",
        list && "w-full"
      )}
      style={{ borderColor: "rgba(0,45,74,0.09)" }}
    >
      {lead.priority === "high" && (
        <span className="absolute inset-y-3 right-0 w-[3px] rounded-full bg-[#e11d48]" />
      )}

      <div className="flex items-start gap-2.5">
        <Avatar name={sup?.name ?? "?"} color={owner?.color ?? "#004557"} size={30} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-[12.5px] font-extrabold text-slate-900">{sup?.name}</p>
            {sup && sup.score >= 88 && (
              <span className="shrink-0 rounded-md bg-[rgba(245,158,11,0.16)] px-1 text-[8.5px] font-extrabold text-[#d97706]">
                {fa(sup.score)}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[9.5px] text-mist">
            {req?.title ?? ""} · {sup?.city.split(" ")[0]}
          </p>
        </div>
        <GripVertical
          size={13}
          className="mt-1 shrink-0 text-mist/40 opacity-0 transition group-hover:opacity-100"
        />
      </div>

      <div className="mt-2.5 flex items-center gap-1.5 text-[10px]">
        <span className="font-extrabold text-navy-deep">{compact(lead.value)}</span>
        <span className="text-mist/70">تومان</span>
        {lead.attempts > 0 && (
          <span className="ms-auto flex items-center gap-1 rounded-md bg-surface/80 px-1.5 py-0.5 text-[9px] font-bold text-mist">
            <Phone size={9} /> {fa(lead.attempts)}
          </span>
        )}
        <span
          className={cn(
            "flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-bold",
            stale ? "bg-[rgba(225,29,72,0.09)] text-[#e11d48]" : "bg-surface/80 text-mist"
          )}
        >
          <Timer size={9} /> {fa(days)} روز
        </span>
      </div>

      {lead.nextAction && lead.stage !== "won" && lead.stage !== "lost" && (
        <div className="mt-2 flex items-start gap-1.5 rounded-xl bg-[rgba(217,119,6,0.08)] px-2 py-1.5">
          <CalendarClock size={11} className="mt-[3px] shrink-0 text-[#d97706]" />
          <p className="line-clamp-2 text-[9.5px] leading-4 text-navy">{lead.nextAction}</p>
        </div>
      )}

      {lead.outcome && (
        <div
          className={cn(
            "mt-2 rounded-xl px-2 py-1.5 text-[9.5px] leading-4",
            lead.outcome.kind === "won"
              ? "bg-[rgba(0,138,118,0.08)] text-[#006b5c]"
              : "bg-[rgba(225,29,72,0.07)] text-[#be123c]"
          )}
        >
          {lead.outcome.kind === "won"
            ? `توافق ${compact(lead.outcome.value ?? lead.value)} · کمیسیون ${compact((lead.outcome.value ?? lead.value) * 0.03)}`
            : lead.outcome.reasons?.slice(0, 2).join(" · ")}
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-1.5 border-t border-[rgba(0,45,74,0.06)] pt-2.5">
        {lead.stage === "won" || lead.stage === "lost" ? (
          <span className="text-[9px] font-bold text-mist">
            {req?.code} · بسته‌شده
          </span>
        ) : (
          <>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onQuickMove?.(-1);
              }}
              className="grid h-6 w-6 place-items-center rounded-lg bg-surface/70 text-mist transition hover:bg-surface hover:text-navy"
              title="مرحلهٔ قبل"
            >
              <ChevronRight size={12} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onQuickMove?.(1);
              }}
              className="grid h-6 w-6 place-items-center rounded-lg bg-surface/70 text-mist transition hover:bg-surface hover:text-navy"
              title="مرحلهٔ بعد"
            >
              <ChevronLeft size={12} />
            </button>
          </>
        )}
        <span className="ms-auto flex items-center gap-1.5">
          {lead.priority === "high" && <Flag size={10} className="text-[#e11d48]" />}
          <Avatar name={lead.owner} color={owner?.color ?? "#5b6472"} size={20} />
        </span>
      </div>
    </motion.div>
  );
}
