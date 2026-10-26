import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  PanelRightClose, PanelRightOpen, LayoutDashboard, SquarePen, Radar, SquareKanban, BarChart3, Lock,
  Bell, Search, Handshake, PhoneCall, Trophy, Clock, Building2, Inbox, Settings, LogOut, Factory,
} from "lucide-react";
import { useNavigate } from "react-router";
import { ROLE_LABELS, type Permission } from "@triboon/shared";
import { companyById, faNum, followUpTone, relDay, type ViewId } from "../lib/data";
import { useApp } from "../lib/store";
import { useCan, useLogout, useMe } from "../lib/auth";
import { Avatar, ThemeToggle, Toasts, TriboonLockup, TriboonMark } from "./ui";

const NAV: { id: ViewId; label: string; icon: typeof Radar; perm: Permission; locked?: boolean }[] = [
  { id: "dashboard", label: "داشبورد", icon: LayoutDashboard, perm: "dashboard.view" },
  { id: "calls", label: "صف تماس امروز", icon: PhoneCall, perm: "pipeline.work" },
  { id: "suppliers", label: "تأمین‌کننده‌ها", icon: Factory, perm: "pipeline.work" },
  { id: "deals", label: "توافق‌ها", icon: Handshake, perm: "deals.view" },
  { id: "request", label: "درخواست نیاز", icon: SquarePen, perm: "requests.create" },
  { id: "discovery", label: "کشف تأمین‌کننده", icon: Radar, perm: "pipeline.work" },
  { id: "pipeline", label: "پایپ‌لاین تماس", icon: SquareKanban, perm: "pipeline.work" },
  { id: "reports", label: "گزارش و کمیسیون", icon: BarChart3, perm: "dashboard.view", locked: true },
];

/** آیتم‌های منوی مجاز برای نقش کاربر جاری. */
function useNav() {
  const can = useCan();
  return NAV.filter((i) => can(i.perm));
}

function useSignOut() {
  const logout = useLogout();
  const navigate = useNavigate();
  return () => logout.mutate(undefined, { onSettled: () => navigate("/login", { replace: true }) });
}

const COLLAPSE_KEY = "tb_sidebar_collapsed";

function useCollapsed() {
  const [collapsed, set] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === "1"; } catch { return false; }
  });
  const toggle = () => set((c) => {
    try { localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1"); } catch { /* ذخیره‌سازی در دسترس نیست */ }
    return !c;
  });
  return [collapsed, toggle] as const;
}

export function Shell({ children }: { children: ReactNode }) {
  const [collapsed, toggle] = useCollapsed();
  return (
    <div className="relative min-h-dvh">
      {/* پس‌زمینه محیطی */}
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute inset-0 bg-grid [mask-image:radial-gradient(ellipse_75%_65%_at_50%_0%,black,transparent)]" />
        <div className="absolute -top-32 left-1/4 h-96 w-96 rounded-full bg-mint/[0.06] blur-3xl" />
        <div className="absolute bottom-0 right-0 h-80 w-80 rounded-full bg-surface/80 blur-3xl" />
        <div className="absolute top-1/3 -left-20 h-72 w-72 rounded-full bg-vio/[0.05] blur-3xl" />
      </div>
      <div className="noise" />
      <Sidebar collapsed={collapsed} onToggle={toggle} />
      <div className={`flex min-h-dvh flex-col transition-[padding] duration-300 ${collapsed ? "lg:pr-[84px]" : "lg:pr-[268px]"}`}>
        <Topbar />
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12">
          {children}
        </main>
      </div>
      <MobileTabBar />
      <Toasts />
    </div>
  );
}

