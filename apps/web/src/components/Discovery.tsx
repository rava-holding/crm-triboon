import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams, Link } from "react-router";
import { ArrowLeftRight, CalendarClock, Check, ClipboardList, ExternalLink, Globe, ListPlus, Loader2, Package, Radar, Search, Sparkles, Users, Wallet, X } from "lucide-react";
import { PRIORITY_LABELS, faNum, fmtShort, formatJalali, isoToJalali, type BreakdownItem, type CandidateDto, type CompanyProfileDto, type RequestDetailDto, type RequestItemDto, type ScoringOverrides } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useConfirm } from "./ConfirmDialog";
import { useApp } from "../lib/store";
import { SourceLogo } from "./SourceLogos";
import { Chip, Combobox, PRIORITY_TONE, DetailModeToggle, Drawer, EmptyHint, HoverTip, ScoreRing } from "./ui";
import { ScoringRunPanel, emptyOverrides, hasOverrides, useEffectiveConfig } from "./ScoringRunPanel";
import { ScoreBreakdown } from "./ScoreBreakdown";
import { CompanyProfile } from "./CompanyProfile";
import { barsFrom, shortModel } from "../lib/scoring";

/** برچسب فارسی منبع یک کاندید؛ `ai:<model>` مدل را هم نشان می‌دهد. */
const SOURCE_NAMES: Record<string, string> = { torob: "ترب", emalls: "ایمالز", google: "گوگل", serpapi: "گوگل", web: "جست‌وجوی هوشمند", custom: "سفارشی", manual: "دستی" };
const sourceLabel = (src: string) => SOURCE_NAMES[src] ?? (src.startsWith("agent:") ? `ایجنت ${src.slice(6)}` : src.startsWith("ai:") ? `هوش مصنوعی · ${shortModel(src.slice(3))}` : src);

