import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Calculator, Check, CircleAlert, Loader2, FileSpreadsheet, Gauge, Tags, Radar, KeyRound, Percent, Plug, Pencil, Plus, Search, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Users } from "lucide-react";
import { DeletedItemsTab } from "./DeletedItemsSettings";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router";
import {
  ROLE_LABELS, ROLES, SETTING_SECTIONS, faNum, fmtDate, fmtTime,
  type OrganizationDto, type PurposeDto, type Role, type SettingDto, type SettingSection, type UserDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { useApp } from "../lib/store";
import { ListsTab } from "./ListsTab";
import { RulesTab, SchemesTab } from "./CommissionSettings";
import { McpTab } from "./McpSettings";
import { AiProviders } from "../components/AiProviders";
import { SerperCreditsPanel, type SerperUsageSummary } from "../components/SerperCreditsPanel";
import { SeoToolHub } from "../components/SeoToolHub";
import { ScoringTab } from "./ScoringSettings";
import { CatalogTab } from "./CatalogSettings";
import { Avatar, Chip, EmptyHint, Field, Modal, Select, colorFor, ListSkeleton } from "../components/ui";

export default function SettingsPage() {
  const can = useCan();
  const [query, setQuery] = useState("");
  const settingsSearchUserEdited = useRef(false);
  const { pathname } = useLocation();
  const navRef = useRef<HTMLElement>(null);
  // تب فعال همیشه وسط نوار بیاید تا تب‌های دو طرفش دیده شوند
  useEffect(() => {
    const nav = navRef.current;
    const el = nav?.querySelector<HTMLElement>("[aria-current=page]");
    if (!nav || !el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ inline: "center", block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [pathname]);
  useEffect(() => {
    if (!settingsSearchUserEdited.current && query.trim()) setQuery("");
  }, [pathname, query]);
  const tabs = [
    can("users.manage") && { to: "/settings/users", label: "کاربران و نقش‌ها", icon: Users, keywords: "کاربر نقش دسترسی مجوز سازمان رمز ورود دعوت" },
    can("settings.manage") && { to: "/settings/purposes", label: "هدف‌های نیاز", icon: Tags, keywords: "هدف نیاز دسته‌بندی فرم نیاز" },
    can("catalog.manage") && { to: "/settings/catalog", label: "محصولات و دسته‌ها", icon: Boxes, keywords: "محصول دسته زیردسته کاتالوگ ادغام هم‌نام کالا" },
    can("deals.view") && { to: "/settings/lists", label: "لیست‌های تهاتر", icon: FileSpreadsheet, keywords: "لیست تهاتر اکسل فروشنده تأمین‌کننده" },
    can("commissions.config") && { to: "/settings/rules", label: "قواعد کمیسیون", icon: Percent, keywords: "کمیسیون قاعده درصد پورسانت" },
    can("commissions.config") && { to: "/settings/schemes", label: "طرح‌های پرداخت", icon: Calculator, keywords: "طرح پرداخت حقوق پورسانت تسویه" },
    can("pipeline.work") && { to: "/settings/scoring", label: "کشف و امتیازدهی", icon: Radar, keywords: "کشف امتیاز پروفایل معیار وزن منبع ترب ایمالز گوگل" },
    can("mcp.use") && { to: "/settings/mcp", label: "MCP و توکن‌ها", icon: Plug, keywords: "mcp توکن ایجنت دستیار claude اتصال" },
    can("settings.view") && { to: "/settings/ai", label: "هوش مصنوعی", icon: Sparkles, keywords: "هوش مصنوعی مدل openrouter ارائه‌دهنده کلید api starimg لونا مصرف هزینه توکن" },
    can("settings.view") && { to: "/settings/seo-tools", label: "ابزارهای سئو", icon: Gauge, keywords: "سئو seo openpagerank ahrefs pagespeed crux on-page off-page technical مرکز ابزار" },
    can("settings.view") && { to: "/settings/general", label: "پیکربندی", icon: SlidersHorizontal, keywords: "پیکربندی تنظیمات عمومی تماس پول تسویه کشف وب ایمیل smtp crm" },
    can("settings.view") && { to: "/settings/deletions", label: "حذف‌شده‌ها", icon: Trash2, keywords: "حذف بایگانی ابطال ادغام سجل لاگ audit" },
  ].filter(Boolean) as { to: string; label: string; icon: typeof Users; keywords: string }[];
  const nq = norm(query);
  const tabHits = nq ? tabs.filter((t) => norm(`${t.label} ${t.keywords}`).includes(nq)) : [];
  const navTabs = nq && tabHits.length === 0 ? tabs : nq ? tabHits : tabs;

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[188px_minmax(0,1fr)] lg:items-start">
      <aside className="space-y-3 lg:sticky lg:top-24 lg:space-y-2 lg:rounded-3xl lg:border lg:border-navy/8 lg:bg-panel/60 lg:p-2">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/70" />
          <input type="text" role="search" id="settings-page-filter" value={query}
            onChange={(e) => { settingsSearchUserEdited.current = true; setQuery(e.target.value); }}
            aria-label="جست‌وجو در بخش‌های تنظیمات"
            placeholder="جست‌وجو در منو" autoComplete="off" autoCorrect="off" spellCheck={false}
            data-1p-ignore="true" data-lpignore="true" data-form-type="other" data-bwignore="true"
            className="field rounded-full! py-2.5! pr-10! pl-8! text-[12.5px] lg:rounded-xl! lg:py-2! lg:text-[12px]" />
          {query ? (
            <button type="button" aria-label="پاک کردن جست‌وجو" onClick={() => { settingsSearchUserEdited.current = false; setQuery(""); }} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full px-1 text-[12px] font-black text-mist hover:text-navy">×</button>
          ) : null}
        </div>
      <nav ref={navRef} aria-label="بخش‌های تنظیمات"
        className="relative flex gap-1.5 overflow-x-auto scroll-smooth [scrollbar-width:none] lg:flex-col lg:gap-0.5 lg:overflow-visible [&::-webkit-scrollbar]:hidden">
        {navTabs.map((t) => (
          <NavLink key={t.to} to={t.to}
            className={({ isActive }) => `group relative flex shrink-0 items-center gap-2.5 rounded-full px-4 py-2 text-[12px] font-extrabold transition lg:gap-3 lg:rounded-xl lg:px-3 lg:py-2.5 lg:text-[12.5px] ${
              isActive ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70 hover:text-navy-deep"}`}>
            {({ isActive }) => (<>
              {isActive && <span aria-hidden="true" className="absolute inset-y-2 right-0 hidden w-[3px] rounded-full bg-mint lg:block" />}
              <t.icon size={16} className={`shrink-0 ${isActive ? "text-mint" : "text-mist group-hover:text-navy"}`} />
              <span className="min-w-0 flex-1 lg:truncate">{t.label}</span>
            </>)}
          </NavLink>
        ))}
      </nav>
      </aside>
      <div className="min-w-0">
      {nq && tabHits.length === 0 ? (
        <p className="mb-3 text-[12px] font-bold text-mist">بخشی با این عبارت در منو نیست. صفحهٔ باز عوض نمی‌شود.</p>
      ) : null}
      <Routes>
        <Route index element={<Navigate to={tabs[0].to} replace />} />
        {can("users.manage") && <Route path="users" element={<UsersTab />} />}
        {can("commissions.config") && <Route path="rules" element={<RulesTab />} />}
        {can("commissions.config") && <Route path="schemes" element={<SchemesTab />} />}
        {can("pipeline.work") && <Route path="scoring" element={<ScoringTab />} />}
        {can("mcp.use") && <Route path="mcp" element={<McpTab />} />}
        {can("settings.manage") && <Route path="purposes" element={<PurposesTab />} />}
        {can("catalog.manage") && <Route path="catalog" element={<CatalogTab />} />}
        {can("deals.view") && <Route path="lists" element={<ListsTab />} />}
        {can("settings.view") && <Route path="ai" element={<GeneralTab only={["ai"]} />} />}
        {can("settings.view") && <Route path="seo-tools" element={<SeoToolsSettingsTab editable={can("settings.manage")} />} />}
        {can("settings.view") && <Route path="general" element={<GeneralTab skip={["ai"]} />} />}
        {can("settings.view") && <Route path="deletions" element={<DeletedItemsTab />} />}
        <Route path="*" element={<Navigate to={tabs[0].to} replace />} />
      </Routes>
      </div>
      </div>
    </div>
  );
}

/* ---------- هدف‌های نیاز ---------- */
function PurposesTab() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const list = useQuery({ queryKey: ["purposes", "all"], queryFn: () => api<PurposeDto[]>("/catalog/purposes?all=1") });
  const [label, setLabel] = useState("");
  const done = () => { void qc.invalidateQueries({ queryKey: ["purposes"] }); };
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger");
  const add = useMutation({
    mutationFn: () => api<{ label: string; existing: boolean }>("/catalog/purposes", { method: "POST", body: { label } }),
    onSuccess: (r) => { setLabel(""); done(); toast(r.existing ? `«${r.label}» از قبل بود` : `هدف «${r.label}» اضافه شد`, r.existing ? "info" : "success"); },
    onError: fail,
  });
  const patch = useMutation({
    mutationFn: (v: { key: string; body: Partial<Pick<PurposeDto, "label" | "active">> }) => api(`/catalog/purposes/${v.key}`, { method: "PATCH", body: v.body }),
    onSuccess: done, onError: (e) => { fail(e); done(); },
  });
  return (
    <section className="glass rounded-3xl space-y-4 p-5">
      <div>
        <h2 className="text-[14px] font-black text-navy-deep">هدف‌های نیاز</h2>
        <p className="mt-1 text-[11.5px] font-bold leading-6 text-mist">هدف فقط یک برچسب روی نیاز است و در محاسبه‌ها اثری ندارد. هدف غیرفعال در فرم ثبت نیاز دیده نمی‌شود، ولی نیازهای قبلی‌اش دست‌نخورده می‌مانند.</p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (label.trim().length >= 2) add.mutate(); }} className="flex gap-2">
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="هدف جدید، مثلاً «تبلیغات برند»" className="field max-w-xs" aria-label="هدف جدید" />
        <button disabled={label.trim().length < 2 || add.isPending} className="btn-triboon px-4 py-2 text-[12px] disabled:opacity-50"><Plus size={13} /> افزودن</button>
      </form>
      {list.isLoading ? <ListSkeleton rows={4} /> : (
        <ul className="divide-y divide-navy/8">
          {(list.data ?? []).map((p) => <PurposeRow key={p.key} p={p} onSave={(body) => patch.mutate({ key: p.key, body })} />)}
        </ul>
      )}
    </section>
  );
}