/* ---------- سایدبار دسکتاپ ---------- */
function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { view, go, deals } = useApp();
  const me = useMe();
  const can = useCan();
  const nav = useNav();
  const signOut = useSignOut();
  const active = deals.filter((d) => !["won", "lost"].includes(d.stage)).length;
  const won = deals.filter((d) => d.stage === "won");
  const wonValue = won.reduce((s, d) => s + (d.winInfo?.value ?? d.value), 0);

  return (
    <aside className={`fixed inset-y-0 right-0 z-40 hidden flex-col border-l border-navy/8 bg-panel/80 backdrop-blur-xl transition-[width] duration-300 lg:flex ${collapsed ? "w-[84px]" : "w-[268px]"}`}>
      <div className={`flex items-center pb-5 pt-6 ${collapsed ? "flex-col gap-3 px-3" : "justify-between px-5"}`}>
        {collapsed ? <TriboonMark size={36} /> : <TriboonLockup />}
        <button onClick={onToggle} title={collapsed ? "باز کردن منو" : "جمع کردن منو"} aria-label={collapsed ? "باز کردن منو" : "جمع کردن منو"}
          className="grid size-8 shrink-0 place-items-center rounded-full text-mist transition hover:bg-surface/70 hover:text-navy">
          {collapsed ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
        </button>
      </div>
      <div className="shimmer-line mx-5 h-px opacity-60" />

      <nav className="mt-5 flex flex-1 flex-col gap-1 px-3">
        {collapsed ? <span className="mx-auto mb-1 h-px w-6 bg-navy/10" /> : <span className="px-3 pb-2 text-[10px] font-black tracking-wider text-mist/70">عملیات تهاتر</span>}
        {nav.map((item) => {
          const is = view === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => go(item.id)}
              title={collapsed ? item.label : undefined}
              className={`group relative flex items-center rounded-xl py-2.5 ${collapsed ? "justify-center px-0" : "gap-3 px-3"} text-[13px] font-bold transition-all duration-200 ${
                is ? "bg-mint/10 text-mint-deep" : item.locked ? "text-mist/60 hover:bg-surface/60" : "text-navy/80 hover:bg-surface/70 hover:text-navy"
              }`}
            >
              {is && <motion.span layoutId="nav-ind" className="absolute inset-y-1.5 right-0 w-[3.5px] rounded-full bg-mint" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <Icon size={17} strokeWidth={is ? 2.4 : 2} className={is ? "text-mint" : ""} />
              {!collapsed && <span className="flex-1 text-start">{item.label}</span>}
              {collapsed ? null : item.locked ? (
                <span className="flex items-center gap-1 rounded-full bg-surface px-1.5 py-0.5 text-[9px] font-black text-mist/80">
                  <Lock size={9} /> فاز ۳
                </span>
              ) : item.id === "pipeline" ? (
                <span className="rounded-full bg-vio/10 px-2 py-0.5 text-[10px] font-black text-vio tabular-nums">{faNum(active)}</span>
              ) : null}
            </button>
          );
        })}

        {can("settings.view") && (
          <>
            {collapsed ? <span className="mx-auto my-2 h-px w-6 bg-navy/10" /> : <span className="px-3 pb-2 pt-5 text-[10px] font-black tracking-wider text-mist/70">مدیریت</span>}
            <button
              onClick={() => go("settings")}
              title={collapsed ? "تنظیمات" : undefined}
              className={`group relative flex items-center rounded-xl py-2.5 ${collapsed ? "justify-center px-0" : "gap-3 px-3"} text-[13px] font-bold transition-all duration-200 ${
                view === "settings" ? "bg-mint/10 text-mint-deep" : "text-navy/80 hover:bg-surface/70 hover:text-navy"
              }`}
            >
              {view === "settings" && <motion.span layoutId="nav-ind" className="absolute inset-y-1.5 right-0 w-[3.5px] rounded-full bg-mint" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <Settings size={17} strokeWidth={view === "settings" ? 2.4 : 2} className={view === "settings" ? "text-mint" : ""} />
              {!collapsed && <span className="flex-1 text-start">تنظیمات</span>}
            </button>
          </>
        )}

        <div className="mt-auto space-y-3 pb-4">
          {/* هدف ماه */}
          {!collapsed && <div className="light-inset rounded-2xl p-4">
            <div className="flex items-center justify-between text-[11px] font-extrabold text-navy">
              <span>هدف توافق ماه</span>
              <span className="text-mint-deep tabular-nums">{faNum(won.length)} از ۲۸</span>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface">
              <motion.div
                className="h-full rounded-full bg-gradient-to-l from-mint to-mint-deep"
                initial={{ width: 0 }}
                animate={{ width: `${Math.min(100, (won.length / 28) * 100)}%` }}
                transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <p className="mt-2 text-[10px] font-bold leading-5 text-mist">
              ارزش توافقات: <b className="text-growth-deep tabular-nums">{faNum(Math.round(wonValue / 1_000_000).toLocaleString("en-US"))} میلیون</b>
            </p>
          </div>}

          {/* کاربر */}
          <div className={`flex items-center rounded-2xl border border-navy/8 bg-panel shadow-sm ${collapsed ? "flex-col gap-2 px-1 py-2.5" : "gap-2.5 px-3 py-2.5"}`}>
            <span className="relative">
              <Avatar name={me.name} color="#c8193f" size={34} />
              <span className="absolute -bottom-0.5 -left-0.5 size-2.5 rounded-full border-2 border-white bg-growth" />
            </span>
            {!collapsed && <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-[12px] font-extrabold text-navy-deep">{me.name}</div>
              <div className="text-[10px] font-bold text-mist">{ROLE_LABELS[me.role]}</div>
            </div>}
            <button onClick={signOut} title="خروج" aria-label="خروج"
              className="grid size-8 place-items-center rounded-full text-mist transition hover:bg-rose-soft/10 hover:text-rose-soft">
              <LogOut size={15} />
            </button>
          </div>
          {!collapsed && <p className="px-1 text-center text-[9.5px] font-bold text-mist/50">
            داده‌های پایپ‌لاین هنوز نمونه است (فاز ۰)
          </p>}
        </div>
      </nav>
    </aside>
  );
}

