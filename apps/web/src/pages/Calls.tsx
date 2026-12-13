import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Clock, ExternalLink, Phone, PhoneOutgoing, Timer, Users, type LucideProps } from "lucide-react";
import { Link } from "react-router";
import { OUTCOME_LABELS, addDaysIso, faNum, fmtDate, fmtFollowUp, followUpTone, stageById, tehranIsoDate, type CallOutcome, type CallStatsDto, type QueueDto, type QueueItemDto } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { FollowUpPicker } from "../components/FollowUpPicker";
import { AUTO, atTehran, followBody, type FollowUp } from "../lib/followup";
import { useCan } from "../lib/auth";
import { CLOSING_OUTCOMES, OUTCOME_TONE, QUEUE_OUTCOMES, defaultFollowUp, outcomeLabel } from "../lib/outcomes";
import { useLogCall } from "../components/LogCallModal";
import { Chip, EmptyHint, PhoneActions, ListSkeleton } from "../components/ui";

type Tab = "due" | "later" | "fresh";
const RECENT_BY_OTHER_DAYS = 3;

/** ترتیب = اولویت کار روز: الان تماس بگیر ← اولین بار ← بقیهٔ امروز */
const QUEUE_TABS: { id: Tab; label: string; hint: string; icon: ComponentType<LucideProps> }[] = [
  { id: "due", label: "سررسید", hint: "پیگیری رسیده یا عقب‌افتاده", icon: Clock },
  { id: "fresh", label: "اولین تماس", hint: "در صف تماس، هنوز تماسی نزده‌اید", icon: PhoneOutgoing },
  { id: "later", label: "موعد امروز", hint: "تماس‌های امروز که هنوز نوبتشان نشده", icon: Timer },
];