function PurposeRow({ p, onSave }: { p: PurposeDto; onSave: (body: Partial<Pick<PurposeDto, "label" | "active">>) => void }) {
  const [name, setName] = useState(p.label);
  useEffect(() => setName(p.label), [p.label]);
  const commit = () => { const v = name.trim(); if (v.length >= 2 && v !== p.label) onSave({ label: v }); else setName(p.label); };
  return (
    <li className={`flex flex-wrap items-center gap-3 py-2.5 ${p.active ? "" : "opacity-60"}`}>
      <input value={name} onChange={(e) => setName(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        maxLength={40} aria-label="نام هدف" className="field max-w-[14rem] !py-1.5 text-[12.5px]" />
      <span className="text-[11px] font-bold text-mist">{faNum(p.used)} نیاز</span>
      <span className="flex-1" />
      <button type="button" disabled={p.key === "unknown"} title={p.key === "unknown" ? "هدف پیش‌فرض است و غیرفعال نمی‌شود" : undefined}
        onClick={() => onSave({ active: !p.active })} className="btn-ghost px-3 py-1.5 text-[11.5px] disabled:cursor-not-allowed disabled:opacity-40">
        {p.active ? "غیرفعال‌کردن" : "فعال‌کردن"}
      </button>
    </li>
  );
}

/* ---------- کاربران ---------- */
const useOrgs = () => useQuery({ queryKey: ["organizations"], queryFn: () => api<OrganizationDto[]>("/organizations") });

const roleTone: Record<Role, string> = { admin: "mint", manager: "navy", finance: "gold", specialist: "growth", org_member: "sky" };

function UsersTab() {
  const me = useMe();
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<UserDto[]>("/users") });
  const orgs = useOrgs();
  const [editing, setEditing] = useState<UserDto | "new" | null>(null);
  const [deleting, setDeleting] = useState<UserDto | null>(null);
  const qc = useQueryClient();
  const { toast } = useApp();
  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/users/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["users"] });
      setDeleting(null);
      toast("کاربر حذف شد", "success");
    },
  });
  const closeDelete = () => { if (!remove.isPending) { setDeleting(null); remove.reset(); } };
  const orgName = (id: number | null) => orgs.data?.find((o) => o.id === id)?.name ?? "—";

  return (
    <section className="glass rounded-3xl p-4 sm:p-5">
      <div className="mb-4 flex items-center gap-3">
        <h2 className="text-[14px] font-black text-navy-deep">کاربران</h2>
        {users.data && <Chip tone="mist">{faNum(users.data.length)} نفر</Chip>}
        <button onClick={() => setEditing("new")} className="btn-triboon ms-auto px-4 py-2 text-[12px]">
          <Plus size={14} /> کاربر جدید
        </button>
      </div>

      {users.isPending && <ListSkeleton rows={5} />}
      {users.isError && <p className="py-6 text-center text-[12px] font-bold text-rose-soft">{(users.error as Error).message}</p>}
      {users.data?.length === 0 && <EmptyHint icon={<Users size={22} />} text="هنوز کاربری ثبت نشده است" />}

      <div className="divide-y divide-navy/8">
        {users.data?.slice().sort((a, b) => Number(b.isActive) - Number(a.isActive)).map((u) => (
          <div key={u.id} className="flex flex-wrap items-center gap-3 py-3">
            {/* کاربر غیرفعال: فقط آواتار خاکستری می‌شود تا متن ردیف خوانا بماند */}
            <span className={u.isActive ? "" : "grayscale"}><Avatar name={u.name} color={colorFor(u.name)} size={34} /></span>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-navy-deep">
                {u.name} {u.id === me.id && <Chip tone="mist">شما</Chip>} {!u.isActive && <Chip tone="rose">غیرفعال</Chip>}
              </div>
              <div className="ltr text-right text-[10.5px] font-bold text-mist">{u.username}</div>
            </div>
            <Chip tone={roleTone[u.role]}>{ROLE_LABELS[u.role]}</Chip>
            <span className="hidden w-28 text-[11px] font-bold text-mist sm:block">{orgName(u.organizationId)}</span>
            <span className="hidden w-28 text-[10.5px] font-bold text-mist md:block">
              {u.lastLoginAt ? `آخرین ورود ${fmtDate(new Date(u.lastLoginAt))}` : "هنوز وارد نشده"}
            </span>
            <button onClick={() => setEditing(u)} aria-label={`ویرایش ${u.name}`}
              className="grid size-8 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy">
              <Pencil size={14} />
            </button>
            {u.id !== me.id ? (
              <button type="button" disabled={u.isActive} onClick={() => { remove.reset(); setDeleting(u); }}
                aria-label={`حذف ${u.name}`} title={u.isActive ? "ابتدا کاربر را غیرفعال کنید" : "حذف کاربر"}
                className="grid size-8 place-items-center rounded-full text-mist transition hover:bg-rose-soft/10 hover:text-rose-deep disabled:cursor-not-allowed disabled:opacity-30">
                <Trash2 size={14} />
              </button>
            ) : <span className="size-8" aria-hidden="true" />}
          </div>
        ))}
      </div>

      <Modal open={deleting !== null} onClose={closeDelete} label="حذف کاربر">
        {deleting && (
          <div>
            <span className="grid size-12 place-items-center rounded-2xl bg-rose-soft/10 text-rose-deep"><Trash2 size={22} /></span>
            <h3 className="mt-3 text-lg font-black text-navy-deep">حذف کاربر</h3>
            <p className="mt-3 text-[12.5px] font-bold leading-7 text-navy">
              آیا از حذف «{deleting.name}» مطمئن هستید؟ این حساب از فهرست کاربران خارج می‌شود و دیگر قابل فعال‌سازی نیست؛ سوابق فعالیت و مالی آن حفظ می‌شوند.
            </p>
            {remove.isError && <p role="alert" className="mt-3 text-[12px] font-bold text-rose-deep">{remove.error.message}</p>}
            <div className="mt-5 flex gap-2.5">
              <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(deleting.id)}
                className="flex-1 rounded-xl bg-[#c8193f] px-4 py-2.5 text-[12.5px] font-black text-white disabled:opacity-50">
                {remove.isPending ? "در حال حذف…" : "حذف کاربر"}
              </button>
              <button type="button" disabled={remove.isPending} onClick={closeDelete} className="btn-ghost px-5 py-2.5 text-[12px]">انصراف</button>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={editing !== null} onClose={() => setEditing(null)}>
        {editing && <UserForm user={editing === "new" ? null : editing} orgs={orgs.data ?? []} self={editing !== "new" && editing.id === me.id} onDone={() => setEditing(null)} />}
      </Modal>
    </section>
  );
}