/* ---------- تاپ‌بار ---------- */
function Topbar() {
  const { view, go } = useApp();
  const can = useCan();
  const titles: Record<ViewId, [string, string]> = {
    dashboard: ["داشبورد", "نمای زنده عملیات تهاتر"],
    calls: ["صف تماس امروز", "پیگیری‌های رسیده و سرنخ‌های تازه"],
    suppliers: ["تأمین‌کننده‌ها", "همهٔ تأمین‌کننده‌ها با تاریخچهٔ تماس"],
    deals: ["توافق‌ها", "توافق‌های ثبت‌شده و دورهٔ تسویه"],
    request: ["درخواست نیاز", "ثبت نیاز تهاتر و پیشنهاد اعتبار"],
    discovery: ["کشف هوشمند", "یافتن و امتیازدهی تأمین‌کننده‌ها"],
    pipeline: ["پایپ‌لاین تماس", "پیگیری تا توافق یا شکست"],
    reports: ["گزارش و کمیسیون", "فاز ۳"],
    settings: ["تنظیمات", "کاربران، نقش‌ها و پیکربندی سیستم"],
  };
  const [t, sub] = titles[view];

  return (
    <header className="sticky top-0 z-50 border-b border-navy/8 bg-ink-2/70 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <span className="lg:hidden"><TriboonMark size={32} /></span>
        <div className="min-w-0">
          <h1 className="truncate text-[15px] font-black text-navy-deep sm:text-base">{t}</h1>
          <p className="hidden truncate text-[10.5px] font-bold text-mist sm:block">{sub}</p>
        </div>
        <div className="ms-auto flex items-center gap-2">
          <div className="hidden md:block"><Finder /></div>
          <ThemeToggle />
          <NotifBell />
          <span className="lg:hidden"><UserMenu /></span>
          {view !== "request" && can("requests.create") && (
            <span className="hidden sm:inline-flex">
              <button onClick={() => go("request")} className="btn-triboon px-4 py-2 text-[12px]">
                <SquarePen size={14} /> ثبت نیاز جدید
              </button>
            </span>
          )}
        </div>
      </div>
      <div className="px-4 pb-2 md:hidden"><Finder /></div>
    </header>
  );
}