export default function CallsPage() {
  const can = useCan();
  const isManager = can("settings.view");
  const [pickedTab, setTab] = useState<Tab | null>(null);
  const [team, setTeam] = useState(false);

  const queue = useQuery({
    queryKey: ["calls", "queue", team],
    queryFn: () => api<QueueDto>(`/calls/queue${team ? "?scope=all" : ""}`),
    // پیگیری‌های ساعتی («یک ساعت دیگر») باید سر وقت از «بعداً» به «الان» بیایند
    refetchInterval: 30_000,
  });
  const stats = useQuery({ queryKey: ["calls", "stats"], queryFn: () => api<CallStatsDto>("/calls/stats") });

  // وقتی پیگیری سررسیده‌ای نیست، مستقیم سرنخ‌های تازه را نشان می‌دهیم
  const tab: Tab = pickedTab ?? (queue.data && queue.data.due.length === 0 ? (queue.data.fresh.length > 0 ? "fresh" : queue.data.later.length > 0 ? "later" : "due") : "due");
  // سرنخ‌های بدون شمارهٔ معتبر آخر صف می‌روند تا کارشناس وقتش را صرف آن‌ها نکند
  const items = [...(queue.data?.[tab] ?? [])].sort((a, b) => Number(!a.contact?.phone) - Number(!b.contact?.phone));
  const [active, setActive] = useState(0);
  useEffect(() => setActive((i) => Math.min(i, Math.max(0, items.length - 1))), [items.length]);

  const log = useLogCall();
  const [follow, setFollow] = useState<Record<string, FollowUp>>({});
  const qc = useQueryClient();
  const { toast } = useApp();
  const snooze = useMutation({
    mutationFn: ({ leadId, minutes, at }: { leadId: string; minutes?: number; at?: string }) => api(`/leads/${leadId}/snooze`, { method: "POST", body: { minutes, at } }),
    onSuccess: () => { for (const k of [["calls"], ["leads"], ["dashboard"]]) qc.invalidateQueries({ queryKey: k }); toast("پیگیری به تعویق افتاد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const noteRef = useRef<HTMLTextAreaElement>(null);

  const submit = useCallback((item: QueueItemDto, outcome: CallOutcome) => {
    const closing = CLOSING_OUTCOMES[outcome];
    log.mutate({
      leadId: item.leadId, outcome, note: notes[item.leadId]?.trim() || undefined, contactId: item.contact?.id ?? null,
      ...followBody(follow[item.leadId] ?? AUTO, defaultFollowUp(outcome)),
      ...(closing ? { stage: "lost" as const, loseReason: closing } : {}),
    });
  }, [follow, notes, log]);

  // میان‌بر صفحه‌کلید: j/k یا ↑↓ جابه‌جایی، ۱–۷ نتیجه، n یادداشت
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "j" || e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, items.length - 1)); }
      else if (e.key === "k" || e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
      else if (e.key === "n") { e.preventDefault(); noteRef.current?.focus(); }
      else if (/^[1-7]$/.test(e.key) && items[active] && !log.isPending) submit(items[active], QUEUE_OUTCOMES[Number(e.key) - 1]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, active, submit, log.isPending]);

  const s = stats.data;
  const pct = s && s.target > 0 ? Math.min(100, Math.round((s.callsToday.mine / s.target) * 100)) : 0;
  const tabCounts = useMemo(() => ({
    due: queue.data?.due.length ?? 0,
    fresh: queue.data?.fresh.length ?? 0,
    later: queue.data?.later.length ?? 0,
  }), [queue.data]);
  const dueLate = useMemo(
    () => queue.data?.due.filter((d) => followUpTone(d.nextFollowUpAt ? new Date(d.nextFollowUpAt) : null) === "overdue").length ?? 0,
    [queue.data?.due],
  );

  return (
    <div className="space-y-5">
      <section className="glass flex flex-wrap items-center gap-x-8 gap-y-3 rounded-3xl p-4 sm:p-5">
        <div className="min-w-[200px] flex-1">
          <div className="flex items-baseline justify-between text-[12px] font-extrabold text-navy">
            <span>تماس‌های امروز من</span>
            <span className="tabular-nums text-mint-deep">{faNum(s?.callsToday.mine ?? 0)} از {faNum(s?.target ?? 0)}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface">
            <div className="h-full rounded-full bg-gradient-to-l from-mint to-mint-deep transition-all duration-500" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <Stat label="پیگیری سررسیده" value={faNum(s?.dueCount ?? 0)} />
        {isManager && (
          <>
            <Stat label="کل تیم امروز" value={faNum(s?.callsToday.everyone ?? 0)} />
            <Stat label="نرخ پاسخ تیم (۳۰ روز)" value={s?.answerRate30d == null ? "—" : `${faNum(Math.round(s.answerRate30d * 100))}٪`} />
          </>
        )}
      </section>

      <div className="flex flex-wrap items-end gap-3">
        <QueueTabBar tab={tab} onTab={setTab} counts={tabCounts} dueLate={dueLate} className="min-w-0 flex-1" />
        {isManager && (
          <label className="flex shrink-0 items-center gap-2 rounded-2xl border border-navy/10 bg-surface/50 px-3 py-2 text-[11.5px] font-extrabold text-navy">
            <input type="checkbox" checked={team} onChange={(e) => setTeam(e.target.checked)} className="size-4 accent-[#c8193f]" />
            <Users size={14} className="text-mist" /> صف کل تیم
          </label>
        )}
      </div>

      {queue.isPending && <ListSkeleton rows={4} />}
      {queue.isError && <p className="py-10 text-center text-[12px] font-bold text-rose-soft">{(queue.error as Error).message}</p>}
      {queue.data && items.length === 0 && (
        <div className="space-y-3 text-center">
          <EmptyHint icon={<Phone size={22} />} text={tab === "due" ? "موردی سررسید ندارید؛ از «اولین تماس» شروع کنید." : tab === "later" ? "تماس زمان‌دار دیگری برای امروز ندارید." : "سرنخی برای اولین تماس در صف نیست."} />
          {isManager && !team && (
            <button onClick={() => setTeam(true)} className="btn-ghost px-4 py-2 text-[12px]"><Users size={14} /> صف شخصی شما خالی است؛ صف کل تیم را ببینید</button>
          )}
        </div>
      )}

      <div className="space-y-3">
        {items.map((item, i) => (
          <QueueRow
            key={item.leadId} item={item} active={i === active} onActivate={() => setActive(i)}
            follow={follow[item.leadId] ?? AUTO} onFollow={(v) => setFollow((f) => ({ ...f, [item.leadId]: v }))}
            note={notes[item.leadId] ?? ""} onNote={(v) => setNotes((n) => ({ ...n, [item.leadId]: v }))}
            noteRef={i === active ? noteRef : undefined}
            onOutcome={(o) => submit(item, o)} busy={log.isPending}
            onSnooze={tab === "fresh" ? undefined : (a) => snooze.mutate({ leadId: item.leadId, ...a })} snoozing={snooze.isPending}
          />
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-center leading-tight">
      <div className="text-xl font-black tabular-nums text-navy-deep">{value}</div>
      <div className="mt-0.5 text-[10px] font-bold text-mist">{label}</div>
    </div>
  );
}

function QueueTabBar({ tab, onTab, counts, dueLate, className }: {
  tab: Tab; onTab: (t: Tab) => void; counts: Record<Tab, number>; dueLate: number; className?: string;
}) {
  const idx = QUEUE_TABS.findIndex((t) => t.id === tab);
  const n = QUEUE_TABS.length;
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  const slide = Math.max(idx, 0);
  return (
    <div className={`rounded-2xl border border-navy/10 bg-surface/40 p-1 ${className ?? ""}`} role="tablist" aria-label="بخش‌های صف تماس">
      <div className="relative grid grid-cols-3 gap-0.5">
        <span aria-hidden="true"
          className="pointer-events-none absolute inset-y-0.5 start-0.5 rounded-xl bg-panel shadow-sm ring-1 ring-navy/6 transition-[transform,width] duration-300 ease-(--ease-spring-soft) motion-reduce:transition-none"
          style={{
            width: `calc((100% - 4px - ${(n - 1) * 2}px) / ${n})`,
            transform: `translateX(${(rtl ? -1 : 1) * slide * 100}%) translateX(${(rtl ? -1 : 1) * slide * 2}px)`,
          }} />
        {QUEUE_TABS.map((t) => {
          const on = tab === t.id;
          const count = counts[t.id];
          const Icon = t.icon;
          const badgeTone = t.id === "due" && dueLate > 0 ? "bg-rose-soft text-white" : count > 0 ? "bg-mint/15 text-mint-deep" : "bg-navy/6 text-mist";
          return (
            <button key={t.id} type="button" role="tab" aria-selected={on} id={`call-tab-${t.id}`}
              onClick={() => onTab(t.id)}
              className={`relative z-10 flex flex-col items-center gap-0.5 rounded-xl px-2 py-2.5 text-center transition-colors duration-200 sm:flex-row sm:justify-center sm:gap-2 sm:px-3 ${on ? "text-navy-deep" : "text-navy/70 hover:text-navy"}`}>
              <span className="flex items-center gap-1.5">
                <Icon size={15} className={on ? "text-mint-deep" : "text-mist"} aria-hidden />
                <span className="text-[11.5px] font-extrabold leading-tight sm:text-[12px]">{t.label}</span>
              </span>
              <span className={`min-w-[1.4rem] rounded-full px-1.5 py-0.5 text-[10px] font-black tabular-nums ${badgeTone}`}>{faNum(count)}</span>
              <span className="sr-only"> — {t.hint}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function QueueRow({ item, active, onActivate, follow, onFollow, note, onNote, noteRef, onOutcome, busy, onSnooze, snoozing }: {
  item: QueueItemDto; active: boolean; onActivate: () => void;
  follow: FollowUp; onFollow: (v: FollowUp) => void;
  note: string; onNote: (v: string) => void; noteRef?: React.RefObject<HTMLTextAreaElement | null>;
  onOutcome: (o: CallOutcome) => void; busy: boolean; onSnooze?: (a: { minutes?: number; at?: string }) => void; snoozing?: boolean;
}) {
  const st = stageById(item.stage);
  const last = item.lastCall;
  const lastAt = last?.at ? new Date(last.at) : null;
  const daysSince = lastAt ? Math.floor((Date.now() - lastAt.getTime()) / 86_400_000) : null;
  const warnOther = last?.byOther && daysSince !== null && daysSince <= RECENT_BY_OTHER_DAYS;
  const due = item.nextFollowUpAt ? fmtFollowUp(new Date(item.nextFollowUpAt)) : null;

  return (
    <article onClick={onActivate}
      className={`glass rounded-3xl p-4 transition sm:p-5 ${active ? "ring-2 ring-mint/40" : ""}`}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/suppliers/${item.supplier.id}`} className="truncate text-[14px] font-black text-navy-deep hover:text-mint-deep" dir="auto">
              {item.supplier.name}
            </Link>
            {item.supplier.domain && (
              <a href={`https://${item.supplier.domain}`} target="_blank" rel="noopener noreferrer" aria-label="باز کردن سایت" className="text-mist hover:text-navy">
                <ExternalLink size={13} />
              </a>
            )}
            <span className="rounded-full px-2 py-0.5 text-[10px] font-black" style={{ background: st.soft, color: st.color }}>{st.title}</span>
            {due && <Chip tone="gold">{due}</Chip>}
          </div>
          <p className="mt-1 text-[11px] font-bold text-mist">
            {item.request.title}{item.request.organization ? ` · ${item.request.organization}` : ""} · {faNum(item.calls)} تماس قبلی
          </p>
        </div>

        {item.contact?.phone ? (
          <PhoneActions phone={item.contact.phone} display={item.contact.phoneDisplay} />
        ) : (
          <span className="rounded-full bg-surface px-3 py-2 text-[11px] font-bold text-mist">شمارهٔ معتبر ثبت نشده</span>
        )}
      </div>

      {item.contact?.name && <p className="mt-2 text-[11.5px] font-extrabold text-navy">مخاطب: {item.contact.name}</p>}

      {last && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold text-mist">
          آخرین تماس: {lastAt ? fmtDate(lastAt) : "تاریخ نامشخص"}
          {last.by && <span>· {last.by}</span>}
          <Chip tone={OUTCOME_TONE[last.outcome ?? "unknown"]}>{outcomeLabel(last.outcome)}</Chip>
          {warnOther && (
            <Chip tone="gold"><AlertTriangle size={11} /> {faNum(daysSince!)} روز پیش {last.by} تماس گرفته</Chip>
          )}
          {last.note && <span className="w-full truncate text-mist">«{last.note}»</span>}
        </p>
      )}

      {active && (
        <div className="mt-3 grid gap-3 border-t border-navy/8 pt-3 lg:grid-cols-[1fr_auto]">
          <textarea ref={noteRef} value={note} onChange={(e) => onNote(e.target.value)} rows={2}
            placeholder="یادداشت (اختیاری) — کلید n" className="field resize-none text-[12px]" />
          <div className="min-w-60" onClick={(e) => e.stopPropagation()}><FollowUpPicker value={follow} onChange={onFollow} /></div>
        </div>
      )}

      {onSnooze && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10.5px] font-extrabold text-mist" onClick={(e) => e.stopPropagation()}>
          <Clock size={12} /> فعلاً نمی‌شود؟ به تعویق بیندازید:
          {([[30, "۳۰ دقیقه"], [60, "۱ ساعت"], [180, "۳ ساعت"], [0, "فردا صبح"]] as const).map(([m, l]) => (
            <button key={m} type="button" disabled={snoozing} onClick={() => onSnooze(m ? { minutes: m } : { at: atTehran(addDaysIso(tehranIsoDate(new Date()), 1), "10:00") })} className="rounded-full border border-navy/12 bg-panel px-3 py-1 text-navy/80 transition hover:border-mint/50 hover:text-mint-deep disabled:opacity-50">{l}</button>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUEUE_OUTCOMES.map((o, i) => (
          <button key={o} disabled={busy} onClick={(e) => { e.stopPropagation(); onOutcome(o); }}
            className={`rounded-full border px-3 py-1.5 text-[11px] font-extrabold transition disabled:opacity-50 ${
              o in CLOSING_OUTCOMES ? "border-rose-soft/25 text-rose-soft hover:bg-rose-soft/10" : "border-navy/12 bg-panel text-navy hover:border-vio hover:text-vio"}`}>
            <span className="me-1 text-mist">{faNum(i + 1)}</span>{OUTCOME_LABELS[o]}
          </button>
        ))}
      </div>
    </article>
  );
}