function UserForm({ user, orgs, self, onDone }: { user: UserDto | null; orgs: OrganizationDto[]; self: boolean; onDone: () => void }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [form, setForm] = useState({
    username: user?.username ?? "",
    email: user?.email ?? "",
    name: user?.name ?? "",
    role: (user?.role ?? "specialist") as Role,
    organizationId: user?.organizationId ?? null as number | null,
    isActive: user?.isActive ?? true,
    password: "",
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = useMutation({
    mutationFn: () => user
      ? api<UserDto>(`/users/${user.id}`, {
          method: "PATCH",
          body: {
            name: form.name, email: form.email.trim() || null, role: form.role, organizationId: form.organizationId, isActive: form.isActive,
            ...(form.password ? { password: form.password } : {}),
          },
        })
      : api<UserDto>("/users", { method: "POST", body: { ...form, email: form.email.trim() || null } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["users"] });
      toast(user ? "کاربر به‌روزرسانی شد" : "کاربر ساخته شد", "success");
      onDone();
    },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };

  return (
    <form onSubmit={submit}>
      <span className="grid size-12 place-items-center rounded-2xl bg-vio/10 text-vio"><ShieldCheck size={22} /></span>
      <h3 className="mt-3 text-lg font-black text-navy-deep">{user ? "ویرایش کاربر" : "کاربر جدید"}</h3>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="نام و نام خانوادگی" required error={err?.fields?.name}>
          <input value={form.name} onChange={(e) => set("name", e.target.value)} className="field" required />
        </Field>
        <Field label="نام کاربری" required hint="لاتین کوچک" error={err?.fields?.username}>
          <input value={form.username} onChange={(e) => set("username", e.target.value)} disabled={!!user}
            dir="ltr" className="field text-left disabled:opacity-60" required autoComplete="off" />
        </Field>
        <Field label="ایمیل" optional hint="برای بازیابی رمز" error={err?.fields?.email}>
          <input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} dir="ltr" className="field text-left" autoComplete="off" />
        </Field>
        <Field label="نقش" required error={err?.fields?.role}>
          <Select value={form.role} onChange={(v) => set("role", v as Role)} disabled={self}
            options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
        </Field>
        <Field label="سازمان" required={form.role === "org_member"} optional={form.role !== "org_member"} error={err?.fields?.organizationId}>
          <Select value={String(form.organizationId ?? "")} onChange={(v) => set("organizationId", v ? Number(v) : null)} placeholder="—"
            options={[{ value: "", label: "—" }, ...orgs.map((o) => ({ value: String(o.id), label: o.name }))]} />
        </Field>
        <Field label={user ? "رمز عبور جدید" : "رمز عبور"} hint={user ? "خالی = بدون تغییر" : "حداقل ۸ کاراکتر"} error={err?.fields?.password}>
          <input type="password" value={form.password} onChange={(e) => set("password", e.target.value)}
            dir="ltr" className="field text-left" required={!user} autoComplete="new-password" />
        </Field>
        {user && (
          <label className="flex items-center gap-2 self-end pb-2.5 text-[12px] font-extrabold text-navy">
            <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} disabled={self} className="size-4 accent-[#c8193f]" />
            حساب فعال باشد
          </label>
        )}
      </div>

      {err && !err.fields && <p role="alert" className="mt-4 rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}

      <div className="mt-5 flex gap-2.5">
        <button type="submit" disabled={save.isPending} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px]">
          {save.isPending ? "در حال ذخیره…" : "ذخیره"}
        </button>
        <button type="button" onClick={onDone} className="btn-ghost px-5 py-2.5 text-[12px]">انصراف</button>
      </div>
    </form>
  );
}