/* ---------- منوی کاربر (موبایل) ---------- */
function UserMenu() {
  const me = useMe();
  const can = useCan();
  const { go } = useApp();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label="حساب کاربری" className="grid place-items-center rounded-full">
        <Avatar name={me.name} color="#c8193f" size={36} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }}
            className="glass-strong absolute left-0 top-full z-50 mt-2 w-[220px] overflow-hidden rounded-2xl p-1.5">
            <div className="px-3 pb-2 pt-2 leading-tight">
              <div className="truncate text-[12px] font-extrabold text-navy-deep">{me.name}</div>
              <div className="text-[10px] font-bold text-mist">{ROLE_LABELS[me.role]}</div>
            </div>
            {can("settings.view") && (
              <button onClick={() => { go("settings"); setOpen(false); }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start text-[12px] font-bold text-navy transition hover:bg-surface/70">
                <Settings size={15} /> تنظیمات
              </button>
            )}
            <button onClick={signOut}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start text-[12px] font-bold text-rose-soft transition hover:bg-rose-soft/10">
              <LogOut size={15} /> خروج
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------- جست‌وجوی سراسری ---------- */
function Finder() {
  const { requests, deals, setActiveRequest, go, setOpenDeal } = useApp();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const res = useMemo(() => {
    const query = q.trim();
    if (query.length < 2) return null;
    const rq = requests.filter((r) => (r.title + r.code).includes(query)).slice(0, 3);
    const dl = deals.filter((d) => companyById(d.companyId).name.includes(query) || companyById(d.companyId).goods.includes(query)).slice(0, 4);
    return { rq, dl };
  }, [q, requests, deals]);

  return (
    <div ref={box} className="relative w-full md:w-72">
      <Search size={15} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
      <input
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder="جست‌وجو در درخواست‌ها و کارت‌ها…"
        className="field rounded-full! py-2! pr-10! text-[12px]"
      />
      <AnimatePresence>
        {open && res && (
          <motion.div
            initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}
            className="glass-strong absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-2xl p-1.5"
          >
            {res.rq.length === 0 && res.dl.length === 0 && (
              <p className="px-3 py-4 text-center text-[11px] font-bold text-mist">موردی یافت نشد</p>
            )}
            {res.rq.length > 0 && <p className="px-3 pb-1 pt-2 text-[9.5px] font-black tracking-wide text-mist/70">درخواست‌های نیاز</p>}
            {res.rq.map((r) => (
              <button key={r.id} onClick={() => { setActiveRequest(r.id); go("discovery"); setOpen(false); setQ(""); }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start transition hover:bg-surface/70">
                <Inbox size={14} className="shrink-0 text-mint" />
                <span className="flex-1 truncate text-[12px] font-bold text-navy">{r.title}</span>
                <span className="ltr text-[9.5px] font-black text-mist/70">{r.code}</span>
              </button>
            ))}
            {res.dl.length > 0 && <p className="px-3 pb-1 pt-2 text-[9.5px] font-black tracking-wide text-mist/70">کارت‌های پایپ‌لاین</p>}
            {res.dl.map((d) => (
              <button key={d.id} onClick={() => { go("pipeline"); setOpenDeal(d.id); setOpen(false); setQ(""); }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start transition hover:bg-surface/70">
                <Building2 size={14} className="shrink-0 text-vio" />
                <span className="flex-1 truncate text-[12px] font-bold text-navy">{companyById(d.companyId).name}</span>
                <span className="text-[10px] font-black text-mist">{faNum(d.score)}٪</span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------- زنگ اعلان‌ها ---------- */
function NotifBell() {
  const { deals, go, setOpenDeal, ownerById } = useApp();
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<Set<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const items = useMemo(() => {
    const out: { id: string; icon: ReactNode; text: string; sub: string; tone: string; onClick: () => void }[] = [];
    for (const d of deals) {
      const tone = followUpTone(d.nextFollowUp);
      const c = companyById(d.companyId);
      if (tone === "overdue" && d.stage !== "won" && d.stage !== "lost")
        out.push({ id: "ov-" + d.id, icon: <PhoneCall size={14} />, text: `پیگیری عقب‌افتاده: ${c.name}`, sub: relDay(d.nextFollowUp) ?? "", tone: "text-rose-soft bg-rose-soft/10", onClick: () => { go("pipeline"); setOpenDeal(d.id); } });
      else if (tone === "today" && d.stage !== "won" && d.stage !== "lost")
        out.push({ id: "td-" + d.id, icon: <Clock size={14} />, text: `تماس امروز: ${c.name}`, sub: ownerById(d.owner).name, tone: "text-gold-deep bg-gold/15", onClick: () => { go("pipeline"); setOpenDeal(d.id); } });
    }
    const lastWon = deals.filter((d) => d.stage === "won").slice(0, 1)[0];
    if (lastWon)
      out.push({ id: "wn-" + lastWon.id, icon: <Trophy size={14} />, text: `توافق ثبت شد: ${companyById(lastWon.companyId).name}`, sub: "به داشبورد KPI اضافه شد", tone: "text-growth-deep bg-growth/10", onClick: () => go("dashboard") });
    return out.slice(0, 6);
  }, [deals, go, setOpenDeal, ownerById]);

  const unread = items.filter((i) => !read.has(i.id)).length;

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => { setOpen((o) => !o); setRead(new Set(items.map((i) => i.id))); }}
        className="relative grid size-9.5 place-items-center rounded-full border border-navy/10 bg-panel/80 text-navy transition hover:border-mint/40 hover:text-mint-deep"
        aria-label="اعلان‌ها"
      >
        <Bell size={16} />
        {unread > 0 && (
          <span className="absolute -left-0.5 -top-0.5 grid size-4.5 place-items-center rounded-full bg-mint text-[9px] font-black text-white shadow">
            {faNum(unread)}
          </span>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }}
            className="glass-strong absolute left-0 top-full z-50 mt-2 w-[300px] overflow-hidden rounded-2xl p-1.5">
            <p className="px-3 pb-1 pt-2 text-[10px] font-black text-mist">اعلان‌های عملیاتی</p>
            {items.map((i) => (
              <button key={i.id} onClick={() => { i.onClick(); setOpen(false); }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start transition hover:bg-surface/70">
                <span className={`grid size-7 shrink-0 place-items-center rounded-full ${i.tone}`}>{i.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-extrabold text-navy-deep">{i.text}</span>
                  <span className="block text-[10px] font-bold text-mist">{i.sub}</span>
                </span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------- تب‌بار موبایل ---------- */
function MobileTabBar() {
  const { view, go, deals } = useApp();
  // در تب‌بار موبایل جا برای همه نیست؛ کشف و گزارش از منوی دیگر/دسکتاپ در دسترس‌اند
  const nav = useNav().filter((i) => !["discovery", "reports"].includes(i.id));
  const today = deals.filter((d) => followUpTone(d.nextFollowUp) === "today" && !["won", "lost"].includes(d.stage)).length;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-navy/8 bg-panel/90 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] lg:hidden">
      <div className="mx-auto grid max-w-md" style={{ gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))` }}>
        {nav.map((item) => {
          const is = view === item.id;
          const Icon = item.icon;
          return (
            <button key={item.id} onClick={() => go(item.id)} className="relative flex flex-col items-center gap-1 py-2.5">
              {is && <motion.span layoutId="tab-ind" className="absolute top-0 h-0.5 w-8 rounded-full bg-mint" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <span className="relative">
                <Icon size={19} strokeWidth={is ? 2.4 : 2} className={is ? "text-mint" : item.locked ? "text-mist/50" : "text-mist"} />
                {item.id === "pipeline" && today > 0 && (
                  <span className="absolute -left-1.5 -top-1 size-3 rounded-full border-2 border-white bg-mint" />
                )}
              </span>
              <span className={`text-[9px] font-extrabold ${is ? "text-mint-deep" : "text-mist"}`}>
                {item.locked ? "گزارش" : item.id === "calls" ? "تماس" : item.label.split(" ")[0]}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
