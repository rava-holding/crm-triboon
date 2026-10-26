import React, { useState } from "react";
import { AnimatePresence, motion, useScroll, useSpring } from "framer-motion";
import {
  Bell,
  FilePlus2,
  LayoutDashboard,
  Network,
  Radar,
  Search,
  Timer,
  X,
} from "lucide-react";
import { cn } from "../utils/cn";
import { useApp } from "../store";
import type { ViewId } from "../lib/data";
import { faNum } from "../lib/format";
import { TriboonWordmark } from "./brand";

const VIEW_META: Record<ViewId, { title: string; sub: string; kicker: string }> = {
  dashboard: { title: "داشبورد", sub: "نمای کلی عملیات تهاتر", kicker: "OVERVIEW" },
  wizard: { title: "ثبت درخواست نیاز", sub: "نقطهٔ شروع چرخهٔ تهاتر", kicker: "BARTER REQUEST" },
  discovery: { title: "کشف هوشمند", sub: "جست‌وجو، غنی‌سازی و امتیازدهی تأمین‌کننده‌ها", kicker: "SMART DISCOVERY" },
  pipeline: { title: "پایپ‌لاین تماس", sub: "از اولین تماس تا توافق یا شکست", kicker: "CALL PIPELINE" },
};

const NAV_ITEMS: { id: ViewId; label: string; icon: React.ElementType; kicker: string }[] = [
  { id: "dashboard", label: "داشبورد", icon: LayoutDashboard, kicker: "HOME" },
  { id: "wizard", label: "درخواست نیاز", icon: FilePlus2, kicker: "REQUEST" },
  { id: "discovery", label: "کشف هوشمند", icon: Radar, kicker: "DISCOVERY" },
  { id: "pipeline", label: "پایپ‌لاین تماس", icon: Network, kicker: "PIPELINE" },
];

/* ─── نوار پیشرفت اسکرول ─── */
const ScrollProgress: React.FC = () => {
  const { scrollYProgress } = useScroll();
  const x = useSpring(scrollYProgress, { stiffness: 120, damping: 26, mass: 0.4 });
  return (
    <motion.div
      className="fixed inset-x-0 top-0 z-[85] h-[3px] origin-right"
      style={{
        scaleX: x,
        background: "linear-gradient(90deg, #0b3d59, #c8193f)",
      }}
    />
  );
};

