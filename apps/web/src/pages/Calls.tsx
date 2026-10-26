import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink, Phone, Users } from "lucide-react";
import { Link } from "react-router";
import { OUTCOME_LABELS, faNum, fmtDate, relDay, stageById, type CallOutcome, type CallStatsDto, type QueueDto, type QueueItemDto } from "@triboon/shared";
import { api } from "../lib/api";
import { useCan } from "../lib/auth";
import { CLOSING_OUTCOMES, FOLLOW_UP_OPTIONS, OUTCOME_TONE, QUEUE_OUTCOMES, defaultFollowUp, outcomeLabel } from "../lib/outcomes";
import { useLogCall } from "../components/LogCallModal";
import { Chip, EmptyHint, Select } from "../components/ui";

type Tab = "due" | "fresh";
const RECENT_BY_OTHER_DAYS = 3;

export default function CallsPage() {
  const can = useCan();
  const isManager = can("settings.view");
  const [pickedTab, setTab] = useState<Tab | null>(null);
  const [team, setTeam] = useState(false);

  const queue = useQuery({
    queryKey: ["calls", "queue", team],
    queryFn: () => api<QueueDto>(`/calls/queue${team ? "?scope=all" : ""}`),
  });
  const stats = useQuery({ queryKey: ["calls", "stats"], queryFn: () => api<CallStatsDto>("/calls/stats") });

  // وقتی پیگیری سررسیده‌ای نیست، مستقیم سرنخ‌های تازه را نشان می‌دهیم
  const tab: Tab = pickedTab ?? (queue.data && queue.data.due.length === 0 && queue.data.fresh.length > 0 ? "fresh" : "due");
  // سرنخ‌های بدون شمارهٔ معتبر آخر صف می‌روند تا کارشناس وقتش را صرف آن‌ها نکند
  const items = [...(queue.data?.[tab] ?? [])].sort((a, b) => Number(!a.contact?.phone) - Number(!b.contact?.phone));
  const [active, setActive] = useState(0);
  useEffect(() => setActive((i) => Math.min(i, Math.max(0, items.length - 1))), [items.length]);

  const log = useLogCall();
  const [follow, setFollow] = useState<Record<string, "auto" | number | null>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const noteRef = useRef<HTMLTextAreaElement>(null);

  const submit = useCallback((item: QueueItemDto, outcome: CallOutcome) => {
    const chosen = follow[item.leadId] ?? "auto";
    const followUpDays = chosen === "auto" ? defaultFollowUp(outcome) : chosen;
    const closing = CLOSING_OUTCOMES[outcome];
    log.mutate({
      leadId: item.leadId, outcome, note: notes[item.leadId]?.trim() || undefined, contactId: item.contact?.id ?? null,
      ...(followUpDays !== undefined ? { followUpDays } : {}),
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
        <Stat label="کل تیم امروز" value={faNum(s?.callsToday.everyone ?? 0)} />
        <Stat label="پیگیری سررسیده" value={faNum(s?.dueCount ?? 0)} />
        <Stat label="نرخ پاسخ تیم (۳۰ روز)" value={s?.answerRate30d == null ? "—" : `${faNum(Math.round(s.answerRate30d * 100))}٪`} />
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <TabButton on={tab === "due"} onClick={() => setTab("due")}>پیگیری‌ها <b className="tabular-nums">{faNum(queue.data?.due.length ?? 0)}</b></TabButton>
        <TabButton on={tab === "fresh"} onClick={() => setTab("fresh")}>سرنخ‌های تازه <b className="tabular-nums">{faNum(queue.data?.fresh.length ?? 0)}</b></TabButton>
        {isManager && (
          <label className="ms-auto flex items-center gap-2 text-[11.5px] font-extrabold text-navy">
            <input type="checkbox" checked={team} onChange={(e) => setTeam(e.target.checked)} className="size-4 accent-[#c8193f]" />
            <Users size={14} /> صف کل تیم
          </label>
        )}
        <p className="hidden w-full text-[10.5px] font-bold text-mist lg:block">
          میان‌بر: <kbd className="kbd">j</kbd> <kbd className="kbd">k</kbd> جابه‌جایی · <kbd className="kbd">۱</kbd>–<kbd className="kbd">۷</kbd> نتیجهٔ تماس · <kbd className="kbd">n</kbd> یادداشت
        </p>
      </div>

      {queue.isPending && <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>}
      {queue.isError && <p className="py-10 text-center text-[12px] font-bold text-rose-soft">{(queue.error as Error).message}</p>}
      {queue.data && items.length === 0 && (
        <EmptyHint icon={<Phone size={22} />} text={tab === "due" ? "پیگیری سررسیده‌ای نیست؛ از «سرنخ‌های تازه» شروع کنید." : "سرنخ تازه‌ای در صف نیست."} />
      )}

      <div className="space-y-3">
        {items.map((item, i) => (
          <QueueRow
            key={item.leadId} item={item} active={i === active} onActivate={() => setActive(i)}
            follow={follow[item.leadId] ?? "auto"} onFollow={(v) => setFollow((f) => ({ ...f, [item.leadId]: v }))}
            note={notes[item.leadId] ?? ""} onNote={(v) => setNotes((n) => ({ ...n, [item.leadId]: v }))}
            noteRef={i === active ? noteRef : undefined}
            onOutcome={(o) => submit(item, o)} busy={log.isPending}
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

function TabButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick}
      className={`flex items-center gap-2 rounded-full px-4 py-2 text-[12px] font-extrabold transition ${on ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70"}`}>
      {children}
    </button>
  );
}

function QueueRow({ item, active, onActivate, follow, onFollow, note, onNote, noteRef, onOutcome, busy }: {
  item: QueueItemDto; active: boolean; onActivate: () => void;
  follow: "auto" | number | null; onFollow: (v: "auto" | number | null) => void;
  note: string; onNote: (v: string) => void; noteRef?: React.RefObject<HTMLTextAreaElement | null>;
  onOutcome: (o: CallOutcome) => void; busy: boolean;
}) {
  const st = stageById(item.stage);
  const last = item.lastCall;
  const lastAt = last?.at ? new Date(last.at) : null;
  const daysSince = lastAt ? Math.floor((Date.now() - lastAt.getTime()) / 86_400_000) : null;
  const warnOther = last?.byOther && daysSince !== null && daysSince <= RECENT_BY_OTHER_DAYS;
  const due = item.nextFollowUpAt ? relDay(new Date(item.nextFollowUpAt)) : null;

  return (
    <article onClick={onActivate}
      className={`glass rounded-3xl p-4 transition sm:p-5 ${active ? "ring-2 ring-mint/40" : ""}`}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/suppliers/${item.supplier.id}`} className="truncate text-[14px] font-black text-navy-deep hover:text-mint-deep" dir="ltr">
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
          <a href={`tel:+98${item.contact.phone.slice(1)}`} className="btn-triboon px-4 py-2 text-[12.5px]" dir="ltr" onClick={(e) => e.stopPropagation()}>
            <Phone size={14} /> {item.contact.phoneDisplay}
          </a>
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
          {last.note && <span className="w-full truncate text-mist/80">«{last.note}»</span>}
        </p>
      )}

      {active && (
        <div className="mt-3 grid gap-3 border-t border-navy/8 pt-3 lg:grid-cols-[1fr_auto]">
          <textarea ref={noteRef} value={note} onChange={(e) => onNote(e.target.value)} rows={2}
            placeholder="یادداشت (اختیاری) — کلید n" className="field resize-none text-[12px]" />
          <Select value={String(follow)} ariaLabel="پیگیری بعدی" className="h-fit min-w-44 text-[12px]"
            onChange={(v) => onFollow(v === "auto" ? "auto" : v === "null" ? null : Number(v))}
            options={FOLLOW_UP_OPTIONS.map((o) => ({ value: String(o.value), label: `پیگیری: ${o.label}` }))} />
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUEUE_OUTCOMES.map((o, i) => (
          <button key={o} disabled={busy} onClick={(e) => { e.stopPropagation(); onOutcome(o); }}
            className={`rounded-full border px-3 py-1.5 text-[11px] font-extrabold transition disabled:opacity-50 ${
              o in CLOSING_OUTCOMES ? "border-rose-soft/25 text-rose-soft hover:bg-rose-soft/10" : "border-navy/12 bg-panel text-navy hover:border-vio hover:text-vio"}`}>
            <span className="me-1 text-mist/70">{faNum(i + 1)}</span>{OUTCOME_LABELS[o]}
          </button>
        ))}
      </div>
    </article>
  );
}
