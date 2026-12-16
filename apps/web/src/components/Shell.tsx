import { useEffect, useRef, useState, type FocusEvent, type MouseEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  PanelRightClose, PanelRightOpen, LayoutDashboard, Radar, SquareKanban, BarChart3, Bell, Search, Handshake, PhoneCall, Clock,
  Building2, Inbox, Settings, LogOut, Factory, Camera, Scale, ClipboardList, Plus, Ellipsis, Contact,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  homePath, REQUEST_STATUS_LABELS, ROLE_LABELS, faNum, fmtFollowUp, followUpTone,
  type PendingDealDto, type Permission, type QueueDto, type RequestCountsDto, type RequestItemDto, type SupplierListDto,
} from "@triboon/shared";
import { api } from "../lib/api";
import { useApp, useDetailTitle, VIEW_PATHS, type ViewId } from "../lib/store";
import { useCan, useLogout, useMe } from "../lib/auth";
import { ProfileModal } from "./ProfileModal";
import { Avatar, GlobalTips, Modal, ThemeToggle, Toasts, TriboonLockup, TriboonMark } from "./ui";

interface Page { label: string; short?: string; sub: string; icon: typeof Radar; perm: Permission }

/** نام هر صفحه یک‌جا: منو، نوار پایین موبایل، عنوان نوار بالا و عنوان تب مرورگر همه از همین می‌خوانند. */
const PAGES: Record<ViewId, Page> = {
  dashboard: { label: "داشبورد", sub: "نمای زندهٔ عملیات تهاتر", icon: LayoutDashboard, perm: "dashboard.view" },
  calls: { label: "صف تماس امروز", short: "صف تماس", sub: "پیگیری‌های رسیده و سرنخ‌های تازه", icon: PhoneCall, perm: "pipeline.work" },
  request: { label: "مدیریت نیازها", sub: "ثبت نیاز تهاتر و پیگیری وضعیت هر نیاز", icon: ClipboardList, perm: "requests.create" },
  discovery: { label: "کشف تأمین‌کننده", short: "کشف", sub: "یافتن و امتیازدهی تأمین‌کننده برای هر نیاز", icon: Radar, perm: "pipeline.work" },
  pipeline: { label: "پایپ‌لاین", sub: "پیگیری سرنخ‌ها از اولین تماس تا توافق", icon: SquareKanban, perm: "pipeline.work" },
  suppliers: { label: "تأمین‌کننده‌ها", short: "تأمین‌کننده", sub: "همهٔ تأمین‌کننده‌ها با تاریخچهٔ تماس", icon: Factory, perm: "pipeline.work" },
  contacts: { label: "مخاطب‌ها", short: "مخاطب", sub: "همهٔ شخص‌های تأمین‌کننده‌ها با شماره و تاریخچهٔ تماس", icon: Contact, perm: "suppliers.contacts.view" },
  deals: { label: "توافق‌ها", sub: "توافق‌های ثبت‌شده و دورهٔ تسویه", icon: Handshake, perm: "deals.view" },
  accounts: { label: "حساب‌ها", sub: "اعتبار دریافتی و اعطایی و تراز با هر طرف‌حساب", icon: Scale, perm: "accounts.view" },
  reports: { label: "گزارش و کمیسیون", short: "گزارش", sub: "عملکرد تیم، تسویهٔ ماهانه و کمیسیون توافق‌ها", icon: BarChart3, perm: "commissions.view" },
  settings: { label: "تنظیمات", sub: "کاربران، فهرست‌ها، قواعد و پیکربندی سیستم", icon: Settings, perm: "mcp.use" },
};

/** منو به ترتیب جریان کار: کار امروز ← از نیاز تا سرنخ ← توافق، حساب و تسویه. تنظیمات پایین منو می‌ماند. */
const GROUPS: { label: string; items: ViewId[] }[] = [
  { label: "کار امروز", items: ["dashboard", "calls"] },
  { label: "فروش و تأمین", items: ["request", "pipeline", "suppliers"] },
  { label: "توافق و مالی", items: ["deals", "accounts", "reports"] },
];
/** نوار پایین موبایل: چهار صفحهٔ پرکاربرد هر نقش؛ بقیه در «بیشتر». */
const MOBILE_ORDER: ViewId[] = ["dashboard", "calls", "pipeline", "request", "deals", "accounts", "reports", "suppliers"];

/** نمای جاری؛ برای آدرس ناشناخته null تا منو چیزی را فعال نشان ندهد و عنوان «پیدا نشد» شود. */
function useCurrentView(): ViewId | null {
  const { view } = useApp();
  const { pathname } = useLocation();
  const base = VIEW_PATHS[view];
  return (base === "/" ? pathname === "/" : pathname === base || pathname.startsWith(`${base}/`)) ? view : null;
}

function useNavGroups() {
  const can = useCan();
  return GROUPS.map((g) => ({ ...g, items: g.items.filter((id) => can(PAGES[id].perm)) })).filter((g) => g.items.length > 0);
}

function useSignOut() {
  const logout = useLogout();
  const navigate = useNavigate();
  return () => logout.mutate(undefined, { onSettled: () => navigate("/login", { replace: true }) });
}