/* ─── منوی اعلان ─── */
const BellMenu: React.FC = () => {
  const [open, setOpen] = useState(false);
  const { toast } = useApp();
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative grid size-10 place-items-center rounded-xl border border-navy/10 bg-white text-navy transition hover:border-navy/25"
        aria-label="اعلان‌ها"
      >
        <Bell size={17} />
        <span className="absolute -top-1 -left-1 grid size-4 place-items-center rounded-full bg-mint text-[9px] font-extrabold text-white ring-2 ring-white">
          {faNum(3)}
        </span>
      </button>
      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="glass-strong absolute left-0 top-12 z-50 w-[320px] rounded-2xl p-2"
            >
              <div className="flex items-center justify-between px-3 pb-2 pt-2">
                <span className="text-[12px] font-extrabold text-navy-deep">اعلان‌های امروز</span>
                <button
                  onClick={() => setOpen(false)}
                  className="grid size-6 place-items-center rounded-md text-mist hover:bg-surface"
                >
                  <X size={13} />
                </button>
              </div>
              {[
                { t: "۱۱:۳۰", text: "سررسید پیگیری «مناطق آزاد سفر»", hex: "#d97706" },
                { t: "۱۴:۰۰", text: "پاسخ مدیرعامل «سواحل آفتاب کیش»", hex: "#c8193f" },
                { t: "۱۶:۳۰", text: "تماس برنامه‌ریزی‌شده «کیش‌گشت تابان»", hex: "#0b3d59" },
              ].map((n, i) => (
                <button
                  key={i}
                  onClick={() => {
                    setOpen(false);
                    toast("به پایپ‌لاین منتقل شدید", "vio", n.text);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition hover:bg-ink-2"
                >
                  <span className="size-2 shrink-0 rounded-full" style={{ background: n.hex }} />
                  <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-navy">{n.text}</span>
                  <span className="shrink-0 text-[10px] font-bold text-mist fa-tnum">{n.t}</span>
                </button>
              ))}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};

const UserChip: React.FC = () => (
  <div className="flex items-center gap-2.5">
    <span
      className="grid size-10 place-items-center rounded-xl text-[14px] font-extrabold text-white"
      style={{ background: "linear-gradient(140deg,#0b3d59,#004557)" }}
    >
      ن
    </span>
    <span className="hidden flex-col leading-tight md:flex">
      <span className="text-[12.5px] font-extrabold text-navy-deep">نگار رستمی</span>
      <span className="text-[10px] font-bold text-mist">کارشناس ارشد تهاتر</span>
    </span>
  </div>
);

/* ─── سایدبار دسکتاپ ─── */
const Sidebar: React.FC = () => {
  const { view, go, leads } = useApp();
  const activeLeads = leads.filter((l) => l.stage !== "won" && l.stage !== "lost").length;

  return (
    <aside className="fixed inset-y-0 right-0 z-50 hidden w-[268px] flex-col border-l border-navy/10 bg-white/85 backdrop-blur-xl lg:flex">
      <div className="flex h-[72px] items-center border-b border-navy/8 px-5">
        <TriboonWordmark />
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <div className="mb-2 px-2 text-[10px] font-extrabold text-mist/70">میز کار تهاتر</div>
        {NAV_ITEMS.map((item) => {
          const active = view === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => go(item.id)}
              className={cn(
                "group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition-all duration-200",
                active ? "bg-mint/[0.07]" : "hover:bg-ink-2"
              )}
            >
              <span
                className={cn(
                  "absolute right-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full transition-all",
                  active ? "bg-mint" : "bg-transparent"
                )}
              />
              <span
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-xl border transition-colors",
                  active
                    ? "border-mint/25 bg-white text-mint shadow-[0_6px_14px_-6px_rgba(200,25,63,.45)]"
                    : "border-navy/10 bg-white text-mist group-hover:text-navy"
                )}
              >
                <Icon size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block text-[13px] font-extrabold",
                    active ? "text-navy-deep" : "text-navy/85"
                  )}
                >
                  {item.label}
                </span>
                <span className="ltr block text-left text-[8.5px] font-bold tracking-[0.18em] text-mist/60">
                  {item.kicker}
                </span>
              </span>
              {item.id === "pipeline" && activeLeads > 0 && (
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-navy-deep text-[10px] font-extrabold text-white fa-tnum">
                  {faNum(activeLeads)}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-navy/8 p-3">
        <div className="shimmer-line relative overflow-hidden rounded-2xl bg-navy-deep p-4 text-white">
          <div className="bg-dots absolute inset-0 opacity-[0.18]" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,.35) 1px, transparent 1.2px)" }} />
          <div className="relative">
            <div className="flex items-center gap-2 text-[10px] font-bold text-white/70">
              <Timer size={13} className="text-gold" />
              <span className="ltr tracking-[0.2em]">SLA TARGET · MVP</span>
            </div>
            <p className="mt-2 text-[12.5px] font-extrabold leading-6">
              از ثبت نیاز تا فهرست اولویت‌دار: <span className="text-gold">کمتر از ۱ روز کاری</span>
            </p>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/15">
              <motion.div
                className="h-full rounded-full bg-gradient-to-l from-gold to-mint"
                initial={{ width: "8%" }}
                animate={{ width: "64%" }}
                transition={{ duration: 2.2, ease: [0.22, 1, 0.36, 1], delay: 0.8 }}
              />
            </div>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between px-2 pb-1">
          <span className="text-[10px] font-bold text-mist">نسخهٔ نمایشی تعاملی</span>
          <span className="ltr text-[10px] font-bold text-mist/60">v2.0 · ۱۴۰۵</span>
        </div>
      </div>
    </aside>
  );
};

