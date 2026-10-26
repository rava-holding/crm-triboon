import { useMemo, useState, type DragEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  MoreVertical, PhoneCall, StickyNote, Trophy, XCircle, ArrowLeft,
  GripVertical, Check, MapPin, HandCoins,
  CalendarClock, ArrowUpLeft, GitMerge, X,
} from "lucide-react";
import {
  CALL_OUTCOMES, LOST_REASONS, STAGES, companyById, faNum, fmtDate, fmtShort, fmtTime,
  followUpTone, relDay, stageById, toEnDigits,
  type Deal, type StageId,
} from "../lib/data";
import { useApp } from "../lib/store";
import { Avatar, Chip, Drawer, EmptyHint, Modal, ScoreRing } from "./ui";

export default function Pipeline() {
  const { deals, ownerFilter, setOwnerFilter, requestStageChange, setOpenDeal, owners } = useApp();
  const [dragging, setDragging] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<StageId | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const visible = useMemo(
    () => (ownerFilter === "all" ? deals : deals.filter((d) => d.owner === ownerFilter)),
    [deals, ownerFilter]
  );

  const stats = useMemo(() => {
    const active = deals.filter((d) => !["won", "lost"].includes(d.stage));
    const inTalk = deals.filter((d) => ["negotiating", "draft"].includes(d.stage));
    const won = deals.filter((d) => d.stage === "won");
    const today = deals.filter((d) => followUpTone(d.nextFollowUp) === "today" && !["won", "lost"].includes(d.stage));
    return {
      active: active.length,
      talkValue: inTalk.reduce((s, d) => s + d.value, 0),
      won: won.length,
      wonValue: won.reduce((s, d) => s + (d.winInfo?.value ?? d.value), 0),
      today: today.length,
    };
  }, [deals]);

  const onDrop = (e: DragEvent, stage: StageId) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || dragging;
    setOverStage(null);
    setDragging(null);
    if (!id) return;
    const deal = deals.find((d) => d.id === id);
    if (deal && deal.stage !== stage) requestStageChange(id, stage);
  };

  return (
    <div className="space-y-4">
      {/* سربرگ آمار */}
      <section className="glass flex flex-wrap items-center gap-x-6 gap-y-3 rounded-3xl px-5 py-4">
        <Stat label="کارت فعال" value={faNum(stats.active)} color="var(--color-vio)" />
        <Divider />
        <Stat label="ارزش در مذاکره" value={fmtShort(stats.talkValue)} color="#d97706" />
        <Divider />
        <Stat label="تماس امروز" value={faNum(stats.today)} color="#c8193f" />
        <Divider />
        <Stat label="توافق ماه" value={`${faNum(stats.won)} · ${fmtShort(stats.wonValue)}`} color="#008a76" />
        <div className="ms-auto flex items-center gap-2">
          <span className="text-[10px] font-black text-mist">کارشناس:</span>
          <FilterChip on={ownerFilter === "all"} onClick={() => setOwnerFilter("all")}>همه</FilterChip>
          {owners.map((own) => {
            const o = own.id;
            return (
              <button key={o} onClick={() => setOwnerFilter(o)} title={own.name}
                className={`transition ${ownerFilter === o ? "scale-110" : "opacity-70 hover:opacity-100"}`}>
                <Avatar name={own.name} color={own.color} size={26} />
              </button>
            );
          })}
        </div>
      </section>

      {/* تخته */}
      <div className="relative">
        <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-10 bg-gradient-to-r from-ink-2 to-transparent" />
        <div className="scroll-thin -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6">
          {STAGES.map((stage) => {
            const cards = visible
              .filter((d) => d.stage === stage.id)
              .sort((a, b) => (b.nextFollowUp?.getTime() ?? 9e15) - (a.nextFollowUp?.getTime() ?? 9e15));
            const total = cards.reduce((s, d) => s + (stage.id === "won" ? d.winInfo?.value ?? d.value : d.value), 0);
            const isOver = overStage === stage.id;
            return (
              <section
                key={stage.id}
                onDragOver={(e) => { e.preventDefault(); setOverStage(stage.id); }}
                onDragLeave={() => setOverStage((s) => (s === stage.id ? null : s))}
                onDrop={(e) => onDrop(e, stage.id)}
                className={`flex w-[280px] shrink-0 snap-start flex-col rounded-2xl border transition-all duration-200 sm:w-[292px] ${
                  isOver ? "scale-[1.015] border-mint/50 bg-mint/[0.04] shadow-lg" : "border-navy/8 bg-panel/55"
                }`}
                style={{ background: isOver ? undefined : stage.soft }}
              >
                <header className="flex items-center gap-2 px-3.5 pb-2.5 pt-3.5">
                  <span className="size-2.5 rounded-full shadow-sm" style={{ background: stage.color }} />
                  <h3 className="text-[12.5px] font-black text-navy-deep">{stage.title}</h3>
                  <span className="rounded-full bg-panel/90 px-2 py-0.5 text-[10px] font-black tabular-nums" style={{ color: stage.color }}>
                    {faNum(cards.length)}
                  </span>
                  <span className="mr-auto text-[9.5px] font-bold text-mist/80 tabular-nums">{total > 0 ? fmtShort(total) : ""}</span>
                </header>
                <p className="px-3.5 pb-2 text-[9px] font-bold text-mist/70">{stage.hint}</p>

                <div className="scroll-thin flex-1 space-y-2 overflow-y-auto px-2.5 pb-3" style={{ maxHeight: "calc(100dvh - 330px)", minHeight: 120 }}>
                  <AnimatePresence>
                    {cards.map((d) => (
                      <DealCard
                        key={d.id}
                        deal={d}
                        stageColor={stage.color}
                        dragging={dragging === d.id}
                        menuOpen={menuFor === d.id}
                        onMenuToggle={() => setMenuFor((m) => (m === d.id ? null : d.id))}
                        onMenuClose={() => setMenuFor(null)}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", d.id);
                          e.dataTransfer.effectAllowed = "move";
                          setDragging(d.id);
                        }}
                        onDragEnd={() => { setDragging(null); setOverStage(null); }}
                        onMove={(s) => { setMenuFor(null); requestStageChange(d.id, s); }}
                        onOpen={() => setOpenDeal(d.id)}
                      />
                    ))}
                  </AnimatePresence>
                  {cards.length === 0 && (
                    <EmptyHint icon={stage.id === "won" ? <Trophy size={22} /> : stage.id === "lost" ? <XCircle size={22} /> : <GripVertical size={22} />}
                      text={isOver ? "رها کنید" : "کارتی اینجا نیست — بکشید و رها کنید"} />
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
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
function Divider() {
  return <span className="hidden h-8 w-px bg-navy/10 sm:block" />;
}
function FilterChip({ children, on, onClick }: { children: React.ReactNode; on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`rounded-full border px-3 py-1 text-[10.5px] font-extrabold transition ${on ? "border-vio bg-vio text-white" : "border-navy/12 bg-panel text-mist hover:text-navy"}`}>
      {children}
    </button>
  );
}

/* ---------- کارت ---------- */
function DealCard({ deal: d, stageColor, dragging, menuOpen, onMenuToggle, onMenuClose, onDragStart, onDragEnd, onMove, onOpen }: {
  deal: Deal; stageColor: string; dragging: boolean; menuOpen: boolean;
  onMenuToggle: () => void; onMenuClose: () => void;
  onDragStart: (e: DragEvent) => void; onDragEnd: () => void;
  onMove: (s: StageId) => void; onOpen: () => void;
}) {
  const { requests, ownerById } = useApp();
  const c = companyById(d.companyId);
  const reqCode = requests.find((r) => r.id === d.requestId)?.code ?? d.requestId.toUpperCase();
  const tone = followUpTone(d.nextFollowUp);
  const owner = ownerById(d.owner);
  const isWon = d.stage === "won";
  const isLost = d.stage === "lost";

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`drag-card group relative rounded-xl border bg-panel p-3 shadow-sm transition-shadow hover:shadow-md ${dragging ? "drag-ghost" : ""} ${
        isWon ? "border-growth/35" : isLost ? "border-rose-soft/25 opacity-75" : "border-navy/10 hover:border-mint/30"
      }`}
    >
      <motion.div
        layout
        initial={{ opacity: 0, y: 14, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
      {isWon && <span className="absolute inset-x-0 top-0 h-0.5 rounded-t-xl bg-growth" />}
      {isLost && <span className="absolute inset-x-0 top-0 h-0.5 rounded-t-xl bg-rose-soft/70" />}

      <div className="flex items-start gap-2">
        <button onClick={onOpen} className="min-w-0 flex-1 text-start">
          <div className="flex items-center gap-1.5">
            <h4 className="truncate text-[12px] font-black text-navy-deep">{c.name}</h4>
            {tone === "overdue" && !isWon && !isLost && <span className="size-1.5 shrink-0 animate-ping rounded-full bg-rose-soft" />}
          </div>
          <p className="mt-0.5 truncate text-[10px] font-bold text-mist">{c.goods}</p>
        </button>
        <div className="relative shrink-0">
          <button onClick={onMenuToggle} aria-label="انتقال"
            className="grid size-6.5 place-items-center rounded-lg text-mist/50 opacity-100 transition hover:bg-surface hover:text-navy sm:opacity-0 sm:group-hover:opacity-100">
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
                      <span className="size-2 rounded-full" style={{ background: s.color }} />
                      {s.title}
                    </button>
                  ))}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="ltr rounded-md bg-vio/8 px-1.5 py-0.5 text-[8.5px] font-black text-vio">{reqCode}</span>
        <span className="rounded-md px-1.5 py-0.5 text-[9px] font-black tabular-nums" style={{ background: stageColor + "1a", color: stageColor }}>
          امتیاز {faNum(d.score)}
        </span>
        {isWon && d.winInfo && <Chip tone="growth">کمیسیون {faNum(d.winInfo.commissionPct)}٪</Chip>}
        {isLost && d.loseInfo && <Chip tone="rose">{d.loseInfo.reason}</Chip>}
      </div>

      <div className="mt-2.5 flex items-center justify-between border-t border-navy/6 pt-2">
        <div className="flex items-center gap-2">
          <Avatar name={owner.name} color={owner.color} size={20} />
          <span className="flex items-center gap-1 text-[9.5px] font-bold text-mist"><PhoneCall size={10} /> {faNum(d.callCount)}</span>
          <span className="text-[10px] font-black tabular-nums text-navy">{fmtShort(d.value)}</span>
        </div>
        {!isWon && !isLost && d.nextFollowUp && (
          <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-black ${
            tone === "overdue" ? "bg-rose-soft/10 text-rose-deep" : tone === "today" ? "bg-gold/15 text-gold-deep" : "bg-surface text-mist"
          }`}>
            <CalendarClock size={9.5} /> {relDay(d.nextFollowUp)}
          </span>
        )}
      </div>
      </motion.div>
    </div>
  );
}

/* ---------- لایه سراسری: کشو و مودال‌ها ---------- */
export function DealLayer() {
  const { openDealId, setOpenDeal, modal, closeModal } = useApp();
  return (
    <>
      <Drawer open={!!openDealId} onClose={() => setOpenDeal(null)}>
        {openDealId && <DealDrawer dealId={openDealId} />}
      </Drawer>
      <Modal open={modal?.type === "win"} onClose={closeModal} wide>
        {modal?.type === "win" && <WinModal dealId={modal.dealId} />}
      </Modal>
      <Modal open={modal?.type === "lose"} onClose={closeModal}>
        {modal?.type === "lose" && <LoseModal dealId={modal.dealId} />}
      </Modal>
    </>
  );
}

/* ---------- کشوی جزئیات کارت ---------- */
function DealDrawer({ dealId }: { dealId: string }) {
  const { deals, requests, setOpenDeal, requestStageChange, ownerById } = useApp();
  const d = deals.find((x) => x.id === dealId);
  if (!d) return null;
  const c = companyById(d.companyId);
  const req = requests.find((r) => r.id === d.requestId);
  const st = stageById(d.stage);
  const owner = ownerById(d.owner);
  const nextIdx = STAGES.findIndex((s) => s.id === d.stage);
  const nextStage = nextIdx >= 0 && nextIdx < 4 ? STAGES[nextIdx + 1] : null;

  return (
    <>
      <header className="flex items-start justify-between gap-3 border-b border-navy/8 p-5 pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ background: st.color }} />
            <span className="text-[10px] font-black" style={{ color: st.color }}>{st.title}</span>
          </div>
          <h3 className="mt-1.5 truncate text-[16px] font-black text-navy-deep">{c.name}</h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-bold text-mist">
            <MapPin size={11} /> {c.city} · {c.goods}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ScoreRing score={d.score} size={48} stroke={4} />
          <button onClick={() => setOpenDeal(null)} className="grid size-8 place-items-center rounded-full bg-surface text-mist hover:text-navy" aria-label="بستن">
            <X size={15} />
          </button>
        </div>
      </header>

      <div className="scroll-thin flex-1 space-y-4 overflow-y-auto p-5">
        {/* اطلاعات کلیدی */}
        <div className="grid grid-cols-2 gap-2">
          <InfoBox label="ارزش برآوردی" value={fmtShort(d.value)} />
          <InfoBox label="تماس‌های ثبت‌شده" value={faNum(d.callCount)} />
          <InfoBox label="کارشناس" value={owner.name} />
          <InfoBox label="پیگیری بعدی" value={relDay(d.nextFollowUp) ?? "تعیین نشده"} warn={followUpTone(d.nextFollowUp) === "overdue"} />
        </div>

        {req && (
          <div className="light-inset-muted rounded-2xl p-3.5">
            <p className="text-[9.5px] font-black text-mist">نیاز متصل</p>
            <p className="mt-1 text-[11.5px] font-extrabold text-navy">
              <span className="ltr mr-1 rounded bg-vio/8 px-1.5 py-0.5 text-[8.5px] font-black text-vio">{req.code}</span>
              {req.title}
            </p>
            <p className="mt-1 text-[10px] font-bold text-mist">
              پیشنهاد تریبون: {fmtShort(req.offeredValue)} اعتبار تبلیغاتی · ددلاین {faNum(req.deadlineDays)} روزه
            </p>
          </div>
        )}

        {d.winInfo && (
          <div className="rounded-2xl border border-growth/30 bg-growth/6 p-4">
            <p className="flex items-center gap-1.5 text-[11.5px] font-black text-growth-deep"><Trophy size={14} /> توافق نهایی</p>
            <p className="mt-1.5 text-[11px] font-bold leading-6 text-navy">
              ارزش {fmtShort(d.winInfo.value)} · کمیسیون {faNum(d.winInfo.commissionPct)}٪ ({fmtShort((d.winInfo.value * d.winInfo.commissionPct) / 100)})
              {d.winInfo.note && <> — {d.winInfo.note}</>}
            </p>
          </div>
        )}
        {d.loseInfo && (
          <div className="rounded-2xl border border-rose-soft/25 bg-rose-soft/5 p-4">
            <p className="flex items-center gap-1.5 text-[11.5px] font-black text-rose-deep"><XCircle size={14} /> شکست — {d.loseInfo.reason}</p>
            {d.loseInfo.note && <p className="mt-1.5 text-[11px] font-bold leading-6 text-navy">{d.loseInfo.note}</p>}
          </div>
        )}

        {/* ثبت تماس/یادداشت */}
        {!["won", "lost"].includes(d.stage) && <CallForm dealId={d.id} />}

        {/* تایم‌لاین */}
        <div>
          <h4 className="mb-3 flex items-center gap-1.5 text-[11px] font-black text-navy"><GitMerge size={13} className="text-mint" /> تاریخچه تماس و پیگیری</h4>
          <ol className="relative space-y-3 before:absolute before:inset-y-1 before:right-[9px] before:w-px before:bg-navy/10">
            {d.activities.map((a) => (
              <li key={a.id} className="relative pr-7">
                <span className={`absolute right-0 top-0.5 grid size-[19px] place-items-center rounded-full border bg-panel ${
                  a.type === "win" ? "border-growth/40" : a.type === "lose" ? "border-rose-soft/40" : a.type === "call" ? "border-vio/25" : "border-navy/12"
                }`}>
                  {a.type === "win" ? <Trophy size={10} className="text-growth" />
                    : a.type === "lose" ? <XCircle size={10} className="text-rose-soft" />
                    : a.type === "call" ? <PhoneCall size={10} className="text-vio" />
                    : a.type === "note" ? <StickyNote size={10} className="text-gold-deep" />
                    : <ArrowUpLeft size={10} className="text-mist" />}
                </span>
                <p className="text-[11px] font-bold leading-5 text-navy">{a.text}</p>
                <p className="mt-0.5 text-[9px] font-bold text-mist/70">{fmtDate(a.date)} · {fmtTime(a.date)} · {ownerById(a.by).name}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* اقدام‌های سریع */}
      {!["won", "lost"].includes(d.stage) && (
        <footer className="space-y-2 border-t border-navy/8 p-4">
          <div className="flex gap-2">
            {nextStage && (
              <button onClick={() => requestStageChange(d.id, nextStage.id)} className="btn-triboon flex-1 py-2.5 text-[11.5px]">
                مرحله بعد: {nextStage.title} <ArrowLeft size={13} />
              </button>
            )}
            <button onClick={() => requestStageChange(d.id, "won")} className="btn-ghost flex-1 border-growth/40 py-2.5 text-[11.5px] text-growth-deep! hover:border-growth!">
              <Trophy size={14} /> ثبت توافق
            </button>
          </div>
          <button onClick={() => requestStageChange(d.id, "lost")} className="w-full rounded-full border border-rose-soft/30 bg-rose-soft/5 py-2 text-[11px] font-extrabold text-rose-deep transition hover:bg-rose-soft/12">
            <XCircle size={13} className="ml-1 inline" /> ثبت شکست با دلیل
          </button>
        </footer>
      )}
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

/* ---------- فرم ثبت تماس ---------- */
function CallForm({ dealId }: { dealId: string }) {
  const { addActivity } = useApp();
  const [tab, setTab] = useState<"call" | "note">("call");
  const [outcome, setOutcome] = useState(CALL_OUTCOMES[1].label);
  const [text, setText] = useState("");
  const [follow, setFollow] = useState<number | null>(1);

  const submit = () => {
    if (!text.trim() && tab === "call") return;
    const followUp = follow === null ? null : new Date(Date.now() + follow * 86400000);
    addActivity(dealId, {
      type: tab,
      text: text.trim() || (tab === "call" ? "مکالمه انجام شد." : "یادداشت ثبت شد."),
      outcome: tab === "call" ? outcome : undefined,
      followUp,
    });
    setText("");
  };

  return (
    <div className="rounded-2xl border border-mint/20 bg-mint/[0.03] p-4">
      <div className="mb-3 flex items-center gap-1 rounded-full bg-panel p-1">
        {(["call", "note"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-[10.5px] font-extrabold transition ${tab === t ? "bg-mint text-white shadow" : "text-mist hover:text-navy"}`}>
            {t === "call" ? <PhoneCall size={12} /> : <StickyNote size={12} />}
            {t === "call" ? "ثبت تماس" : "یادداشت"}
          </button>
        ))}
      </div>
      {tab === "call" && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {CALL_OUTCOMES.map((o) => (
            <button key={o.id} onClick={() => setOutcome(o.label)}
              className={`rounded-full border px-3 py-1.5 text-[10px] font-extrabold transition ${outcome === o.label ? "border-vio bg-vio text-white" : "border-navy/12 bg-panel text-mist hover:text-navy"}`}>
              {o.label}
            </button>
          ))}
        </div>
      )}
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2}
        placeholder={tab === "call" ? "خلاصه مکالمه: چه گذشت، چه قولی داده شد…" : "یادداشت داخلی برای پیگیری…"}
        className="field resize-none text-[11.5px]" />
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="text-[9.5px] font-black text-mist">پیگیری بعدی:</span>
        {[[0, "امروز"], [1, "فردا"], [3, "۳ روز دیگر"], [7, "هفته بعد"]].map(([n, l]) => (
          <button key={n as number} onClick={() => setFollow(n as number)}
            className={`rounded-full px-2.5 py-1 text-[9.5px] font-extrabold transition ${follow === n ? "bg-gold/20 text-gold-deep" : "bg-surface text-mist hover:text-navy"}`}>
            {l}
          </button>
        ))}
        <button onClick={() => setFollow(null)}
          className={`rounded-full px-2.5 py-1 text-[9.5px] font-extrabold transition ${follow === null ? "bg-navy/15 text-navy" : "bg-surface text-mist hover:text-navy"}`}>
          بدون پیگیری
        </button>
      </div>
      <button onClick={submit} className="btn-triboon mt-3 w-full py-2.5 text-[11.5px]">
        <Check size={14} /> ثبت در تاریخچه
      </button>
    </div>
  );
}

