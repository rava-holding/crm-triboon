import { motion, useScroll, useSpring } from "framer-motion";
import {
  ClipboardList,
  KanbanSquare,
  LayoutDashboard,
  Plus,
  Radar,
  Settings,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/utils/cn";
import { fa } from "@/lib/format";
import { Avatar, Btn } from "@/components/ui";
import { GlobalSearch, NotificationBell } from "@/components/TopbarTools";

export type Route = "dashboard" | "requests" | "discovery" | "pipeline";

export const NAV: { key: Route; label: string; icon: typeof Radar; hint: string }[] = [
  { key: "dashboard", label: "داشبورد", icon: LayoutDashboard, hint: "نمای کلی و KPI" },
  { key: "requests", label: "نیازهای تهاتر", icon: ClipboardList, hint: "ثبت و مدیریت نیازها" },
  { key: "discovery", label: "کشف هوشمند", icon: Radar, hint: "جست‌وجوی تأمین‌کننده" },
  { key: "pipeline", label: "پایپ‌لاین تماس", icon: KanbanSquare, hint: "پیگیری تا توافق" },
];

export function TriboonMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <circle cx="24" cy="24" r="24" fill="#c8193f" />
      <path d="M12 17h24" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
      <path
        d="M16.5 24.5h15M19.5 31.5h9"
        stroke="#fff"
        strokeOpacity="0.85"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrandLockup({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <TriboonMark size={compact ? 28 : 34} />
      {!compact && (
        <div className="leading-none">
          <div className="text-[17px] font-extrabold tracking-tight text-gradient-triboon">تریبون</div>
          <div className="ltr mt-1 text-[8px] font-bold uppercase tracking-[0.24em] text-mist">
            triboon.net
          </div>
        </div>
      )}
    </div>
  );
}

function NavList({
  active,
  onNavigate,
  compact,
}: {
  active: Route;
  onNavigate: (r: Route) => void;
  compact?: boolean;
}) {
  return (
    <nav className={cn("flex flex-col gap-1", compact ? "items-center" : "px-3")}>
      {NAV.map((item) => {
        const on = active === item.key;
        const Icon = item.icon;
        return (
          <button
            key={item.key}
            onClick={() => onNavigate(item.key)}
            title={item.label}
            className={cn(
              "group relative flex items-center gap-3 rounded-xl transition",
              compact ? "h-11 w-11 justify-center" : "w-full px-3 py-2.5"
            )}
            style={{
              background: on ? "rgba(200,25,63,0.08)" : undefined,
              color: on ? "#c8193f" : "#004557",
            }}
          >
            {on && (
              <motion.span
                layoutId={compact ? "rail-dot" : "nav-pill"}
                className={cn(
                  "absolute rounded-xl border",
                  compact ? "inset-0" : "inset-0 -z-10"
                )}
                style={{
                  background: "rgba(200,25,63,0.08)",
                  borderColor: "rgba(200,25,63,0.22)",
                }}
                transition={{ type: "spring", damping: 26, stiffness: 340 }}
              />
            )}
            <Icon size={compact ? 19 : 17} strokeWidth={on ? 2.4 : 2} />
            {!compact && (
              <span className="flex-1 text-right">
                <span className={cn("block text-[12.5px]", on ? "font-extrabold" : "font-bold")}>
                  {item.label}
                </span>
                <span className="mt-0.5 block text-[9.5px] text-mist">{item.hint}</span>
              </span>
            )}
            {!compact && on && <span className="h-1.5 w-1.5 rounded-full bg-mint" />}
          </button>
        );
      })}
    </nav>
  );
}

export function Shell({
  active,
  onNavigate,
  onNewRequest,
  children,
}: {
  active: Route;
  onNavigate: (r: Route) => void;
  onNewRequest: () => void;
  children: ReactNode;
}) {
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 24, restDelta: 0.001 });

  return (
    <div className="noise min-h-screen bg-ink-2">
      {/* نوار پیشرفت اسکرول */}
      <motion.div
        className="fixed inset-x-0 top-0 z-[80] h-[3px] origin-right"
        style={{ scaleX: progress, background: "linear-gradient(90deg,#0b3d59,#c8193f)" }}
      />

      {/* ---------- سایدبار دسکتاپ ---------- */}
      <aside className="fixed inset-y-0 right-0 z-40 hidden w-[80px] flex-col border-l border-[rgba(0,45,74,0.08)] bg-white/85 backdrop-blur-xl md:flex lg:w-[254px]">
        <div className="flex h-[68px] shrink-0 items-center justify-center border-b border-[rgba(0,45,74,0.06)] px-3 lg:justify-start lg:px-5">
          <div className="hidden lg:block">
            <BrandLockup />
          </div>
          <div className="lg:hidden">
            <BrandLockup compact />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-4">
          <p className="mb-2 hidden px-5 text-[9px] font-extrabold uppercase tracking-[0.22em] text-mist/70 lg:block">
            Workspace
          </p>
          <div className="hidden lg:block">
            <NavList active={active} onNavigate={onNavigate} />
          </div>
          <div className="lg:hidden">
            <NavList active={active} onNavigate={onNavigate} compact />
          </div>
        </div>

        <div className="shrink-0 border-t border-[rgba(0,45,74,0.06)] p-3">
          <button
            onClick={onNewRequest}
            className="btn-triboon mb-3 hidden h-11 w-full text-[12.5px] lg:flex"
          >
            <Plus size={16} /> ثبت نیاز تهاتر
          </button>
          <div className="flex items-center gap-2.5 rounded-2xl bg-surface/60 p-2.5">
            <Avatar name="امید شجاعی" color="#0b3d59" size={32} />
            <div className="hidden min-w-0 flex-1 lg:block">
              <p className="truncate text-[11px] font-extrabold text-navy">امید شجاعی</p>
              <p className="truncate text-[9px] text-mist">مدیر تهاتر · دسترسی کامل</p>
            </div>
            <span className="hidden ms-auto lg:grid h-7 w-7 place-items-center rounded-lg bg-white text-mist transition hover:text-navy">
              <Settings size={14} />
            </span>
          </div>
        </div>
      </aside>

      {/* ---------- هدر بالا ---------- */}
      <header
        className={cn(
          "sticky top-0 z-30 flex h-[68px] items-center gap-3 border-b border-[rgba(0,45,74,0.07)] bg-white/80 px-4 backdrop-blur-xl md:px-7",
          "md:mr-[80px] lg:mr-[254px]"
        )}
      >
        <div className="md:hidden">
          <BrandLockup compact />
        </div>

        <div className="hidden min-w-0 flex-1 md:block">
          <h1 className="truncate text-[15px] font-extrabold text-slate-900">
            {NAV.find((n) => n.key === active)?.label}
          </h1>
          <p className="mt-0.5 hidden text-[10px] text-mist lg:block">
            {NAV.find((n) => n.key === active)?.hint}
          </p>
        </div>

        <GlobalSearch onNavigate={onNavigate} />

        <div className="ms-auto flex items-center gap-2 md:ms-0">
          <NotificationBell onNavigate={onNavigate} />
          <Btn variant="ghost" size="md" className="lg:hidden" onClick={onNewRequest}>
            <Plus size={15} />
            <span className="hidden sm:inline">نیاز جدید</span>
          </Btn>
          <span className="hidden xl:inline-flex">
            <GlowBadge />
          </span>
        </div>
      </header>

      {/* ---------- محتوا ---------- */}
      <main className="md:mr-[80px] lg:mr-[254px]">
        <div className="mx-auto w-full max-w-[1400px] px-4 pb-28 pt-5 md:px-7 md:pb-12 md:pt-7">
          {children}
        </div>
      </main>

      {/* ---------- نویگیشن پایین موبایل ---------- */}
      <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-[rgba(0,45,74,0.08)] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        <div className="relative mx-auto flex max-w-lg items-stretch justify-between px-2">
          {NAV.slice(0, 2).map((item) => (
            <BottomItem key={item.key} item={item} active={active} onNavigate={onNavigate} />
          ))}
          <div className="relative w-16">
            <button
              onClick={onNewRequest}
              className="absolute -top-6 right-1/2 grid h-14 w-14 translate-x-1/2 place-items-center rounded-full bg-mint text-white shadow-[0_12px_26px_-10px_rgba(200,25,63,0.9)] ring-4 ring-white transition active:scale-95"
              aria-label="ثبت نیاز تهاتر"
            >
              <Plus size={24} strokeWidth={2.6} />
            </button>
            <span className="absolute inset-x-0 bottom-3 text-center text-[9px] font-bold text-mint">
              ثبت نیاز
            </span>
          </div>
          {NAV.slice(2).map((item) => (
            <BottomItem key={item.key} item={item} active={active} onNavigate={onNavigate} />
          ))}
        </div>
      </nav>
    </div>
  );
}