function SeoToolsSettingsTab({ editable }: { editable: boolean }) {
  return (
    <div className="max-w-5xl space-y-4">
      <SeoToolHub editable={editable} />
    </div>
  );
}

const SEO_HUB_SETTING_KEYS = new Set([
  "seo.toolRegistry",
  "seo.openPageRankKey",
  "seo.ahrefsApiKey",
  "seo.pageSpeedApiKey",
  "seo.cruxApiKey",
]);

/* ---------- پیکربندی عمومی ---------- */
/** برای جست‌وجو: ی/ک عربی، نیم‌فاصله و بزرگی حروف نادیده گرفته می‌شود. */
const norm = (t: string) => t.toLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\s]+/g, "");

function GeneralTab({ query = "", quiet = false, only, skip }: { query?: string; quiet?: boolean; only?: SettingSection[]; skip?: SettingSection[] }) {
  const can = useCan();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api<SettingDto[]>("/settings") });
  const editable = can("settings.manage");

  if (q.isPending) return <p className="py-6 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>;
  if (q.isError) return <p className="py-6 text-center text-[12px] font-bold text-rose-soft">{(q.error as Error).message}</p>;

  const nq = norm(query);
  const matches = (s: SettingDto) => !nq || norm(`${s.def.label} ${s.def.hint ?? ""} ${s.def.key}`).includes(nq);
  // اگر عنوان بخش بخورد، همهٔ تنظیم‌های همان بخش نشان داده می‌شود
  const rows = (sec: SettingSection) => q.data.filter((s) => s.def.section === sec && !SEO_HUB_SETTING_KEYS.has(s.def.key) && (!nq || norm(SETTING_SECTIONS[sec]).includes(nq) || matches(s)));
  const sections = (Object.keys(SETTING_SECTIONS) as SettingSection[]).filter((sec) => (!only || only.includes(sec)) && !skip?.includes(sec) && (!nq || rows(sec).length > 0));
  // کارت‌های تست و گزارش وقتی جست‌وجو فعال است هم می‌آیند، به شرط آنکه عنوان بخش یا کلیدواژهٔ کارت بخورد
  const showCards = (sec: SettingSection, kw: string) => !nq || norm(`${SETTING_SECTIONS[sec]} ${kw}`).includes(nq);
  const showMail = !only && (!nq || norm("ایمیل نامه smtp ارسال آزمایشی").includes(nq));
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {nq && !quiet && sections.length === 0 && !showMail && (
        <div className="xl:col-span-2"><EmptyHint icon={<Search size={20} />} text={`تنظیمی با «${query.trim()}» پیدا نشد.`} /></div>
      )}
      {!editable && (
        <p className="rounded-2xl bg-gold/12 px-4 py-3 text-[11.5px] font-bold text-gold-deep xl:col-span-2">
          فقط مدیر سیستم می‌تواند تنظیمات را تغییر دهد.
        </p>
      )}
      {sections.map((sec) => (
        <section key={sec} className="glass rounded-3xl p-4 sm:p-5">
          <h2 className="mb-3 text-[14px] font-black text-navy-deep">{SETTING_SECTIONS[sec]}</h2>
          <div className="space-y-4">
            {rows(sec).map((s) => (
              <SettingRow key={s.def.key} setting={s} editable={editable} />
            ))}
            {(sec === "ai" || sec === "crm") && showCards(sec, "تست اتصال مصرف") && <TestConnection kind={sec} editable={editable} />}
            {sec === "ai" && showCards(sec, "ارائه‌دهنده سفارشی api openai starimg کلید فعال") && <AiProviders editable={editable} />}
            {sec === "discovery" && showCards(sec, "تست اتصال جست‌وجو مصرف اعتبار سقف سرپر serper") && (
              <>
              <SearchCreditsSnapshot editable={editable} />
              <SearchTest editable={editable} provider={String(q.data.find((x) => x.def.key === "discovery.webSearchProvider")?.value ?? "none")} keySet={!!q.data.find((x) => x.def.key === "discovery.webSearchKey")?.isSet} />
              <SearchUsageReport editable={editable} />
              </>
            )}
            {sec === "ai" && showCards(sec, "گزارش مصرف هزینه توکن") && <AiUsageReport />}
          </div>
        </section>
      ))}
      {showMail && <MailPanel editable={editable} />}
    </div>
  );
}