/* ---------- مودال توافق ---------- */
function WinModal({ dealId }: { dealId: string }) {
  const { deals, confirmWin, closeModal } = useApp();
  const d = deals.find((x) => x.id === dealId);
  const [value, setValue] = useState(String(d?.value ?? 0));
  const [pct, setPct] = useState(4);
  const [note, setNote] = useState("");
  if (!d) return null;
  const c = companyById(d.companyId);
  const num = Number(toEnDigits(value).replace(/[^0-9]/g, "")) || 0;
  const commission = (num * pct) / 100;
  const shown = num > 0 ? faNum(num.toLocaleString("en-US")).replace(/,/g, "٬") : "";

  return (
    <div>
      <span className="grid size-12 place-items-center rounded-2xl bg-growth/12 text-growth"><Trophy size={22} /></span>
      <h3 className="mt-3 text-lg font-black text-navy-deep">ثبت توافق نهایی</h3>
      <p className="mt-1 text-[11.5px] font-bold text-mist">{c.name} — {c.goods}</p>

      <div className="mt-5 space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-extrabold text-navy">ارزش نهایی توافق (تومان)</span>
          <input inputMode="numeric" value={shown}
            onChange={(e) => setValue(toEnDigits(e.target.value).replace(/[^0-9]/g, ""))}
            placeholder="۴۵۰٬۰۰۰٬۰۰۰"
            className="field ltr text-right text-[14px] font-black tabular-nums" />
        </label>
        <div>
          <div className="flex items-center justify-between text-[11.5px] font-extrabold text-navy">
            <span>کمیسیون تریبون</span>
            <span className="rounded-full bg-growth/10 px-2.5 py-0.5 text-[11px] font-black text-growth-deep tabular-nums">{faNum(pct)}٪ · {fmtShort(commission)}</span>
          </div>
          <input type="range" min={0} max={6} step={0.5} value={pct} onChange={(e) => setPct(+e.target.value)} dir="ltr"
            className="mt-2 w-full accent-[#008a76]" />
          <div className="flex justify-between text-[9px] font-bold text-mist"><span>۰٪</span><span>سناریوهای رایج: ۰ تا ۶٪</span><span>۶٪</span></div>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-extrabold text-navy">شرح توافق <span className="font-bold text-mist">(اختیاری)</span></span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="مثلاً: ۱۲ ست میکروفون در ازای بسته رپورتاژ سه‌ماهه…" className="field resize-none text-[11.5px]" />
        </label>
      </div>

      <div className="mt-5 flex gap-2.5">
        <button onClick={() => confirmWin(dealId, { value: num, commissionPct: pct, note: note.trim() || undefined })}
          disabled={num <= 0} className="flex-1 rounded-full bg-growth py-3 text-[12.5px] font-extrabold text-white shadow-[0_8px_20px_-8px_rgba(0,138,118,0.7)] transition hover:bg-growth-deep disabled:opacity-40">
          <HandCoins size={15} className="ml-1.5 inline" /> تأیید توافق
        </button>
        <button onClick={closeModal} className="btn-ghost px-5 py-3 text-[12px]">انصراف</button>
      </div>
    </div>
  );
}

