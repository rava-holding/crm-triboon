import { AnimatePresence, motion } from "framer-motion";
import { Bell, Building2, ClipboardList, Clock, Command, PhoneCall, Search, Trophy } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/utils/cn";
import { daysBetween, fa } from "@/lib/format";
import { useApp } from "@/store";
import type { Route } from "@/components/Shell";

function useOutsideClick(ref: React.RefObject<HTMLElement | null>, onOutside: () => void) {
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onOutside();
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [ref, onOutside]);
}

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/* ---------------------------- جست‌وجوی سراسری ---------------------------- */

export function GlobalSearch({ onNavigate }: { onNavigate: (r: Route) => void }) {
  const { requests, suppliers, leads, setActiveRequest, setOpenLeadId, supplier } = useApp();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useOutsideClick(box, () => setOpen(false));

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
      if (e.key === "Escape") {
        setOpen(false);
        input.current?.blur();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const res = useMemo(() => {
    const query = q.trim();
    if (query.length < 2) return null;
    return {
      reqs: requests.filter((r) => (r.title + r.code).includes(query)).slice(0, 3),
      sups: suppliers
        .filter((s) => (s.name + s.category + s.products.join(" ")).includes(query))
        .slice(0, 4),
      leads: leads
        .filter((l) => (supplier(l.supplierId)?.name ?? "").includes(query))
        .slice(0, 3),
    };
  }, [q, requests, suppliers, leads, supplier]);

  const close = () => {
    setOpen(false);
    setQ("");
  };
  const empty = res && !res.reqs.length && !res.sups.length && !res.leads.length;

  const Group = ({ label }: { label: string }) => (
    <p className="px-3 pb-1 pt-2 text-[9.5px] font-extrabold tracking-wide text-mist/70">{label}</p>
  );
  const Row = ({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub?: string; onClick: () => void }) => (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-right transition hover:bg-surface/70"
    >
      <span className="shrink-0 text-mint">{icon}</span>
      <span className="flex-1 truncate text-[12px] font-bold text-navy">{title}</span>
      {sub && <span className="shrink-0 text-[9.5px] font-bold text-mist">{sub}</span>}
    </button>
  );

  return (
    <div ref={box} className="relative ms-auto hidden w-64 lg:block">
      <Search size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-mist" />
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="جست‌وجوی تأمین‌کننده، نیاز یا تماس…"
        className="field h-10 !rounded-full !bg-white/90 pe-3 ps-10 text-[11.5px]"
      />
      <span className="ltr pointer-events-none absolute left-2.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-md border border-[rgba(0,45,74,0.1)] bg-surface/70 px-1.5 py-0.5 text-[9px] font-bold text-mist">
        <Command size={9} /> K
      </span>
      <AnimatePresence>
        {open && res && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="glass-strong absolute inset-x-0 top-full z-50 mt-2 max-h-[70vh] overflow-y-auto rounded-2xl p-1.5"
          >
            {empty && <p className="px-3 py-4 text-center text-[11px] font-bold text-mist">موردی یافت نشد</p>}
            {res.reqs.length > 0 && <Group label="نیازهای تهاتر" />}
            {res.reqs.map((r) => (
              <Row
                key={r.id}
                icon={<ClipboardList size={14} />}
                title={r.title}
                sub={r.code}
                onClick={() => {
                  setActiveRequest(r.id);
                  onNavigate("discovery");
                  close();
                }}
              />
            ))}
            {res.sups.length > 0 && <Group label="تأمین‌کننده‌ها" />}
            {res.sups.map((s) => (
              <Row
                key={s.id}
                icon={<Building2 size={14} />}
                title={s.name}
                sub={`امتیاز ${fa(s.score)}`}
                onClick={() => {
                  const rid = requests.find((r) => s.forRequests.includes(r.id))?.id;
                  if (rid) setActiveRequest(rid);
                  onNavigate("discovery");
                  close();
                }}
              />
            ))}
            {res.leads.length > 0 && <Group label="پرونده‌های پایپ‌لاین" />}
            {res.leads.map((l) => (
              <Row
                key={l.id}
                icon={<PhoneCall size={14} />}
                title={supplier(l.supplierId)?.name ?? l.id}
                sub={l.owner}
                onClick={() => {
                  setActiveRequest(l.requestId);
                  setOpenLeadId(l.id);
                  onNavigate("pipeline");
                  close();
                }}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------ زنگ اعلان‌ها ------------------------------ */

export function NotificationBell({ onNavigate }: { onNavigate: (r: Route) => void }) {
  const { leads, supplier, setActiveRequest, setOpenLeadId } = useApp();
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<Set<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  useOutsideClick(box, () => setOpen(false));

  const items = useMemo(() => {
    const today = startOfToday();
    const out: { id: string; kind: "overdue" | "today" | "won"; text: string; sub: string; leadId: string; requestId: string }[] = [];
    for (const l of leads) {
      if (l.stage === "won" || l.stage === "lost" || !l.nextActionAt) continue;
      const name = supplier(l.supplierId)?.name ?? "";
      const at = new Date(l.nextActionAt).getTime();
      if (at < today) {
        out.push({
          id: `ov-${l.id}`,
          kind: "overdue",
          text: `پیگیری عقب‌افتاده: ${name}`,
          sub: `${fa(Math.max(1, daysBetween(l.nextActionAt)))} روز تأخیر · ${l.nextAction ?? ""}`,
          leadId: l.id,
          requestId: l.requestId,
        });
      } else if (at < today + 86_400_000) {
        out.push({
          id: `td-${l.id}`,
          kind: "today",
          text: `تماس امروز: ${name}`,
          sub: l.nextAction ?? l.owner,
          leadId: l.id,
          requestId: l.requestId,
        });
      }
    }
    const order = { overdue: 0, today: 1, won: 2 };
    out.sort((a, b) => order[a.kind] - order[b.kind]);
    const lastWon = leads.find((l) => l.stage === "won");
    if (lastWon) {
      out.push({
        id: `wn-${lastWon.id}`,
        kind: "won",
        text: `توافق ثبت شد: ${supplier(lastWon.supplierId)?.name ?? ""}`,
        sub: "به لیست تهاتر اضافه شد",
        leadId: lastWon.id,
        requestId: lastWon.requestId,
      });
    }
    return out.slice(0, 7);
  }, [leads, supplier]);

  const unread = items.filter((i) => !read.has(i.id)).length;
  const ICON = { overdue: PhoneCall, today: Clock, won: Trophy };
  const TONE_CLS = {
    overdue: "bg-[rgba(225,29,72,0.1)] text-rose-soft",
    today: "bg-[rgba(245,158,11,0.15)] text-gold-deep",
    won: "bg-[rgba(0,138,118,0.1)] text-growth-deep",
  };

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => {
          setOpen((o) => !o);
          setRead(new Set(items.map((i) => i.id)));
        }}
        aria-label="اعلان‌ها"
        className="relative grid h-10 w-10 place-items-center rounded-full bg-white text-navy shadow-[0_1px_2px_rgba(0,45,74,0.06)] ring-1 ring-[rgba(0,45,74,0.08)] transition hover:bg-ink-2"
      >
        <Bell size={16} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-mint px-1 text-[9px] font-extrabold text-white ring-2 ring-white">
            {fa(unread)}
          </span>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            className="glass-strong absolute left-0 top-full z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl p-1.5"
          >
            <p className="px-3 pb-1 pt-2 text-[11px] font-extrabold text-navy-deep">اعلان‌ها</p>
            {items.length === 0 && (
              <p className="px-3 py-5 text-center text-[11px] font-bold text-mist">اعلان جدیدی نیست</p>
            )}
            {items.map((i) => {
              const Icon = ICON[i.kind];
              return (
                <button
                  key={i.id}
                  onClick={() => {
                    setActiveRequest(i.requestId);
                    setOpenLeadId(i.leadId);
                    onNavigate("pipeline");
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition hover:bg-surface/70"
                >
                  <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-xl", TONE_CLS[i.kind])}>
                    <Icon size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-extrabold text-navy">{i.text}</span>
                    <span className="block truncate text-[10px] text-mist">{i.sub}</span>
                  </span>
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