/** وضعیت SMTP (از env سرور) و ارسال ایمیل آزمایشی؛ رمز SMTP در پنل نیست. */
function MailPanel({ editable }: { editable: boolean }) {
  const status = useQuery({ queryKey: ["mail-status"], queryFn: () => api<{ configured: boolean; host: string | null; from: string | null }>("/integrations/mail/status") });
  const [to, setTo] = useState("");
  const test = useMutation({
    mutationFn: () => api<{ ok: boolean; message: string; ms?: number }>("/integrations/mail/test", { method: "POST", body: { to } }),
  });
  const err = test.error instanceof ApiError ? test.error.message : undefined;
  return (
    <section className="glass rounded-3xl p-4 sm:p-5">
      <h2 className="mb-3 text-[14px] font-black text-navy-deep">ایمیل (SMTP)</h2>
      <div className="space-y-3 rounded-2xl bg-surface/50 p-3">
        <p className="text-[11.5px] font-bold text-mist">
          {status.data?.configured ? `متصل به ${status.data.host} · فرستنده ${status.data.from}` : "SMTP روی سرور تنظیم نشده است (متغیرهای SMTP_* در .env.production)."}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <input type="email" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" className="field max-w-xs" disabled={!editable || !status.data?.configured} />
          <button onClick={() => test.mutate()} disabled={!editable || !status.data?.configured || !to || test.isPending} className="btn-ghost px-4 py-2 text-[11.5px] disabled:opacity-50">
            {test.isPending ? "در حال ارسال…" : "ارسال ایمیل آزمایشی"}
          </button>
        </div>
        {test.data && <p className={`text-[11.5px] font-extrabold ${test.data.ok ? "text-growth-deep" : "text-rose-soft"}`}>{test.data.message}</p>}
        {err && <p className="text-[11.5px] font-extrabold text-rose-soft">{err}</p>}
      </div>
    </section>
  );
}

interface UsageReport {
  days: number; spentTodayUsd: number; capUsd: number | null;
  totals: { calls: number; promptTokens: number; completionTokens: number; costUsd: number };
  byDay: { day: string; calls: number; costUsd: number }[]; byModel: { model: string; calls: number; costUsd: number }[]; byPurpose: { purpose: string; calls: number; costUsd: number }[];
  rows: { id: string; at: string; purpose: string; model: string; promptTokens: number; completionTokens: number; costUsd: number; requestId: number | null; requestCode: string | null; provider?: string | null }[];
}
const PURPOSE_FA: Record<string, string> = { discovery_score: "امتیازدهی کشف", model_compare: "مقایسهٔ مدل", test: "تست اتصال" };
const usd = (n: number) => `$${n < 0.01 && n > 0 ? n.toFixed(5) : n.toFixed(4)}`;