function BottomItem({
  item,
  active,
  onNavigate,
}: {
  item: (typeof NAV)[number];
  active: Route;
  onNavigate: (r: Route) => void;
}) {
  const on = active === item.key;
  const Icon = item.icon;
  return (
    <button
      onClick={() => onNavigate(item.key)}
      className="flex flex-1 flex-col items-center gap-1 py-2.5"
      style={{ color: on ? "#c8193f" : "#5b6472" }}
    >
      <span className="relative grid h-7 w-11 place-items-center">
        {on && (
          <motion.span
            layoutId="bottom-pill"
            className="absolute inset-0 rounded-full"
            style={{ background: "rgba(200,25,63,0.1)" }}
            transition={{ type: "spring", damping: 26, stiffness: 340 }}
          />
        )}
        <Icon size={18} strokeWidth={on ? 2.5 : 2} />
      </span>
      <span className={cn("text-[9.5px]", on ? "font-extrabold" : "font-bold")}>{item.label}</span>
    </button>
  );
}

function GlowBadge() {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-[rgba(200,25,63,0.24)] bg-[rgba(200,25,63,0.07)] px-3 py-1.5">
      <span className="relative h-1.5 w-1.5 rounded-full bg-mint text-mint">
        <span className="ping-dot absolute inset-0 rounded-full" />
      </span>
      <span className="text-[10px] font-extrabold text-mint">
        نسخهٔ پروتوتایپ {fa("۲.۰")}
      </span>
    </span>
  );
}