/** صف پیگیری‌ها؛ زنگ، نشان منو و عنوان تب همه از همین یک درخواست (هر ۳۰ ثانیه) می‌خوانند. */
function useDueQueue() {
  const can = useCan();
  return useQuery({ queryKey: ["calls", "queue", "bell"], queryFn: () => api<QueueDto>("/calls/queue"), enabled: can("pipeline.work"), refetchInterval: 30_000 });
}

/** نیازهای اساین‌شده به من (زنگ و بخش «نیازهای من» منو مشترک‌اند). */
function useMyRequests() {
  const can = useCan();
  return useQuery({ queryKey: ["requests", "list", "bell-assigned"], queryFn: () => api<RequestItemDto[]>("/requests?assignee=me"), enabled: can("pipeline.work"), refetchInterval: 120_000 });
}

type Tone = "rose" | "mint" | "gold" | "mist";
interface Badge { n: number; tone: Tone; label: string }
const BADGE_TONE: Record<Tone, string> = {
  rose: "bg-rose-soft text-white",
  mint: "bg-mint text-white",
  gold: "bg-gold/15 text-gold-deep",
  mist: "bg-surface text-navy",
};

/** نشان «کار منتظر» هر صفحه (نه شمار کل): پیگیری‌های رسیده، نیازهای بدون مسئول یا سپرده به من. */
function useBadges(): Partial<Record<ViewId, Badge>> {
  const can = useCan();
  const queue = useDueQueue();
  const counts = useQuery({ queryKey: ["requests", "counts"], queryFn: () => api<RequestCountsDto>("/requests/counts"), enabled: can("pipeline.work"), refetchInterval: 120_000 });
  const pendingDeals = useQuery({ queryKey: ["deals", "pending"], queryFn: () => api<PendingDealDto[]>("/deals/pending"), enabled: can("deals.view"), refetchInterval: 60_000 });
  const out: Partial<Record<ViewId, Badge>> = {};
  const due = queue.data?.due ?? [];
  if (due.length) {
    const late = due.some((d) => followUpTone(d.nextFollowUpAt ? new Date(d.nextFollowUpAt) : null) === "overdue");
    out.calls = { n: due.length, tone: late ? "rose" : "mint", label: `${faNum(due.length)} پیگیری رسیده${late ? "، بعضی عقب‌افتاده" : ""}` };
  }
  const c = counts.data;
  if (c && can("requests.assign") && c.unassigned) out.request = { n: c.unassigned, tone: "gold", label: `${faNum(c.unassigned)} نیاز باز بدون مسئول` };
  else if (c && !can("requests.assign") && c.mine) out.request = { n: c.mine, tone: "mist", label: `${faNum(c.mine)} نیاز باز به شما سپرده شده` };
  if (pendingDeals.data?.length) {
    out.deals = { n: pendingDeals.data.length, tone: "gold", label: `${faNum(pendingDeals.data.length)} توافق در انتظار ثبت جزئیات` };
  }
  return out;
}

function BadgePill({ b, dot = false }: { b: Badge; dot?: boolean }) {
  const n = dot && b.n > 99 ? "۹۹+" : faNum(Math.min(b.n, 999));
  return (
    <span title={b.label} className={`rounded-full font-black tabular-nums ${BADGE_TONE[b.tone]} ${dot
      ? "absolute -left-3.5 -top-2.5 grid h-[18px] min-w-[18px] place-items-center px-1 text-[9.5px] leading-none ring-2 ring-panel"
      : "ms-auto shrink-0 px-2 py-0.5 text-[10.5px]"}`}>
      {n}<span className="sr-only"> — {b.label}</span>
    </span>
  );
}

function HomeLink({ children, className }: { children: ReactNode; className?: string }) {
  const me = useMe();
  return <Link to={homePath(me.role)} aria-label="تریبون — صفحهٔ اصلی" className={className}>{children}</Link>;
}

const COLLAPSE_KEY = "tb_sidebar_collapsed";
/** عرض منوی آیکونی؛ با `lg:pr-[…]` و موقعیت tooltip هم‌خوان باشد. */
const SIDEBAR_COLLAPSED_PX = 68;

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

/** عنوان تب مرورگر: «(۳) نام صفحه یا موجودیت · تریبون» — عدد = پیگیری‌های رسیده. */
function useDocumentTitle() {
  const view = useCurrentView();
  const detail = useDetailTitle();
  const due = useDueQueue().data?.due.length ?? 0;
  useEffect(() => {
    document.title = `${due ? `(${faNum(due)}) ` : ""}${detail ?? (view ? PAGES[view].label : "صفحه پیدا نشد")} · تریبون`;
  }, [view, detail, due]);
}