/** گزارش مصرف هوش مصنوعی: جمع، تفکیک مدل/کاربرد/روز و تک‌تک فراخوانی‌ها با نیاز مربوط. */
function AiUsageReport() {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState("30");
  const q = useQuery({ queryKey: ["ai-usage-report", days], queryFn: () => api<UsageReport>(`/integrations/ai/usage/report?days=${days}`), enabled: open });
  const r = q.data;
  return (
    <div className="rounded-2xl bg-surface/50 p-3">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="text-[12px] font-extrabold text-navy-deep">{open ? "بستن گزارش مصرف" : "گزارش مصرف هوش مصنوعی"}</button>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {[["7", "۷ روز"], ["30", "۳۰ روز"], ["90", "۹۰ روز"], ["365", "یک سال"]].map(([v, l]) => (
              <button key={v} onClick={() => setDays(v)} aria-pressed={days === v} className={`rounded-full px-3 py-1 text-[11px] font-extrabold ${days === v ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70"}`}>{l}</button>
            ))}
          </div>
          {q.isLoading && <p className="text-[11px] font-bold text-mist">در حال بارگذاری…</p>}
          {r && (
            <>
              <p className="text-[11.5px] font-bold text-navy" dir="rtl">
                {faNum(r.totals.calls)} فراخوانی · هزینه <span dir="ltr">{usd(r.totals.costUsd)}</span> · توکن ورودی {faNum(r.totals.promptTokens)} و خروجی {faNum(r.totals.completionTokens)} · امروز <span dir="ltr">{usd(r.spentTodayUsd)}</span>{r.capUsd ? ` از سقف $${r.capUsd}` : ""}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><div className="mb-1 text-[10.5px] font-black text-mist">به تفکیک مدل</div>{r.byModel.map((m) => <div key={m.model} className="flex justify-between gap-2 text-[11px] font-bold text-navy"><span dir="ltr" className="truncate">{m.model}</span><span dir="ltr">{faNum(m.calls)}× · {usd(m.costUsd)}</span></div>)}</div>
                <div><div className="mb-1 text-[10.5px] font-black text-mist">به تفکیک کاربرد</div>{r.byPurpose.map((m) => <div key={m.purpose} className="flex justify-between gap-2 text-[11px] font-bold text-navy"><span>{PURPOSE_FA[m.purpose] ?? m.purpose}</span><span dir="ltr">{faNum(m.calls)}× · {usd(m.costUsd)}</span></div>)}</div>
              </div>
              <div>
                <div className="mb-1 text-[10.5px] font-black text-mist">آخرین فراخوانی‌ها</div>
                {r.rows.length === 0 && <p className="text-[11px] font-bold text-mist">در این بازه مصرفی ثبت نشده.</p>}
                <div className="scroll-thin max-h-72 overflow-auto">
                  {r.rows.map((x) => (
                    <div key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-navy/8 py-1.5 text-[10.5px] font-bold text-navy">
                      <span className="text-mist">{fmtDate(new Date(x.at))} {fmtTime(new Date(x.at))}</span>
                      <span>{PURPOSE_FA[x.purpose] ?? x.purpose}</span>
                      {x.provider && <Chip tone="sky">{x.provider}</Chip>}
                      {x.requestCode && <Chip tone="vio">{x.requestCode}</Chip>}
                      <span dir="ltr" className="text-mist">{x.model}</span>
                      <span className="ms-auto" dir="ltr">{faNum(x.promptTokens)}+{faNum(x.completionTokens)} tok · {usd(x.costUsd)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

type SearchUsageDto = SerperUsageSummary & {
  byPurpose: { purpose: string; searches: number; credits: number }[];
  recent: { at: string; purpose: string; provider: string; query: string; ok: boolean; credits: number; requestId: number | null }[];
};
const SEARCH_PURPOSE_FA: Record<string, string> = {
  seo: "بررسی بک‌لینک",
  discovery: "کشف گوگل",
  discovery_backlink: "بک‌لینک کشف",
  seo_insights: "تحلیل سئو",
  enrichment_offpage: "تکمیل offpage",
  test: "تست اتصال",
};

/** موجودی Serper و سقف شمارش داخلی — همیشه در تب کشف دیده می‌شود. */
function SearchCreditsSnapshot({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["search-usage"], queryFn: () => api<SearchUsageDto>("/integrations/search/usage"), staleTime: 60_000 });
  const reset = useMutation({
    mutationFn: () => api("/settings/discovery.searchCreditsFrom", { method: "PUT", body: { value: new Date().toISOString() } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["search-usage"] }); void qc.invalidateQueries({ queryKey: ["settings"] }); },
  });
  const r = q.data;
  if (q.isPending) return <div className="rounded-2xl bg-surface/50 p-3 text-[11px] font-bold text-mist">در حال خواندن اعتبار Serper…</div>;
  if (q.isError || !r || r.provider === "none") return null;
  return (
    <div className="rounded-2xl bg-surface/50 p-3">
      <SerperCreditsPanel
        data={r}
        editable={editable}
        onResetInternalCount={() => reset.mutate()}
        resetPending={reset.isPending}
      />
    </div>
  );
}

/** مصرف اعتبار جست‌وجوی وب (Serper/SerpAPI): شمارش داخلی، سقف قابل تغییر و موجودی خود سرویس اگر در دسترس باشد. */
function SearchUsageReport({ editable }: { editable: boolean }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["search-usage"], queryFn: () => api<SearchUsageDto>("/integrations/search/usage"), staleTime: 60_000 });
  const reset = useMutation({
    mutationFn: () => api("/settings/discovery.searchCreditsFrom", { method: "PUT", body: { value: new Date().toISOString() } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["search-usage"] }); void qc.invalidateQueries({ queryKey: ["settings"] }); },
  });
  const r = q.data;
  return (
    <div className="rounded-2xl bg-surface/50 p-3">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="text-[12px] font-extrabold text-navy-deep">{open ? "بستن مصرف جست‌وجوی وب" : "مصرف جست‌وجوی وب"}</button>
      {open && (
        <div className="mt-3 space-y-3">
          {q.isLoading && <p className="text-[11px] font-bold text-mist">در حال بارگذاری…</p>}
          {r && (
            <>
              <p className="text-[11.5px] font-bold text-navy">
                {faNum(r.used)}{r.cap ? ` از ${faNum(r.cap)}` : ""} اعتبار مصرف شده{r.from ? ` (از ${fmtDate(new Date(r.from))})` : ""} · امروز {faNum(r.today)} · این ماه {faNum(r.month)}
                {r.balance != null && <> · باقی‌ماندهٔ خود سرویس: <b>{faNum(r.balance)}</b></>}
              </p>
              {r.pct != null && (
                <div className="h-2 overflow-hidden rounded-full bg-navy/10" role="progressbar" aria-valuenow={r.pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className={`h-full ${r.pct >= 80 ? "bg-rose-soft" : "bg-mint"}`} style={{ width: `${r.pct}%` }} />
                </div>
              )}
              {r.pct != null && r.pct >= 80 && <p className="text-[11px] font-extrabold text-rose-soft">{r.pct >= 100 ? "سقف پر شده؛ جست‌وجوی جدید انجام نمی‌شود." : "بیش از ۸۰٪ سقف اعتبار مصرف شده."}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <div><div className="mb-1 text-[10.5px] font-black text-mist">به تفکیک کاربرد</div>{r.byPurpose.length === 0 && <p className="text-[11px] font-bold text-mist">هنوز مصرفی ثبت نشده.</p>}{r.byPurpose.map((m) => <div key={m.purpose} className="flex justify-between gap-2 text-[11px] font-bold text-navy"><span>{SEARCH_PURPOSE_FA[m.purpose] ?? m.purpose}</span><span>{faNum(m.searches)} جست‌وجو · {faNum(m.credits)} اعتبار</span></div>)}</div>
                <div className="space-y-1.5 text-[11px] font-bold text-navy">
                  <div className="text-[10.5px] font-black text-mist">سقف و شمارش</div>
                  <p>سقف را در بخش تنظیمات «سقف اعتبار جست‌وجوی وب» عوض کنید (۰ = بدون سقف).</p>
                  <button onClick={() => reset.mutate()} disabled={!editable || reset.isPending} className="btn-ghost px-3 py-1.5 text-[11px] disabled:opacity-50">{reset.isPending ? "…" : "شمارش از نو (از همین امروز)"}</button>
                </div>
              </div>
              {r.recent.length > 0 && (
                <div className="scroll-thin max-h-64 overflow-auto">
                  {r.recent.map((x, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-navy/8 py-1.5 text-[10.5px] font-bold text-navy">
                      <span className="text-mist">{fmtDate(new Date(x.at))} {fmtTime(new Date(x.at))}</span>
                      <span>{SEARCH_PURPOSE_FA[x.purpose] ?? x.purpose}</span>
                      <span className="truncate">{x.query}</span>
                      <span className={`ms-auto ${x.ok ? "" : "text-rose-soft"}`}>{x.ok ? `${faNum(x.credits)} اعتبار` : "ناموفق"}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

type SearchTestResult = {
  ok: boolean;
  message: string;
  needsConfirm?: boolean;
  engines: { name: string; label: string; ok: boolean; message: string; ms?: number }[];
};
/** تست اتصال جست‌وجوی وب؛ جست‌وجوی زنده فقط پس از تأیید صریح (≈۱ اعتبار Serper). */
function SearchTest({ editable, provider, keySet }: { editable: boolean; provider: string; keySet: boolean }) {
  const qc = useQueryClient();
  const [awaitingPaidConfirm, setAwaitingPaidConfirm] = useState(false);
  const test = useMutation({
    mutationFn: (confirmPaid: boolean) => api<SearchTestResult>("/integrations/search/test", { method: "POST", body: { confirmPaid } }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["search-usage"] }); },
  });
  const localOk = provider !== "none" && keySet;
  const err = test.error instanceof ApiError ? test.error.message : undefined;
  const runLiveTest = () => {
    if (awaitingPaidConfirm) {
      setAwaitingPaidConfirm(false);
      test.mutate(true);
      return;
    }
    test.mutate(false, { onSuccess: (d) => { if (d.needsConfirm) setAwaitingPaidConfirm(true); } });
  };
  useEffect(() => { setAwaitingPaidConfirm(false); }, [provider, keySet]);
  return (
    <div className="rounded-2xl bg-surface/50 p-3" aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-full bg-navy/6 px-3 py-1.5 text-[10.5px] font-extrabold text-navy">
          {localOk ? "کلید و ارائه‌دهنده تنظیم شده" : provider === "none" ? "ارائه‌دهنده انتخاب نشده" : "کلید ذخیره نشده"}
        </span>
        <button type="button" onClick={runLiveTest} disabled={!editable || !localOk || test.isPending}
          className={`px-4 py-2 text-[11.5px] disabled:opacity-50 ${awaitingPaidConfirm ? "btn-triboon" : "btn-ghost"}`}>
          {test.isPending ? "در حال تست…" : awaitingPaidConfirm ? "تأیید تست زنده (۱ اعتبار)" : "تست زنده Serper"}
        </button>
        {test.data && <span className={`text-[11.5px] font-extrabold ${test.data.ok ? "text-growth-deep" : "text-rose-soft"}`}>{test.data.message}</span>}
        {err && <span className="text-[11.5px] font-extrabold text-rose-soft">{err}</span>}
      </div>
      {test.data && test.data.engines.length > 0 && (
        <ul className="mt-2 space-y-1">
          {test.data.engines.map((e) => (
            <li key={e.name} className="flex items-start gap-1.5 text-[11px] font-bold">
              <span className={e.ok ? "text-growth-deep" : "text-rose-soft"} aria-hidden="true">{e.ok ? "✓" : "✕"}</span>
              <span className="text-navy"><b className="font-extrabold">{e.label}:</b> {e.message}{e.ms ? ` · ${faNum(e.ms)} میلی‌ثانیه` : ""}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[10.5px] font-bold text-mist">ذخیرهٔ کلید دیگر خودکار تست نمی‌زند. «تست زنده» حدود ۱ اعتبار Serper می‌خورد؛ فقط وقتی واقعاً لازم است بزنید.</p>
    </div>
  );
}

/** تست اتصال هوش مصنوعی یا CRM، با نمایش مصرف امروز. */
function TestConnection({ kind, editable }: { kind: "ai" | "crm"; editable: boolean }) {
  const usage = useQuery({ queryKey: ["ai-usage"], queryFn: () => api<{ configured: boolean; model: string | null; spentTodayUsd: number; capUsd: number | null }>("/integrations/ai/usage"), enabled: kind === "ai" });
  const test = useMutation({
    mutationFn: () => api<{ ok: boolean; message: string; ms?: number }>(kind === "ai" ? "/integrations/ai/test" : "/integrations/crm/test", { method: "POST" }),
    onSettled: () => { if (kind === "ai") void usage.refetch(); },
  });
  return (
    <div className="rounded-2xl bg-surface/50 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={() => test.mutate()} disabled={!editable || test.isPending} className="btn-ghost px-4 py-2 text-[11.5px] disabled:opacity-50">{test.isPending ? "در حال تست…" : "تست اتصال"}</button>
        {test.data && <span className={`text-[11.5px] font-extrabold ${test.data.ok ? "text-growth-deep" : "text-rose-soft"}`}>{test.data.message}{test.data.ms ? ` · ${faNum(test.data.ms)} میلی‌ثانیه` : ""}</span>}
      </div>
      {kind === "ai" && <ModelHealth editable={editable} />}
      {kind === "ai" && usage.data && (
        <p className="mt-2 text-[10.5px] font-bold text-mist">
          {usage.data.configured ? `مدل ${usage.data.model}` : "هنوز کلید یا مدل تنظیم نشده؛ کشف از وب بدون امتیاز هوش مصنوعی کار می‌کند."} · هزینهٔ امروز ${usage.data.spentTodayUsd.toFixed(2)}{usage.data.capUsd ? ` از سقف $${usage.data.capUsd}` : ""}
        </p>
      )}
    </div>
  );
}

type ModelTest = { ok: boolean; status: "ok" | "blocked" | "key" | "credit" | "notfound" | "error"; message: string; ms?: number };
const HEALTH_LABEL: Record<ModelTest["status"], string> = { ok: "کار می‌کند", blocked: "از این سرور مسدود است", key: "کلید نامعتبر", credit: "اعتبار تمام شده", notfound: "مدل پیدا نشد", error: "خطا" };

/** وضعیت مدل‌ها: هر مدلی که سیستم به آن تکیه دارد با نقش‌هایش؛ تست زندهٔ هر مدل جدا یا همه با هم. */
function ModelHealth({ editable }: { editable: boolean }) {
  const q = useQuery({ queryKey: ["ai-models-health"], queryFn: () => api<{ configured: boolean; models: { id: string; roles: string[]; blocked: boolean }[] }>("/integrations/ai/models-health") });
  const [results, setResults] = useState<Record<string, ModelTest>>({});
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const testOne = async (id: string) => {
    setBusy((b) => new Set(b).add(id));
    try { const r = await api<ModelTest>("/integrations/ai/test", { method: "POST", body: { model: id } }); setResults((x) => ({ ...x, [id]: r })); }
    catch (e) { setResults((x) => ({ ...x, [id]: { ok: false, status: "error", message: e instanceof ApiError ? e.message : "تست انجام نشد" } })); }
    finally { setBusy((b) => { const n = new Set(b); n.delete(id); return n; }); }
  };
  const testAll = async () => { for (const m of q.data?.models ?? []) await testOne(m.id); };
  if (!q.data?.configured || !q.data.models.length) return null;
  return (
    <div className="mt-3 border-t border-navy/10 pt-3">
      <div className="mb-2 flex items-center gap-2">
        <h4 className="text-[12px] font-black text-navy-deep">وضعیت مدل‌ها</h4>
        <button type="button" onClick={() => void testAll()} disabled={!editable || busy.size > 0} className="btn-ghost ms-auto px-3 py-1 text-[11px] disabled:opacity-50">تست همه</button>
      </div>
      <ul className="divide-y divide-navy/8 text-[11.5px] font-bold">
        {q.data.models.map((m) => {
          const r = results[m.id];
          const pending = busy.has(m.id);
          const tone = r ? (r.ok ? "text-growth-deep" : "text-rose-deep") : m.blocked ? "text-gold-deep" : "text-mist";
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
              <span dir="ltr" className="min-w-0 truncate font-extrabold text-navy">{m.id}</span>
              {m.roles.map((role) => <span key={role} className="rounded-full bg-navy/6 px-2 py-0.5 text-[10px] font-extrabold text-mist">{role}</span>)}
              <span className={`ms-auto flex items-center gap-1 ${tone}`} title={r?.message}>
                {pending ? <Loader2 size={12} className="animate-spin" /> : r ? (r.ok ? <Check size={12} /> : <CircleAlert size={12} />) : m.blocked ? <CircleAlert size={12} /> : null}
                {pending ? "در حال تست…" : r ? `${HEALTH_LABEL[r.status]}${r.ms ? ` · ${faNum(r.ms)} میلی‌ثانیه` : ""}` : m.blocked ? "آخرین جست‌وجو ۴۰۳ گرفت" : "تست نشده"}
              </span>
              <button type="button" onClick={() => void testOne(m.id)} disabled={!editable || pending} className="btn-ghost px-3 py-1 text-[11px] disabled:opacity-50">{r ? "تست دوباره" : "تست"}</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SettingRow({ setting, editable }: { setting: SettingDto; editable: boolean }) {
  const { def } = setting;
  const qc = useQueryClient();
  const { toast } = useApp();
  const initial = def.type === "secret" ? "" : setting.value;
  const [value, setValue] = useState<string | number | boolean | null>(initial);
  useEffect(() => setValue(def.type === "secret" ? "" : setting.value), [setting.value, def.type]);

  const save = useMutation({
    mutationFn: (v: unknown) => api(`/settings/${def.key}`, { method: "PUT", body: { value: v } }),
    onSuccess: () => {
      if (def.type === "secret") setValue("");
      qc.invalidateQueries({ queryKey: ["settings"] });
      if (def.key === "discovery.webSearchKey" || def.key === "discovery.webSearchProvider") void qc.invalidateQueries({ queryKey: ["search-usage"] });
      toast(`«${def.label}» ذخیره شد`, "success");
    },
  });
  const err = save.error instanceof ApiError ? save.error.message : undefined;
  const dirty = def.type === "secret" ? value !== "" : value !== setting.value;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (dirty) save.mutate(def.type === "number" ? Number(value) : value);
  };

  if (def.type === "boolean") {
    return (
      <label className="flex items-center justify-between gap-3">
        <span>
          <span className="block text-[12px] font-extrabold text-navy">{def.label}</span>
          {def.hint && <span className="text-[10.5px] font-bold text-mist">{def.hint}</span>}
        </span>
        <input type="checkbox" checked={!!setting.value} disabled={!editable || save.isPending}
          onChange={(e) => save.mutate(e.target.checked)} className="size-4 accent-[#c8193f]" />
      </label>
    );
  }

  return (
    <form onSubmit={submit}>
      <Field
        label={def.label}
        hint={def.type === "secret"
          ? (setting.secretStale ? "کلید قدیمی با این سرور باز نمی‌شود — مقدار جدید را وارد و ذخیره کنید" : setting.isSet ? "تنظیم شده" : "تنظیم نشده")
          : def.hint}
        error={err}
      >
        <div className="flex gap-2">
          {def.type === "select" ? (
            <Select value={String(value)} onChange={setValue} disabled={!editable} options={def.options!} />
          ) : (
            <input
              type={def.type === "number" ? "number" : def.type === "secret" ? "password" : "text"}
              value={value === null ? "" : String(value)}
              onChange={(e) => setValue(e.target.value)}
              disabled={!editable}
              min={def.min}
              dir={def.type === "number" ? undefined : "ltr"}
              placeholder={def.type === "secret" && setting.isSet ? "••••••••  (برای تغییر، مقدار جدید وارد کنید)" : ""}
              autoComplete="off"
              className={`field ${def.type === "number" ? "" : "text-left"}`}
            />
          )}
          {editable && (
            <button type="submit" disabled={!dirty || save.isPending} className="btn-ghost shrink-0 px-4 text-[11.5px] disabled:opacity-40">
              ذخیره
            </button>
          )}
          {editable && def.type === "secret" && setting.isSet && (
            <button type="button" onClick={() => save.mutate(null)} disabled={save.isPending}
              className="btn-ghost shrink-0 px-3 text-[11.5px] text-rose-soft" title="پاک کردن">
              <KeyRound size={14} /> حذف
            </button>
          )}
        </div>
      </Field>
      {def.type === "secret" && def.hint && <p className="mt-1 text-[10px] font-bold text-mist">{def.hint}</p>}
      {def.type === "select" && def.options?.find((o) => o.value === String(value))?.description && (
        <p className="mt-1.5 rounded-xl bg-surface/50 px-3 py-2 text-[10.5px] font-bold leading-5 text-navy/80">{def.options.find((o) => o.value === String(value))!.description}</p>
      )}
    </form>
  );
}