/* ─── تاپ‌بار ─── */
const Topbar: React.FC = () => {
  const { view } = useApp();
  const meta = VIEW_META[view];
  return (
    <header className="glass-strong sticky top-0 z-40 border-b border-navy/8">
      <div className="flex h-[68px] items-center gap-3 px-4 md:px-7">
        <div className="lg:hidden">
          <TriboonWordmark compact />
        </div>
        <div className="hidden min-w-0 flex-1 flex-col lg:flex">
          <div className="flex items-center gap-2.5">
            <h1 className="truncate text-[17px] font-extrabold text-navy-deep">{meta.title}</h1>
            <span className="kicker ltr hidden text-mint xl:block">{meta.kicker}</span>
          </div>
          <p className="text-[11px] font-medium text-mist">{meta.sub}</p>
        </div>

        <div className="hidden flex-1 items-center justify-end gap-3 lg:flex">
          <div className="field flex w-[280px] items-center gap-2 px-3.5 py-2.5 text-[12px] text-mist">
            <Search size={15} className="shrink-0" />
            <input
              className="w-full bg-transparent outline-none placeholder:text-mist/70"
              placeholder="جست‌وجوی شرکت یا درخواست…"
              aria-label="جست‌وجو"
            />
          </div>
          <BellMenu />
          <UserChip />
        </div>

        <div className="mr-auto flex items-center gap-2.5 lg:hidden">
          <BellMenu />
          <UserChip />
        </div>
      </div>
    </header>
  );
};

/* ─── ناوبری پایین موبایل ─── */
const BottomNav: React.FC = () => {
  const { view, go, leads } = useApp();
  const activeLeads = leads.filter((l) => l.stage !== "won" && l.stage !== "lost").length;

  const tab = (id: ViewId, label: string, Icon: React.ElementType, badge?: number) => {
    const active = view === id;
    return (
      <button
        key={id}
        onClick={() => go(id)}
        className="relative flex flex-col items-center gap-1 px-2 py-1.5"
        aria-current={active ? "page" : undefined}
      >
        <span className="relative">
          <Icon size={20} strokeWidth={active ? 2.4 : 1.9} className={active ? "text-mint" : "text-mist"} />
          {badge !== undefined && badge > 0 && (
            <span className="absolute -left-2.5 -top-1.5 grid size-4 place-items-center rounded-full bg-navy-deep text-[8.5px] font-extrabold text-white fa-tnum">
              {faNum(badge)}
            </span>
          )}
        </span>
        <span className={cn("text-[10px]", active ? "font-extrabold text-navy-deep" : "font-bold text-mist")}>
          {label}
        </span>
        {active && (
          <motion.span
            layoutId="bottomnav-dot"
            className="absolute -bottom-0.5 size-1 rounded-full bg-mint"
          />
        )}
      </button>
    );
  };

  return (
    <nav
      className="glass-strong fixed inset-x-3 bottom-3 z-[60] rounded-[22px] border-navy/12 lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label="ناوبری اصلی"
    >
      <div className="grid grid-cols-[1fr_1fr_auto_1fr] items-end px-3 pb-1.5 pt-2">
        {tab("dashboard", "داشبورد", LayoutDashboard)}
        {tab("discovery", "کشف هوشمند", Radar)}
        <button
          onClick={() => go("wizard")}
          className="relative mx-2 -mt-5 flex flex-col items-center gap-1.5"
          aria-label="ثبت درخواست نیاز"
        >
          <span
            className={cn(
              "grid size-[54px] place-items-center rounded-full text-white transition-transform active:scale-95",
              view === "wizard" && "ring-4 ring-mint/20"
            )}
            style={{
              background: "linear-gradient(145deg,#d42a50,#c8193f 60%,#a01130)",
              boxShadow: "0 12px 26px -8px rgba(200,25,63,.65)",
            }}
          >
            <FilePlus2 size={21} />
          </span>
          <span
            className={cn(
              "text-[10px]",
              view === "wizard" ? "font-extrabold text-navy-deep" : "font-bold text-mist"
            )}
          >
            درخواست نیاز
          </span>
        </button>
        {tab("pipeline", "پایپ‌لاین", Network, activeLeads)}
      </div>
    </nav>
  );
};

/* ─── شل اصلی ─── */
export const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-dvh">
    <ScrollProgress />
    <Sidebar />
    <div className="lg:pr-[268px]">
      <Topbar />
      <main className="relative mx-auto w-full max-w-[1440px] px-4 pb-32 pt-5 md:px-7 md:pt-7 lg:pb-16">
        {children}
      </main>
    </div>
    <BottomNav />
  </div>
);