export function Shell({ children }: { children: ReactNode }) {
  const [collapsed, toggle] = useCollapsed();
  const { pathname } = useLocation();
  useDocumentTitle();
  // با تغییر صفحه، ناحیهٔ اسکرول به بالا برگردد (در دسکتاپ خود محتوا اسکرول می‌شود نه کل صفحه)
  useEffect(() => { document.getElementById("app-scroll")?.scrollTo({ top: 0 }); }, [pathname]);
  return (
    <div className="relative min-h-dvh">
      <a href="#main" className="sr-only z-[100] rounded-full bg-mint px-4 py-2 text-[12px] font-extrabold text-white focus:not-sr-only focus:fixed focus:right-4 focus:top-3">پرش به محتوا</a>
      {/* پس‌زمینه محیطی */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute inset-0 bg-grid [mask-image:radial-gradient(ellipse_75%_65%_at_50%_0%,black,transparent)]" />
        <div className="absolute -top-32 left-1/4 h-96 w-96 rounded-full bg-mint/[0.06] blur-3xl" />
        <div className="absolute bottom-0 right-0 h-80 w-80 rounded-full bg-surface/80 blur-3xl" />
        <div className="absolute top-1/3 -left-20 h-72 w-72 rounded-full bg-vio/[0.05] blur-3xl" />
      </div>
      <div className="noise" />
      <Sidebar collapsed={collapsed} onToggle={toggle} />
      <div id="app-scroll" className={`flex min-h-dvh flex-col transition-[padding] duration-300 lg:h-dvh lg:overflow-y-auto lg:overflow-x-hidden ${collapsed ? "lg:pr-[68px]" : "lg:pr-[216px]"}`}>
        <Topbar />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-28 pt-5 outline-none sm:px-6 lg:pb-12 lg:ps-[26px] lg:pe-8">
          {children}
        </main>
      </div>
      <MobileTabBar />
      <Toasts />
      <GlobalTips />
    </div>
  );
}

/* ---------- سایدبار دسکتاپ ---------- */
type TipProps = (text: string) => Partial<{
  onMouseEnter: (e: MouseEvent<HTMLElement>) => void; onMouseLeave: () => void;
  onFocus: (e: FocusEvent<HTMLElement>) => void; onBlur: () => void;
}>;

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const view = useCurrentView();
  const can = useCan();
  const groups = useNavGroups();
  const badges = useBadges();
  // در حالت جمع‌شده نام آیتم کنارش نشان داده می‌شود (title مرورگر دیر و کوچک است)
  const [tip, setTip] = useState<{ text: string; y: number } | null>(null);
  const show = (text: string, el: HTMLElement) => { const r = el.getBoundingClientRect(); setTip({ text, y: r.top + r.height / 2 }); };
  const tipProps: TipProps = (text) => collapsed ? {
    onMouseEnter: (e) => show(text, e.currentTarget), onMouseLeave: () => setTip(null),
    onFocus: (e) => show(text, e.currentTarget), onBlur: () => setTip(null),
  } : {};
  useEffect(() => setTip(null), [collapsed, view]);

  return (
    <aside aria-label="منوی کناری" className={`fixed inset-y-0 right-0 z-40 hidden flex-col border-l border-navy/8 bg-panel/80 backdrop-blur-xl transition-[width] duration-300 lg:flex ${collapsed ? "w-[68px]" : "w-[216px]"}`}>
      <div className={`flex shrink-0 items-center pt-5 [@media(max-height:760px)]:pt-3 ${collapsed ? "flex-col gap-2 px-1.5 pb-2.5 [@media(max-height:760px)]:pt-2" : "justify-between px-5 pb-4 [@media(max-height:760px)]:pb-2.5"}`}>
        <HomeLink className="rounded-xl">{collapsed ? <TriboonMark size={32} /> : <TriboonLockup />}</HomeLink>
        <button onClick={onToggle} title={collapsed ? "باز کردن منو" : "جمع کردن منو"} aria-label={collapsed ? "باز کردن منو" : "جمع کردن منو"} aria-expanded={!collapsed}
          className="grid size-8 shrink-0 place-items-center rounded-full text-mist transition hover:bg-surface/70 hover:text-navy">
          {collapsed ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
        </button>
      </div>

      <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3 [scrollbar-width:thin] ${collapsed ? "px-1.5" : "px-3"}`}>
        <nav aria-label="منوی اصلی">
          {groups.map((g) => (
            <div key={g.label} className="pt-3 [@media(max-height:760px)]:pt-1.5">
              {/* با یک گروه (مثلاً شرکت گروه که فقط «نیازها» دارد) عنوان گروه لازم نیست */}
              {groups.length > 1 && (collapsed
                ? <span aria-hidden className="mx-auto mb-2 block h-px w-6 bg-navy/10" />
                : <p className="px-3 pb-1.5 text-[10.5px] font-extrabold text-mist">{g.label}</p>)}
              <ul className="space-y-0.5">
                {g.items.map((id) => (
                  <li key={id}><NavRow id={id} active={view === id || (id === "suppliers" && view === "contacts")} collapsed={collapsed} badge={badges[id]} tip={tipProps} /></li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        {!collapsed && can("pipeline.work") && <MyRequests />}
      </div>

      <div className={`shrink-0 space-y-2 border-t border-navy/8 pb-3 pt-2 ${collapsed ? "px-1.5" : "px-3"}`}>
        {can(PAGES.settings.perm) && <NavRow id="settings" active={view === "settings"} collapsed={collapsed} tip={tipProps} />}
        <UserCard collapsed={collapsed} />
      </div>

      {collapsed && tip && (
        <span role="tooltip" style={{ top: tip.y, right: SIDEBAR_COLLAPSED_PX + 8 }}
          className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-xl popover px-3 py-1.5 text-[11.5px] font-bold text-navy">
          {tip.text}
        </span>
      )}
    </aside>
  );
}

function NavRow({ id, active, collapsed, badge, tip }: { id: ViewId; active: boolean; collapsed: boolean; badge?: Badge; tip: TipProps }) {
  const p = PAGES[id];
  const Icon = p.icon;
  return (
    <Link to={VIEW_PATHS[id]} aria-current={active ? "page" : undefined} aria-label={collapsed ? p.label : undefined}
      {...tip(badge ? `${p.label} · ${badge.label}` : p.label)}
      className={`group relative flex items-center rounded-xl text-[13px] font-bold transition-colors duration-200 ${collapsed ? "justify-center px-0 py-1.5 [@media(max-height:760px)]:py-1" : "gap-3 px-3 py-2 [@media(max-height:760px)]:py-1.5"} ${
        active ? "bg-mint/10 text-mint-deep" : "text-navy/85 hover:bg-surface/70 hover:text-navy-deep"
      }`}>
      {active && <motion.span layoutId="nav-ind" className="absolute inset-y-1.5 right-0 w-[3.5px] rounded-full bg-mint" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
      <span className="relative grid shrink-0 place-items-center">
        <Icon size={18} strokeWidth={active ? 2.4 : 2} className={active ? "text-mint" : "text-mist transition-colors group-hover:text-navy"} />
        {collapsed && badge && <BadgePill b={badge} dot />}
      </span>
      {!collapsed && <span className="min-w-0 flex-1 truncate">{p.label}</span>}
      {!collapsed && badge && <BadgePill b={badge} />}
    </Link>
  );
}

/** دسترسی سریع به نیازهای باز سپرده به من (مثل «پروژه‌های من» در ابزارهای کار تیمی). */
function MyRequests() {
  const { pathname } = useLocation();
  const mine = useMyRequests();
  const open = (mine.data ?? []).filter((r) => r.status === "open" || r.status === "in_progress")
    .sort((a, b) => (b.assignedAt ?? "").localeCompare(a.assignedAt ?? ""));
  if (!open.length) return null;
  const shown = open.slice(0, 5);
  return (
    <section aria-labelledby="nav-my-requests" className="pt-4">
      <div className="flex items-center px-3 pb-1.5">
        <p id="nav-my-requests" className="text-[10.5px] font-extrabold text-mist">نیازهای من</p>
        <Link to="/request?assignee=me" className="ms-auto rounded text-[10.5px] font-extrabold text-mint-deep hover:underline">
          {open.length > shown.length ? `همه (${faNum(open.length)})` : "همه"}
        </Link>
      </div>
      <ul className="space-y-0.5">
        {shown.map((r) => {
          const active = pathname === `/request/${r.id}`;
          return (
            <li key={r.id}>
              <Link to={`/request/${r.id}`} aria-current={active ? "page" : undefined} title={`${r.title} (${REQUEST_STATUS_LABELS[r.status]})`}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-[12px] font-bold transition-colors ${active ? "bg-mint/10 text-mint-deep" : "text-navy/85 hover:bg-surface/70 hover:text-navy-deep"}`}>
                <span aria-hidden className={`size-2 shrink-0 rounded-full ${r.status === "open" ? "bg-gold" : "bg-vio"}`} />
                <span className="min-w-0 flex-1 truncate">{r.title}</span>
                {r.leads.active > 0 && <span className="shrink-0 text-[10px] font-black text-mist tabular-nums" title={`${faNum(r.leads.active)} سرنخ باز`}>{faNum(r.leads.active)}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function UserCard({ collapsed }: { collapsed: boolean }) {
  const me = useMe();
  const signOut = useSignOut();
  const [profile, setProfile] = useState(false);
  return (
    <div className={`flex items-center rounded-2xl border border-navy/8 bg-panel ${collapsed ? "flex-col gap-1 px-0.5 py-1.5" : "gap-2 px-2 py-2"}`}>
      <button type="button" onClick={() => setProfile(true)} title="پروفایل و عکس من" aria-label={collapsed ? `${me.name} — پروفایل و عکس من` : undefined}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-0.5 text-start transition hover:bg-surface/60">
        <span className="relative shrink-0">
          <Avatar name={me.name} color="#c8193f" size={collapsed ? 30 : 34} />
          <span aria-hidden className="absolute -bottom-0.5 -left-0.5 size-2.5 rounded-full border-2 border-panel bg-growth" />
        </span>
        {!collapsed && (
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-[12px] font-extrabold text-navy-deep">{me.name}</span>
            <span className="block text-[10.5px] font-bold text-mist">{ROLE_LABELS[me.role]}</span>
          </span>
        )}
      </button>
      <button onClick={signOut} title="خروج" aria-label="خروج"
        className="grid size-8 shrink-0 place-items-center rounded-full text-mist transition hover:bg-rose-soft/10 hover:text-rose-soft">
        <LogOut size={15} />
      </button>
      <ProfileModal open={profile} onClose={() => setProfile(false)} />
    </div>
  );
}

/* ---------- تاپ‌بار ---------- */
function Topbar() {
  const view = useCurrentView();
  const can = useCan();
  const p = view ? PAGES[view] : { label: "صفحه پیدا نشد", sub: "آدرس واردشده در پنل وجود ندارد" };
  return (
    <header className="sticky top-0 z-50 border-b border-navy/8 bg-ink-2/70 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-4 py-3 sm:px-6 md:grid md:grid-cols-[1fr_auto_1fr] lg:ps-[26px] lg:pe-8">
        <div className="flex min-w-0 items-center gap-3">
          <HomeLink className="shrink-0 rounded-xl lg:hidden"><TriboonMark size={32} /></HomeLink>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-black text-navy-deep sm:text-base">{p.label}</h1>
            <p className="hidden truncate text-[10.5px] font-bold text-mist sm:block">{p.sub}</p>
          </div>
        </div>
        <div className="hidden justify-self-center md:block"><Finder shortcut /></div>
        <div className="ms-auto flex shrink-0 items-center justify-end gap-2 md:ms-0">
          <ThemeToggle />
          <NotifBell />
          <span className="lg:hidden"><UserMenu /></span>
          {/* در دسکتاپ این دکمه بالای منوی کناری است */}
          {view !== "request" && can("requests.create") && (
            <span className="hidden sm:inline-flex lg:hidden">
              <Link to="/request#new" className="btn-triboon whitespace-nowrap px-4 py-2 text-[12px]"><Plus size={14} strokeWidth={2.6} /> ثبت نیاز جدید</Link>
            </span>
          )}
        </div>
      </div>
      <div className="px-4 pb-2 md:hidden"><Finder /></div>
    </header>
  );
}

/* ---------- منوی کاربر (موبایل و تبلت) ---------- */
function UserMenu() {
  const me = useMe();
  const can = useCan();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: globalThis.MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const item = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start text-[12px] font-bold text-navy transition hover:bg-surface/70";
  return (
    <div ref={box} className="relative">
      <ProfileModal open={profile} onClose={() => setProfile(false)} />
      <button onClick={() => setOpen((o) => !o)} aria-label="حساب کاربری" aria-haspopup="menu" aria-expanded={open} className="grid place-items-center rounded-full">
        <Avatar name={me.name} color="#c8193f" size={36} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }}
            className="glass-strong absolute left-0 top-full z-50 mt-2 w-[220px] overflow-hidden rounded-2xl p-1.5">
            <div className="px-3 pb-2 pt-2 leading-tight">
              <div className="truncate text-[12px] font-extrabold text-navy-deep">{me.name}</div>
              <div className="text-[10.5px] font-bold text-mist">{ROLE_LABELS[me.role]}</div>
            </div>
            <button role="menuitem" onClick={() => { setProfile(true); setOpen(false); }} className={item}><Camera size={15} /> پروفایل و عکس من</button>
            {can(PAGES.settings.perm) && <Link role="menuitem" to="/settings" onClick={() => setOpen(false)} className={item}><Settings size={15} /> تنظیمات</Link>}
            <button role="menuitem" onClick={signOut} className={`${item} text-rose-soft hover:bg-rose-soft/10`}><LogOut size={15} /> خروج</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------- جست‌وجوی سراسری (Ctrl/⌘+K یا «/») ---------- */
interface Hit { key: string; to: string; kind: "request" | "supplier"; title: string; meta: string | null }

function Finder({ shortcut = false }: { shortcut?: boolean }) {
  const navigate = useNavigate();
  const can = useCan();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => {
    const h = (e: globalThis.MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  useEffect(() => {
    if (!shortcut) return;
    const h = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && !!e.target.closest("input, textarea, select, [contenteditable='true']");
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); input.current?.focus({ preventScroll: true }); input.current?.select(); setOpen(true); }
      else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); input.current?.focus({ preventScroll: true }); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [shortcut]);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => setActive(0), [term]);

  const enabled = term.length >= 2;
  const reqs = useQuery({ queryKey: ["requests", "find", term], queryFn: () => api<RequestItemDto[]>(`/requests?q=${encodeURIComponent(term)}&limit=4`), enabled });
  const sups = useQuery({ queryKey: ["suppliers", "find", term], queryFn: () => api<SupplierListDto>(`/suppliers?q=${encodeURIComponent(term)}`), enabled: enabled && can("pipeline.work") });
  const hits: Hit[] = [
    ...(reqs.data ?? []).slice(0, 4).map((r): Hit => ({ key: `r${r.id}`, to: `/request/${r.id}`, kind: "request", title: r.title, meta: r.organization ?? null })),
    ...(sups.data?.items ?? []).slice(0, 5).map((s): Hit => ({ key: `s${s.id}`, to: `/suppliers/${s.id}`, kind: "supplier", title: s.name, meta: s.domain && s.domain !== s.name ? s.domain : null })),
  ];
  const loading = enabled && (reqs.isFetching || sups.isFetching) && hits.length === 0;
  const done = (to: string) => { navigate(to); setOpen(false); setQ(""); input.current?.blur(); };
  const visible = open && enabled;

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(hits.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter" && visible && hits[active]) { e.preventDefault(); done(hits[active].to); }
    else if (e.key === "Escape") { e.preventDefault(); if (open && q) setOpen(false); else { setQ(""); input.current?.blur(); } }
  };

  const section = (kind: Hit["kind"], label: string) => {
    const list = hits.filter((h) => h.kind === kind);
    if (!list.length) return null;
    return (
      <>
        <p className="px-3 pb-1 pt-2 text-[10px] font-black text-mist">{label}</p>
        {list.map((h) => {
          const i = hits.indexOf(h);
          return (
            <button key={h.key} id={`finder-${h.key}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => done(h.to)}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start transition ${i === active ? "bg-surface/80" : ""}`}>
              {kind === "request" ? <Inbox size={14} className="shrink-0 text-mint" /> : <Building2 size={14} className="shrink-0 text-vio" />}
              <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-navy" dir="auto">{h.title}</span>
              {h.meta && <span className="ltr shrink-0 text-[10px] font-bold text-mist">{h.meta}</span>}
            </button>
          );
        })}
      </>
    );
  };

  return (
    <div ref={box} className="relative w-full md:w-72">
      <Search size={15} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist" />
      <input ref={input} onMouseDown={e => {
        if (e.button === 0 && document.activeElement !== e.currentTarget) {
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
        }
      }} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
        role="combobox" aria-expanded={visible} aria-controls="finder-results" aria-autocomplete="list" aria-label="جست‌وجوی نیاز یا تأمین‌کننده"
        aria-activedescendant={visible && hits[active] ? `finder-${hits[active].key}` : undefined}
        placeholder={can("pipeline.work") ? "جست‌وجوی نیاز یا تأمین‌کننده…" : "جست‌وجوی نیاز…"} className={`field rounded-full! py-2! pr-10! text-[12px] ${shortcut ? "pl-14!" : ""}`} />
      {shortcut && !q && (
        <kbd className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 rounded-md border border-navy/12 bg-surface/60 px-1.5 py-0.5 font-sans text-[10px] font-bold text-mist" dir="ltr">
          {mac ? "⌘K" : "Ctrl K"}
        </kbd>
      )}
      <AnimatePresence>
        {visible && (
          <motion.div id="finder-results" role="listbox" aria-label="نتیجه‌های جست‌وجو" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}
            className="glass-strong absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-2xl p-1.5">
            {loading && <p className="px-3 py-4 text-center text-[11px] font-bold text-mist">در حال جست‌وجو…</p>}
            {!loading && hits.length === 0 && <p className="px-3 py-4 text-center text-[11px] font-bold text-mist">موردی برای «{term}» یافت نشد</p>}
            {section("request", "نیازها")}
            {section("supplier", "تأمین‌کننده‌ها")}
            {hits.length > 0 && <p className="px-3 pb-1 pt-2 text-[10px] font-bold text-mist">با ↑ ↓ جابه‌جا شوید و Enter را بزنید</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------- زنگ اعلان‌ها: پیگیری‌های سررسیده از صف تماس ---------- */
function NotifBell() {
  const me = useMe();
  const { setOpenLead, toast } = useApp();
  const can = useCan();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const queue = useDueQueue();
  // نیازهایی که اخیراً به من اساین شده و هنوز دیده نشده‌اند (شناسه‌های دیده‌شده در مرورگر می‌ماند)
  const assigned = useMyRequests();
  const [seenIds, setSeenIds] = useState<number[]>(() => { try { return JSON.parse(localStorage.getItem("tb_seen_assign") ?? "[]"); } catch { return []; } });
  const fresh = (assigned.data ?? []).filter((r) => r.assignedAt && r.assignedById !== me.id && Date.now() - new Date(r.assignedAt).getTime() < 3 * 86400_000 && !seenIds.includes(r.id));

  useEffect(() => {
    const h = (e: globalThis.MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const due = queue.data?.due ?? [];
  const items = due.slice(0, 6);
  const later = queue.data?.later ?? [];
  // نشان زنگ = کارهای «الان» که هنوز انجام نشده‌اند (نه پیام خوانده‌نشده)؛ تا کار انجام یا به تعویق نیفتد باقی می‌ماند
  const dueKey = (i: (typeof due)[number]) => `${i.leadId}|${i.nextFollowUpAt ?? ""}`;
  const [seenDue, setSeenDue] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("tb_seen_due") ?? "[]"); } catch { return []; } });
  const unseenDue = due.filter((i) => !seenDue.includes(dueKey(i)));
  /** اعلان‌های تازهٔ اساین‌شده که با بازشدن زنگ «دیده» شدند ولی تا بسته‌شدن پنجره در همان پنجره می‌مانند */
  const [snap, setSnap] = useState<typeof fresh>([]);
  const unread = unseenDue.length + fresh.length;
  /** کارهای منتظر (برای عنوان پنجره)؛ بعد از دیده‌شدن هم باقی می‌مانند تا انجام یا به تعویق بیفتند */
  const pending = due.length + snap.length + fresh.length;
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">(typeof Notification === "undefined" ? "unsupported" : Notification.permission);

  // وقتی پیگیری‌ای «الان» می‌شود (مثلاً یک ساعت گذشته)، اعلان بده؛ اولین بارگذاری فقط مبناست و اعلان نمی‌دهد
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!queue.data) return;
    const ids = new Set(queue.data.due.map((d) => d.leadId));
    if (known.current) {
      for (const it of queue.data.due) {
        if (known.current.has(it.leadId)) continue;
        const text = `${it.supplier.name} — ${it.request.title}`;
        toast(`پیگیری رسید: ${text}`, "brand");
        if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
          try { new Notification("پیگیری رسید", { body: text, tag: it.leadId, lang: "fa", dir: "rtl" }); } catch { /* مرورگر اجازه نداد */ }
        }
      }
    }
    known.current = ids;
  }, [queue.data, toast]);
  if (!can("pipeline.work")) return null;

  return (
    <div ref={box} className="relative">
      <button onClick={() => {
          // با بازکردن زنگ، همهٔ اعلان‌های فعلی «دیده» می‌شوند و نشان صفر می‌شود؛ اعلان تازه دوباره نشان را بالا می‌برد
          if (!open) {
            setSnap(fresh);
            if (fresh.length) { const next = [...new Set([...seenIds, ...fresh.map((r) => r.id)])].slice(-200); setSeenIds(next); try { localStorage.setItem("tb_seen_assign", JSON.stringify(next)); } catch { /* بدون ذخیره‌سازی */ } }
            if (unseenDue.length) { const next = [...new Set([...seenDue, ...due.map(dueKey)])].slice(-300); setSeenDue(next); try { localStorage.setItem("tb_seen_due", JSON.stringify(next)); } catch { /* بدون ذخیره‌سازی */ } }
          }
          setOpen((o) => !o);
        }}
        aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? `اعلان‌ها — ${faNum(unread)} کار منتظر` : "اعلان‌ها"}
        className="relative grid size-9.5 place-items-center rounded-full border border-navy/10 bg-panel/80 text-navy transition hover:border-mint/40 hover:text-mint-deep">
        <Bell size={16} />
        {unread > 0 && <span aria-hidden className="absolute -left-0.5 -top-0.5 grid size-4.5 place-items-center rounded-full bg-mint text-[9px] font-black text-white shadow">{faNum(Math.min(unread, 99))}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }}
            className="popover absolute left-0 top-full z-50 mt-2.5 flex max-h-[min(30rem,calc(100dvh-5rem))] w-[330px] max-w-[calc(100vw-2rem)] origin-top-left flex-col overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-navy/8 px-4 py-3">
              <p className="text-[12.5px] font-black text-navy-deep">اعلان‌ها</p>
              {pending > 0 && <span className="rounded-full bg-mint/12 px-2 py-0.5 text-[10.5px] font-black text-mint-deep">{faNum(pending)} کار منتظر</span>}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            <p className="px-3 pb-1 pt-2 text-[10.5px] font-black text-mist">پیگیری‌های سررسیده</p>
            {[...snap, ...fresh].map((r) => (
              <button key={`as-${r.id}`} onClick={() => { navigate(`/request/${r.id}`); setOpen(false); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start transition hover:bg-mint/8">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-vio/10 text-vio"><Inbox size={14} /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[11.5px] font-extrabold text-navy-deep">نیاز تازه به شما اساین شد</span><span className="block truncate text-[10.5px] font-bold text-mist">{r.title}</span></span>
              </button>
            ))}
            {items.length === 0 && snap.length + fresh.length === 0 && <p className="px-3 py-4 text-center text-[11px] font-bold text-mist">پیگیری سررسیده‌ای نیست</p>}
            {due.length > items.length && <button onClick={() => { navigate("/calls"); setOpen(false); }} className="w-full px-3 py-1.5 text-start text-[10.5px] font-extrabold text-mint-deep hover:underline">+ {faNum(due.length - items.length)} پیگیری دیگر در صف تماس</button>}
            {items.map((i) => {
              const at = i.nextFollowUpAt ? new Date(i.nextFollowUpAt) : null;
              const overdue = followUpTone(at) === "overdue";
              return (
                <button key={i.leadId} onClick={() => { setOpenLead(i.leadId); setOpen(false); }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start transition hover:bg-mint/8">
                  <span className={`grid size-7 shrink-0 place-items-center rounded-full ${overdue ? "bg-rose-soft/10 text-rose-deep" : "bg-gold/15 text-gold-deep"}`}>{overdue ? <PhoneCall size={14} /> : <Clock size={14} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] font-extrabold text-navy-deep" dir="auto">{i.supplier.name}</span>
                    <span className="block truncate text-[10.5px] font-bold text-mist">{fmtFollowUp(at)} · {i.request.title}</span>
                  </span>
                </button>
              );
            })}
            {later.length > 0 && (
              <>
                <p className="px-3 pb-1 pt-3 text-[10.5px] font-black text-mist">امروز، بعداً</p>
                {later.slice(0, 4).map((i) => (
                  <button key={i.leadId} onClick={() => { setOpenLead(i.leadId); setOpen(false); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start transition hover:bg-mint/8">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface text-mist"><Clock size={14} /></span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[11.5px] font-extrabold text-navy-deep" dir="auto">{i.supplier.name}</span><span className="block text-[10.5px] font-bold text-mist">{fmtFollowUp(i.nextFollowUpAt ? new Date(i.nextFollowUpAt) : null)}</span></span>
                  </button>
                ))}
              </>
            )}
            </div>
            {perm === "default" && (
              <button onClick={() => void Notification.requestPermission().then((p) => setPerm(p))} className="border-t border-navy/8 bg-mint/8 px-4 py-2.5 text-start text-[11px] font-extrabold text-mint-deep transition hover:bg-mint/14">
                فعال‌سازی اعلان مرورگر — وقتی در تب دیگری هستید هم خبر می‌دهد
              </button>
            )}
            {perm === "denied" && <p className="border-t border-navy/8 bg-surface/40 px-4 py-2.5 text-[10.5px] font-bold text-mist">اعلان مرورگر مسدود است؛ از تنظیمات سایت در مرورگر بازش کنید.</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------- نوار پایین موبایل: چهار صفحهٔ اصلی + «بیشتر» ---------- */
function MobileTabBar() {
  const view = useCurrentView();
  const can = useCan();
  const badges = useBadges();
  const [more, setMore] = useState(false);
  const primary = MOBILE_ORDER.filter((id) => can(PAGES[id].perm)).slice(0, 4);
  const inMore = !!view && !primary.includes(view);
  const hiddenBadge = Object.entries(badges).some(([id]) => !primary.includes(id as ViewId));
  useEffect(() => setMore(false), [view]);

  return (
    <>
      <nav aria-label="منوی اصلی" className="fixed inset-x-0 bottom-0 z-50 border-t border-navy/8 bg-panel/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        <div className="mx-auto grid max-w-md" style={{ gridTemplateColumns: `repeat(${primary.length + 1}, minmax(0, 1fr))` }}>
          {primary.map((id) => {
            const is = view === id;
            const p = PAGES[id];
            const Icon = p.icon;
            const b = badges[id];
            return (
              <Link key={id} to={VIEW_PATHS[id]} aria-current={is ? "page" : undefined} className="relative flex flex-col items-center gap-1 py-2.5">
                {is && <motion.span layoutId="tab-ind" className="absolute top-0 h-0.5 w-8 rounded-full bg-mint" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                <span className="relative">
                  <Icon size={20} strokeWidth={is ? 2.4 : 2} className={is ? "text-mint" : "text-mist"} />
                  {b && <BadgePill b={b} dot />}
                </span>
                <span className={`text-[10px] font-extrabold ${is ? "text-mint-deep" : "text-mist"}`}>{p.short ?? p.label}</span>
              </Link>
            );
          })}
          <button onClick={() => setMore(true)} aria-haspopup="dialog" aria-expanded={more} className="relative flex flex-col items-center gap-1 py-2.5">
            {inMore && <motion.span layoutId="tab-ind" className="absolute top-0 h-0.5 w-8 rounded-full bg-mint" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
            <span className="relative">
              <Ellipsis size={20} strokeWidth={inMore ? 2.4 : 2} className={inMore ? "text-mint" : "text-mist"} />
              {hiddenBadge && <span aria-hidden className="absolute -left-1 -top-0.5 size-2.5 rounded-full bg-mint ring-2 ring-panel" />}
            </span>
            <span className={`text-[10px] font-extrabold ${inMore ? "text-mint-deep" : "text-mist"}`}>بیشتر</span>
          </button>
        </div>
      </nav>
      <MoreSheet open={more} onClose={() => setMore(false)} badges={badges} />
    </>
  );
}

/** همهٔ بخش‌ها با همان گروه‌بندی منوی دسکتاپ، به‌علاوهٔ پروفایل و خروج. */
function MoreSheet({ open, onClose, badges }: { open: boolean; onClose: () => void; badges: Partial<Record<ViewId, Badge>> }) {
  const view = useCurrentView();
  const can = useCan();
  const me = useMe();
  const groups = useNavGroups();
  const signOut = useSignOut();
  const [profile, setProfile] = useState(false);
  const tile = (id: ViewId) => {
    const p = PAGES[id];
    const Icon = p.icon;
    const b = badges[id];
    const is = view === id;
    return (
      <Link key={id} to={VIEW_PATHS[id]} onClick={onClose} aria-current={is ? "page" : undefined}
        className={`relative flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-3 text-center transition ${is ? "border-mint/40 bg-mint/[0.07]" : "border-navy/10 bg-panel hover:border-mint/30"}`}>
        <span className="relative"><Icon size={20} className={is ? "text-mint" : "text-navy"} />{b && <BadgePill b={b} dot />}</span>
        <span className={`text-[11px] font-extrabold leading-4 ${is ? "text-mint-deep" : "text-navy"}`}>{p.label}</span>
      </Link>
    );
  };
  return (
    <>
      <Modal open={open} onClose={onClose} label="همهٔ بخش‌ها">
        <h3 className="text-[16px] font-black text-navy-deep">همهٔ بخش‌ها</h3>
        <div className="mt-3 space-y-4">
          {groups.map((g) => (
            <section key={g.label}>
              {groups.length > 1 && <p className="mb-2 text-[10.5px] font-extrabold text-mist">{g.label}</p>}
              <div className="grid grid-cols-3 gap-2">{g.items.map(tile)}</div>
            </section>
          ))}
          {can(PAGES.settings.perm) && (
            <section>
              <p className="mb-2 text-[10.5px] font-extrabold text-mist">سیستم</p>
              <div className="grid grid-cols-3 gap-2">{tile("settings")}</div>
            </section>
          )}
        </div>
        <div className="mt-5 flex items-center gap-2 border-t border-navy/8 pt-4">
          <button onClick={() => setProfile(true)} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl p-1 text-start transition hover:bg-surface/60">
            <Avatar name={me.name} color="#c8193f" size={36} />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[12px] font-extrabold text-navy-deep">{me.name}</span>
              <span className="block text-[10.5px] font-bold text-mist">{ROLE_LABELS[me.role]} · پروفایل و عکس</span>
            </span>
          </button>
          <ThemeToggle />
          <button onClick={signOut} className="btn-ghost px-3.5 py-2 text-[11.5px] text-rose-soft"><LogOut size={14} /> خروج</button>
        </div>
      </Modal>
      <ProfileModal open={profile} onClose={() => setProfile(false)} />
    </>
  );
}