/* ---------- مودال شکست ---------- */
function LoseModal({ dealId }: { dealId: string }) {
  const { deals, confirmLose, closeModal } = useApp();
  const d = deals.find((x) => x.id === dealId);
  const [reason, setReason] = useState(LOST_REASONS[0]);
  const [note, setNote] = useState("");
  if (!d) return null;
  const c = companyById(d.companyId);

  return (
    <div>
      <span className="grid size-12 place-items-center rounded-2xl bg-rose-soft/10 text-rose-soft"><XCircle size={22} /></span>
      <h3 className="mt-3 text-lg font-black text-navy-deep">بستن به‌عنوان شکست</h3>
      <p className="mt-1 text-[11.5px] font-bold text-mist">{c.name} — دلیل را ثبت کنید تا حافظه سازمانی تهاتر کامل بماند.</p>

      <div className="mt-5 space-y-1.5">
        {LOST_REASONS.map((r) => (
          <button key={r} onClick={() => setReason(r)}
            className={`flex w-full items-center gap-3 rounded-xl border-2 px-3.5 py-2.5 text-start text-[11.5px] font-extrabold transition ${
              reason === r ? "border-rose-soft bg-rose-soft/6 text-rose-deep" : "border-navy/10 bg-panel text-navy hover:border-navy/25"
            }`}>
            <span className={`grid size-4 shrink-0 place-items-center rounded-full border-2 ${reason === r ? "border-rose-soft" : "border-navy/25"}`}>
              {reason === r && <span className="size-1.5 rounded-full bg-rose-soft" />}
            </span>
            {r}
          </button>
        ))}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="توضیح تکمیلی (اختیاری)…" className="field mt-2 resize-none text-[11.5px]" />
      </div>

      <div className="mt-5 flex gap-2.5">
        <button onClick={() => confirmLose(dealId, { reason, note: note.trim() || undefined })}
          className="flex-1 rounded-full bg-rose-soft py-3 text-[12.5px] font-extrabold text-white shadow-[0_8px_20px_-8px_rgba(225,29,72,0.6)] transition hover:bg-rose-deep">
          ثبت شکست
        </button>
        <button onClick={closeModal} className="btn-ghost px-5 py-3 text-[12px]">انصراف</button>
      </div>
    </div>
  );
}