export default function Discovery() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useApp();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<CandidateDto | null>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);

  // فقط نیازهای باز و در جریان کشف لازم دارند
  const requests = useQuery({ queryKey: ["requests", "picker", "active"], queryFn: () => api<RequestItemDto[]>("/requests?status=active&limit=500") });
  const requestId = Number(params.get("request")) || requests.data?.[0]?.id;
  const req = useQuery({ queryKey: ["requests", requestId], queryFn: () => api<RequestDetailDto>(`/requests/${requestId}`), enabled: !!requestId });
  // پروفایل امتیازدهی انتخاب‌شده (به یاد می‌ماند) و تغییرات فقط برای همین جست‌وجو
  const [profileId, setProfileIdState] = useState<number | null>(() => { try { return Number(localStorage.getItem("discovery.profile")) || null; } catch { return null; } });
  const setProfileId = (id: number) => { setProfileIdState(id); try { localStorage.setItem("discovery.profile", String(id)); } catch { /* ذخیره‌سازی در دسترس نیست */ } };
  const [overrides, setOverrides] = useState<ScoringOverrides>(emptyOverrides);
  const eff = useEffectiveConfig(profileId, overrides);
  const cands = useQuery({
    queryKey: ["requests", requestId, "candidates", debounced, eff.profile?.id, eff.profile?.version, JSON.stringify(overrides)],
    queryFn: () => api<CandidateDto[]>("/scoring/preview", { method: "POST", body: { requestId, config: eff.config, ...(debounced ? { q: debounced } : {}) } }),
    // نتیجهٔ قبلی فقط برای همان نیاز نگه داشته می‌شود؛ با تغییر نیاز، کارت‌های نیاز قبلی نمایش داده یا اضافه نمی‌شوند
    enabled: !!requestId && !!eff.config, placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === requestId ? prev : undefined),
  });

  // با تغییر نیاز، همه‌چیز مربوط به نیاز قبلی ریست می‌شود
  useEffect(() => { setPicked(new Set()); setDetail(null); setQ(""); setOverrides(emptyOverrides); }, [requestId]);
  // نیاز پیش‌فرض در آدرس نوشته می‌شود تا با تغییر فهرست نیازها صفحه بی‌صدا به نیاز دیگری نپرد
  useEffect(() => { if (!params.get("request") && requests.data?.[0]) setParams({ request: String(requests.data[0].id) }, { replace: true }); }, [params, requests.data, setParams]);
  // انتخاب‌هایی که دیگر در فهرست دیده نمی‌شوند (جست‌وجو/حداقل امتیاز) از انتخاب خارج می‌شوند
  useEffect(() => {
    if (!cands.data || cands.isPlaceholderData) return;
    const visible = new Set(cands.data.map((x) => x.supplierId));
    setPicked((s) => (s.size && [...s].some((id) => !visible.has(id)) ? new Set([...s].filter((id) => visible.has(id))) : s));
  }, [cands.data, cands.isPlaceholderData]);

  const add = useMutation({
    mutationFn: (ids: string[]) => api<{ added: number; skipped: number }>(`/requests/${requestId}/leads`, { method: "POST", body: { supplierIds: ids } }),
    onSuccess: (r, ids) => {
      for (const k of ["requests", "leads", "dashboard", "discovery", "calls"]) qc.invalidateQueries({ queryKey: [k] });
      // فقط همان‌هایی که اضافه شدند از انتخاب برمی‌دارند؛ بقیهٔ انتخاب کاربر می‌ماند
      setPicked((s) => new Set([...s].filter((id) => !ids.includes(id)))); setDetail(null);
      toast(r.added ? `${faNum(r.added)} تأمین‌کننده به پایپ‌لاین اضافه شد${r.skipped ? `؛ ${faNum(r.skipped)} مورد رد شد` : ""}` : "تأمین‌کننده‌ای اضافه نشد (قبلاً اضافه شده یا «تماس نگیرید» است)", r.added ? "success" : "info");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "افزودن انجام نشد", "danger"),
  });

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const r = req.data;

  if (requests.data?.length === 0) {
    return (
      <div className="space-y-3 text-center">
        <EmptyHint icon={<Radar size={22} />} text="نیاز باز یا در جریانی برای کشف نیست؛ اول یک نیاز ثبت کنید." />
        <Link to="/request#new" className="btn-triboon px-5 py-2.5 text-[12.5px]">ثبت نیاز جدید</Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="glass rounded-3xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          {(() => {
            const options = [...(requests.data ?? []), ...(r && !requests.data?.some((x) => x.id === r.id) ? [r] : [])].map((x) => ({ value: String(x.id), label: x.title }));
            const pick = (v: string) => v && setParams({ request: v }, { replace: true });
            // نیاز از قبل مشخص (از صفحهٔ نیاز یا لینک): عنوان تیتر ساده است و دو آیکون کنار جست‌وجو؛ بدون نیاز، انتخاب‌گر کامل
            const fixed = !!params.get("request") && !!r;
            return (
              <>
                {fixed ? (
                  <h2 className="min-w-0 truncate text-[16px] font-black text-navy-deep">{r!.title}</h2>
                ) : (
                  <div className="min-w-[220px] max-w-xs flex-1">
                    <Combobox value={String(requestId ?? "")} ariaLabel="نیاز" placeholder="انتخاب نیاز" onChange={pick} options={options} />
                  </div>
                )}
                <div className="ms-auto flex w-full items-center gap-2 sm:w-auto">
                  <div className="relative min-w-0 flex-1 sm:w-72 sm:flex-none">
                    <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در نتایج (نام یا دامنه)…" aria-label="جست‌وجو در نتایج" className="field rounded-full! py-2! pr-10! text-[12px]" />
                  </div>
                  {fixed && (
                    <HoverTip text="تغییر نیاز">
                      <span><Combobox value={String(requestId ?? "")} ariaLabel="تغییر نیاز" placeholder="انتخاب نیاز" onChange={pick} options={options} iconTrigger={<ArrowLeftRight size={14} />} /></span>
                    </HoverTip>
                  )}
                  <ScoringRunPanel profileId={profileId} onProfile={setProfileId} overrides={overrides} onOverrides={setOverrides} />
                  {r && (
                    <HoverTip align="end" text="صفحهٔ پیگیری نیاز">
                      <Link to={`/request/${r.id}`} aria-label="صفحهٔ پیگیری نیاز" className="grid size-9 place-items-center rounded-full bg-surface text-mist transition hover:bg-vio hover:text-ink"><ClipboardList size={15} /></Link>
                    </HoverTip>
                  )}
                </div>
              </>
            );
          })()}
        </div>
        {r && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-navy/8 pt-3 text-[11.5px] font-bold text-mist">
            {r.organization && <Chip tone="navy">{r.organization}</Chip>}
            {r.products.filter((p) => p.name !== r.title).map((p) => <Chip key={p.id} tone="mist">{p.name}</Chip>)}
            {r.category && <Chip tone="sky">{r.category}</Chip>}
            {r.priority && r.priority !== "medium" && <Chip tone={PRIORITY_TONE[r.priority]}>اولویت {PRIORITY_LABELS[r.priority]}</Chip>}
            {r.quantity && <span className="inline-flex items-center gap-1.5"><Package size={13} />{r.quantity}</span>}
            {r.estimatedValue ? <span className="inline-flex items-center gap-1.5"><Wallet size={13} />{fmtShort(r.estimatedValue)}</span> : null}
            {r.dueDate && <span className="inline-flex items-center gap-1.5"><CalendarClock size={13} />تحویل تا {faNum(formatJalali(isoToJalali(r.dueDate)))}</span>}
            {r.leads.total > 0 && <span className="inline-flex items-center gap-1.5"><Users size={13} />{faNum(r.leads.total)} سرنخ ({faNum(r.leads.active)} فعال{r.leads.won > 0 && `، ${faNum(r.leads.won)} توافق`})</span>}
          </div>
        )}
      </section>

      {req.data && !req.data.products.length && !req.data.categoryId && (
        <p className="text-[11px] font-bold leading-6 text-mist"><b className="block text-gold-deep">این نیاز محصول ندارد؛ پیشنهادها فقط از روی سابقهٔ تماس و توافق‌اند و ممکن است بی‌ربط باشند. برای نتیجهٔ دقیق‌تر محصول را مشخص کنید یا جست‌وجو کنید.</b></p>
      )}

      {requestId && <WebDiscovery requestId={requestId} profileId={eff.profile?.id ?? null} overrides={overrides} />}

      {cands.data?.length === 0 && <EmptyHint icon={<Radar size={22} />} text={debounced ? "در نتایج این نیاز چیزی با این جست‌وجو پیدا نشد." : "تأمین‌کنندهٔ هم‌محصول یا هم‌دسته‌ای برای این نیاز در سیستم نیست؛ از «کشف از وب» استفاده کنید."} />}

      <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
        {cands.data?.map((c) => {
          const on = picked.has(c.supplierId);
          return (
            <article key={c.supplierId} className={`glass flex items-center gap-3 rounded-2xl p-3.5 transition ${on ? "ring-2 ring-mint/50" : ""}`}>
              <button onClick={() => toggle(c.supplierId)} aria-label="انتخاب" aria-pressed={on}
                className={`grid size-6 shrink-0 place-items-center rounded-lg border-2 transition ${on ? "border-mint bg-mint text-white" : "border-navy/25 bg-panel text-transparent hover:border-mint"}`}>
                <Check size={14} />
              </button>
              <button onClick={() => setDetail(c)} className="min-w-0 flex-1 text-start">
                <div className="truncate text-[13px] font-black text-navy-deep" dir="ltr">{c.name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {c.inList && <Chip tone="growth">در لیست</Chip>}
                  {c.deals > 0 && <Chip tone="gold">{faNum(c.deals)} توافق قبلی</Chip>}
                  <span className="text-[10px] font-bold text-mist">{c.calls ? `${faNum(c.answered)} از ${faNum(c.calls)} تماس پاسخ داده` : "بدون سابقهٔ تماس"}</span>
                </div>
              </button>
              <ScoreRing score={c.score} size={44} stroke={4} />
            </article>
          );
        })}
      </div>

      {picked.size > 0 && (
        <div className="sticky bottom-24 z-30 flex justify-center lg:bottom-6">
          <button onClick={() => add.mutate([...picked])} disabled={add.isPending} className="btn-triboon px-6 py-3 text-[13px] shadow-xl">
            <ListPlus size={16} /> افزودن {faNum(picked.size)} مورد به پایپ‌لاین
          </button>
        </div>
      )}

      <Drawer open={!!detail} onClose={() => setDetail(null)}>
        {detail && (
          <>
            <header className="flex items-start justify-between gap-3 border-b border-navy/8 p-5">
              <div className="min-w-0">
                <h3 className="truncate text-[15px] font-black text-navy-deep" dir="ltr">{detail.name}</h3>
                <Link to={`/suppliers/${detail.supplierId}`} className="mt-1 flex items-center gap-1 text-[11px] font-bold text-vio hover:underline"><ExternalLink size={11} /> صفحهٔ تأمین‌کننده</Link>
              </div>
              <div className="flex items-center gap-2">
                <ScoreRing score={detail.score} size={54} />
                <DetailModeToggle />
                <button onClick={() => setDetail(null)} aria-label="بستن" className="grid size-8 place-items-center rounded-full bg-surface text-mist hover:text-navy"><X size={15} /></button>
              </div>
            </header>
            <div className="scroll-thin flex-1 space-y-4 overflow-y-auto p-5">
              <div>
                <h4 className="mb-2 text-[10.5px] font-black tracking-wide text-mist">تفکیک امتیاز</h4>
                <ScoreBreakdown bars={detail.breakdown} />
              </div>
              {detail.products.length > 0 && (
                <div>
                  <h4 className="mb-2 text-[10.5px] font-black tracking-wide text-mist">محصولات</h4>
                  <div className="flex flex-wrap gap-1.5">{detail.products.map((p) => <Chip key={p} tone="mist">{p}</Chip>)}</div>
                </div>
              )}
            </div>
            <footer className="border-t border-navy/8 p-4">
              <button onClick={() => add.mutate([detail.supplierId])} disabled={add.isPending} className="btn-triboon w-full justify-center py-3 text-[12.5px]"><ListPlus size={15} /> افزودن به پایپ‌لاین</button>
              <button onClick={() => navigate(`/pipeline?request=${requestId}`)} className="mt-2 w-full text-center text-[11px] font-extrabold text-mist hover:text-navy">رفتن به پایپ‌لاین</button>
            </footer>
          </>
        )}
      </Drawer>
    </div>
  );
}

/* ---------- کشف از وب (ترب و ...) با صف تأیید ---------- */
interface AgentLog { client: string | null; queries: string[]; sourcesVisited: string[]; steps: string[]; evidenceUrls: string[]; reason: string | null }
interface WebState {
  mode: "builtin" | "agent";
  searchQueries: string[];
  effectiveQueries: string[];
  job: { id: number; kind: string; status: "running" | "done" | "failed" | "waiting_agent" | "cancelled"; query: string; log: string[]; aiScored: boolean; profileName: string | null } | null;
  candidates: { id: number; name: string; domain: string; city: string | null; source: string; evidence: string | null; score: number; aiReason: string | null; agentLog: AgentLog | null; existing: boolean; breakdown: BreakdownItem[] | null; profile: CompanyProfileDto | null }[];
}

function WebDiscovery({ requestId, profileId, overrides }: { requestId: number; profileId: number | null; overrides: ScoringOverrides }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const q = useQuery({
    queryKey: ["discovery", requestId],
    queryFn: () => api<WebState>(`/discovery/${requestId}`),
    refetchInterval: (query) => { const d = query.state.data; return d?.job?.status === "running" ? 2000 : d?.job?.status === "waiting_agent" || d?.candidates.some((c) => c.profile?.status === "pending") ? 5000 : false; },
  });
  useEffect(() => setPicked(new Set()), [requestId]);
  const [runMode, setRunMode] = useState<"builtin" | "agent" | null>(null);
  const [queryText, setQueryText] = useState("");
  const [vague, setVague] = useState<string | null>(null);
  const savedQueries = (q.data?.searchQueries ?? []).join("\n");
  useEffect(() => { setQueryText(savedQueries); setVague(null); }, [requestId, savedQueries]);
  const start = useMutation({
    mutationFn: async (force: boolean) => {
      // عبارت‌های تغییرکرده اول ذخیره می‌شوند تا همین اجرا و اجراهای بعد با آن‌ها باشد
      if (queryText.trim() !== savedQueries) await api(`/discovery/${requestId}/queries`, { method: "PUT", body: { queries: queryText.split("\n") } });
      return api("/discovery/start", { method: "POST", body: { requestId, profileId, force, ...(runMode ? { mode: runMode } : {}), ...(hasOverrides(overrides) ? { overrides } : {}) } });
    },
    onSuccess: () => { setVague(null); return qc.invalidateQueries({ queryKey: ["discovery", requestId] }); },
    onError: (e) => {
      if (e instanceof ApiError && e.body?.needsDetail) { setVague(e.message); return; }
      toast(e instanceof ApiError ? e.message : "شروع نشد", "danger");
    },
  });
  const suggest = useMutation({
    mutationFn: () => api<{ queries: string[]; specific: boolean; reason: string | null; source?: string }>(`/discovery/${requestId}/suggest-queries`, { method: "POST", body: {} }),
    onSuccess: (r) => {
      setQueryText(r.queries.join("\n")); setVague(r.specific ? null : `این نیاز برای جست‌وجو مبهم است${r.reason ? `: ${r.reason}` : ""}`);
      if (r.source === "rule") toast("مدل هوش مصنوعی در دسترس نیست؛ عبارت‌ها از روی عنوان و محصول نیاز ساخته شد", "info");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "پیشنهاد ساخته نشد", "danger"),
  });
  const rescore = useMutation({
    mutationFn: () => api<{ rescored: number; hidden: number; profile: string }>(`/discovery/${requestId}/rescore`, { method: "POST", body: { profileId, ...(hasOverrides(overrides) ? { overrides } : {}) } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["discovery", requestId] }); toast(`${faNum(r.rescored)} کاندید با «${r.profile}» دوباره امتیاز گرفت${r.hidden ? ` · ${faNum(r.hidden)} مورد فیلتر را رد کرد (امتیاز ۰)` : ""}`, "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "امتیازدهی دوباره انجام نشد", "danger"),
  });
  const confirm = useConfirm();
  const askReject = async () => {
    if (await confirm.yes({ title: `${faNum(picked.size)} فروشگاه رد شود؟`, message: "برای این نیاز دوباره پیشنهاد نمی‌شوند.", confirmLabel: "بله، رد شود", danger: true })) decide.mutate("reject");
  };
  const [openWhy, setOpenWhy] = useState<number | null>(null);
  const [openProfile, setOpenProfile] = useState<number | null>(null);
  const decide = useMutation({
    // سرور هر بار حداکثر ۱۰۰ مورد می‌پذیرد؛ انتخاب بزرگ دسته‌دسته فرستاده می‌شود
    mutationFn: async (action: "approve" | "reject") => {
      const ids = [...picked];
      const total = { decided: 0, leadsCreated: 0, skippedDnc: 0 };
      for (let i = 0; i < ids.length; i += 100) {
        const r = await api<{ decided: number; leadsCreated: number; skippedDnc?: number }>("/discovery/decide", { method: "POST", body: { ids: ids.slice(i, i + 100), action } });
        total.decided += r.decided; total.leadsCreated += r.leadsCreated; total.skippedDnc += r.skippedDnc ?? 0;
      }
      return total;
    },
    onSuccess: (r, action) => {
      for (const k of ["discovery", "requests", "leads", "dashboard", "calls"]) qc.invalidateQueries({ queryKey: [k] });
      setPicked(new Set());
      toast(action === "approve" ? `${faNum(r.leadsCreated)} سرنخ به پایپ‌لاین اضافه شد${r.skippedDnc ? `؛ ${faNum(r.skippedDnc)} مورد «تماس نگیرید» بود` : ""}` : `${faNum(r.decided)} مورد از صف حذف شد`, "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const job = q.data?.job;
  const running = job?.status === "running";
  const waiting = job?.status === "waiting_agent";
  const agentMode = (runMode ?? q.data?.mode) === "agent";
  const cancelTask = useMutation({
    mutationFn: () => api(job!.status === "running" ? `/discovery/jobs/${job!.id}/cancel` : `/discovery/tasks/${job!.id}/cancel`, { method: "POST", body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["discovery", requestId] }),
    onError: (e) => toast(e instanceof ApiError ? e.message : "لغو نشد", "danger"),
  });
  const [openLog, setOpenLog] = useState<number | null>(null);
  const cands = q.data?.candidates ?? [];
  const toggle = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <section className="glass space-y-3 rounded-3xl p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-3">
        <span className="grid size-8 place-items-center rounded-xl bg-vio/10 text-vio"><Globe size={16} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-black text-navy-deep">کشف از وب</h3>
          <p className="text-[10.5px] font-bold text-mist">فروشگاه‌های آنلاین فروشندهٔ این نیاز از منبع‌های فعال پیدا و برای تأیید شما در صف گذاشته می‌شوند.</p>
        </div>
      </header>

      <div className="rounded-2xl bg-surface/50 p-3">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <label htmlFor="search-queries" className="text-[11.5px] font-black text-navy-deep">عبارت‌های جست‌وجو</label>
          <span className="text-[10.5px] font-bold text-mist">هر خط یک عبارت، حداکثر ۴ تا. خالی بماند، خودکار ساخته می‌شود.</span>
          <span className="ms-auto"><HoverTip text="عنوان و توضیحات نیاز را به مدل هوش مصنوعی می‌دهد و ۲ تا ۴ عبارت جست‌وجوی دقیق برای ترب و گوگل می‌سازد و در کادر زیر می‌گذارد. ذخیره نمی‌کند؛ می‌توانید ویرایش کنید و بعد «شروع کشف» را بزنید. اگر مدل تنظیم نباشد، از روی عنوان و محصول نیاز ساخته می‌شود."><button type="button" onClick={() => suggest.mutate()} disabled={suggest.isPending} className="btn-ghost px-3 py-1 text-[11px] disabled:opacity-60"><Sparkles size={12} /> {suggest.isPending ? "در حال ساخت…" : "پیشنهاد با هوش مصنوعی"}</button></HoverTip></span>
        </div>
        <textarea id="search-queries" rows={3} value={queryText} onChange={(e) => setQueryText(e.target.value)} className="field text-[12px]" placeholder={(q.data?.effectiveQueries ?? []).length ? `خودکار، مثلاً:\n${(q.data?.effectiveQueries ?? []).join("\n")}` : "هر خط یک عبارت"} />
        {vague && (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-gold/12 px-3 py-2 text-[11.5px] font-bold text-gold-deep">
            <span className="min-w-0 flex-1">{vague}. عبارت دقیق بنویسید.</span>
            <button type="button" onClick={() => start.mutate(true)} disabled={start.isPending} className="font-black underline">اجرا با همین عبارت</button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-navy/5 p-0.5 text-[11px] font-black" role="group" aria-label="روش کشف">
          {([["builtin", "خودکار", "سیستم خودش از منبع‌های فعال پروفایل می‌گردد و امتیاز می‌دهد. نتیجه چند دقیقه بعد در صف تأیید است."], ["agent", "دستیار من", "دستیار هوش مصنوعی خودتان (Claude، ChatGPT یا Gemini که به MCP وصل است) جست‌وجو را انجام می‌دهد. بعد از زدن دکمه در همان دستیار بگویید «وظایف کشف باز را انجام بده». نتیجه و شرح روش کارش در صف تأیید می‌آید."]] as const).map(([m, label, tip]) => (
            <HoverTip key={m} text={tip}><button type="button" aria-pressed={(runMode ?? q.data?.mode) === m} onClick={() => setRunMode(m)} className={`rounded-lg px-3 py-1.5 transition ${(runMode ?? q.data?.mode) === m ? "bg-panel text-navy-deep shadow-sm ring-1 ring-navy/10" : "text-mist hover:text-navy"}`}>{label}</button></HoverTip>
          ))}
        </div>
        <p className="min-w-0 basis-full text-[10.5px] font-bold leading-5 text-mist sm:basis-auto sm:flex-1">
          {agentMode ? "دستیار هوش مصنوعی خودتان (Claude، ChatGPT یا Gemini) جست‌وجو را انجام می‌دهد." : "سیستم خودش از منبع‌های فعال (در «سفارشی‌سازی» دیده می‌شوند) می‌گردد و نتیجه چند دقیقه بعد در صف تأیید است."}
        </p>
        {(waiting || running) && <button onClick={() => cancelTask.mutate()} disabled={cancelTask.isPending} className="px-3 py-2 text-[11.5px] font-black text-rose-deep">{waiting ? "لغو وظیفه" : "لغو کشف"}</button>}
        <button onClick={() => start.mutate(false)} disabled={running || waiting || start.isPending} className="btn-triboon px-5 py-2.5 text-[12.5px] disabled:opacity-60">
          {running ? <><Loader2 size={14} className="animate-spin" /> در حال کشف…</>
            : waiting ? <><Loader2 size={14} className="animate-spin" /> منتظر ایجنت…</>
            : <><Radar size={14} /> {agentMode ? "درخواست کشف از ایجنت" : job ? "کشف دوباره" : "شروع کشف"}</>}
        </button>
      </div>

      {agentMode && (waiting || !job) && (
        <p className="rounded-2xl bg-vio/8 px-4 py-3 text-[11.5px] font-bold leading-6 text-navy">
          حالت «ایجنت کاربر» فعال است: بعد از زدن دکمه، در Claude/ChatGPT/Gemini خودتان (که به MCP وصل است) بگویید «وظایف کشف باز را انجام بده» یا پرامپت <b dir="ltr">discover_suppliers</b> را اجرا کنید. نتیجه و شرح روش کار همین‌جا در صف تأیید می‌آید.
        </p>
      )}
      {job && job.log.length > 0 && (
        <ul className="space-y-0.5 text-[10.5px] font-bold text-mist">{job.log.map((l, i) => <li key={i}>• {l}</li>)}</ul>
      )}
      {job?.status === "failed" && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">کشف ناموفق بود{job.log.length ? "؛ دلیلش بالاست" : ""}.</p>}
      {job?.status === "cancelled" && <p className="rounded-xl bg-surface px-3 py-2 text-[11.5px] font-bold text-mist">کشف لغو شد.</p>}

      {cands.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold text-navy">
            <button onClick={() => setPicked(picked.size === cands.length ? new Set() : new Set(cands.map((c) => c.id)))} className="text-mint-deep hover:underline">{picked.size === cands.length ? "لغو انتخاب همه" : "انتخاب همه"}</button>
            <span className="text-mist">{faNum(cands.length)} فروشگاه در انتظار تأیید{job?.profileName && ` · امتیاز با «${job.profileName}»`}</span>
            <button onClick={() => rescore.mutate()} disabled={rescore.isPending} className="rounded-full bg-surface px-3 py-1 text-[10.5px] font-extrabold text-navy hover:bg-surface/70 disabled:opacity-50" title="بدون جست‌وجوی دوباره، با پروفایل و تنظیم فعلی بالا">{rescore.isPending ? "در حال محاسبه…" : "امتیازدهی دوباره با تنظیم فعلی"}</button>
            {picked.size > 0 && (
              <span className="ms-auto flex gap-2">
                <button onClick={() => decide.mutate("approve")} disabled={decide.isPending} className="btn-triboon px-4 py-1.5 text-[11.5px]"><Check size={13} /> تأیید {faNum(picked.size)} مورد</button>
                <button onClick={() => void askReject()} disabled={decide.isPending} className="btn-ghost px-3 py-1.5 text-[11.5px]"><X size={13} /> رد</button>
              </span>
            )}
          </div>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {cands.map((c) => {
              const on = picked.has(c.id);
              return (
                <article key={c.id} className={`light-inset flex items-start gap-3 rounded-2xl p-3 transition ${on ? "ring-2 ring-mint/50" : ""}`}>
                  <button onClick={() => toggle(c.id)} aria-pressed={on} aria-label="انتخاب"
                    className={`mt-0.5 grid size-5.5 shrink-0 place-items-center rounded-lg border-2 transition ${on ? "border-mint bg-mint text-white" : "border-navy/25 bg-panel text-transparent hover:border-mint"}`}><Check size={13} /></button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <a href={`https://${c.domain}`} target="_blank" rel="noopener noreferrer" className="truncate text-[12.5px] font-black text-navy-deep hover:underline" dir="ltr">{c.domain}</a>
                      <ExternalLink size={10} className="shrink-0 text-mist" />
                    </div>
                    <p className="truncate text-[10.5px] font-bold text-mist">{c.name}{c.city ? ` · ${c.city}` : ""}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {c.source.split("+").map((src) => (
                        <Chip key={src} tone="vio"><span className="inline-flex items-center gap-1"><SourceLogo source={src === "serpapi" ? "google" : src} size={13} />{sourceLabel(src)}</span></Chip>
                      ))}
                      {c.existing && <Chip tone="gold">قبلاً در سیستم</Chip>}
                      {c.breakdown && c.breakdown.length > 0 && <button onClick={() => setOpenWhy(openWhy === c.id ? null : c.id)} className="rounded-full bg-mint/10 px-2 py-0.5 text-[10px] font-extrabold text-mint-deep hover:bg-mint/15">چرا این امتیاز؟</button>}
                      {c.agentLog && <button onClick={() => setOpenLog(openLog === c.id ? null : c.id)} className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-extrabold text-mist hover:text-navy">چطور پیدا شد؟</button>}
                    </div>
                    {openLog === c.id && c.agentLog && (
                      <div className="mt-2 space-y-1 rounded-xl bg-surface/60 p-2.5 text-[10.5px] font-bold leading-5 text-navy">
                        <div><b>ایجنت:</b> {c.agentLog.client ?? "—"}</div>
                        <div><b>جست‌وجوها:</b> {c.agentLog.queries.join("، ")}</div>
                        {c.agentLog.sourcesVisited.length > 0 && <div><b>منبع‌ها:</b> <span dir="ltr">{c.agentLog.sourcesVisited.join(" · ")}</span></div>}
                        <ol className="list-decimal ps-4">{c.agentLog.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
                        {c.agentLog.evidenceUrls.map((u) => <a key={u} href={u} target="_blank" rel="noopener noreferrer" dir="ltr" className="block truncate text-vio hover:underline">{u}</a>)}
                      </div>
                    )}
                    {openWhy === c.id && c.breakdown && <div className="mt-2 rounded-xl bg-surface/60 p-3"><ScoreBreakdown bars={barsFrom(c.breakdown)} compact /></div>}
                    {c.aiReason && <p className="mt-1 flex items-start gap-1 text-[10.5px] font-bold text-navy/80"><Sparkles size={11} className="mt-0.5 shrink-0 text-mint" /> {c.aiReason}</p>}
                    {c.profile && (
                      <div className="mt-1.5">
                        <button type="button" aria-expanded={openProfile === c.id} onClick={() => setOpenProfile(openProfile === c.id ? null : c.id)} className="text-[10.5px] font-extrabold text-mint-deep hover:underline">{openProfile === c.id ? "بستن معرفی شرکت" : c.profile.status === "pending" ? "در حال تحقیق…" : "معرفی شرکت و تماس‌ها"}</button>
                        {openProfile === c.id && <div className="mt-2 rounded-xl bg-surface/60 p-3"><CompanyProfile profile={c.profile} /></div>}
                      </div>
                    )}
                  </div>
                  <ScoreRing score={c.score} size={38} stroke={3.5} />
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
