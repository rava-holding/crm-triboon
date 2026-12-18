import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type SyntheticEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SEO_ANALYSIS_SITE_CAPS,
  SEO_EXECUTION_MODES,
  SEO_LEGACY_SETTING_HINTS,
  SEO_ORCHESTRATOR_MODES,
  type SeoExecutionMode,
  type SeoOrchestratorMode,
  type SeoToolCategory,
  type SeoToolRegistryState,
  type SettingDto,
  diffSeoToolRegistryPatch,
  SEO_TOOL_CATEGORIES,
  faNum,
  fmtDate,
  fmtTime,
} from "@triboon/shared";
import {
  ChevronDown,
  CircleCheck,
  CircleX,
  ExternalLink,
  Loader2,
  Sparkles,
  Zap,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { Switch } from "./controls";

type ConnectionState = "ok" | "needs_key" | "error" | "untested";
type ReadinessState = "ready" | "not_ready";

type HubTool = {
  id: string;
  category: SeoToolCategory;
  categoryLabel: string;
  labelFa: string;
  purposeFa: string;
  costKind: string;
  costNoteFa: string;
  signal?: string;
  enabled: boolean;
  operational: boolean;
  operationalStatus: string;
  priority: number;
  keyConfigured: boolean;
  connection: ConnectionState;
  readiness: ReadinessState;
  needsSecretKey?: string;
  docsUrl?: string;
  keyHelpUrl?: string;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
};

type SearchUsage = {
  used: number;
  cap: number;
  from: string | null;
  today: number;
  month: number;
  /** موجودی زندهٔ اکانت Serper (GET /account) */
  balance: number | null;
};

type HubDto = {
  registry: SeoToolRegistryState;
  executionModeWiredToDiscovery: boolean;
  summary: {
    enabledCount: number;
    totalCount: number;
    connection: Record<ConnectionState, number>;
    readiness: { ready: number; not_ready: number };
  };
  orchestratorPlan: { mode: SeoOrchestratorMode; onPage: string[]; offPage: string[]; technical: string[] };
  aiProviderReady: boolean;
  aiProviderName: string | null;
  searchProvider: string;
  searchUsage: SearchUsage;
  tools: HubTool[];
  categories: Record<SeoToolCategory, string>;
};

const TAB_ORDER: SeoToolCategory[] = ["on_page", "off_page", "technical"];

const EXEC_FA: Record<SeoExecutionMode, string> = {
  on_demand: "فقط به درخواست کاربر",
  automatic: "خودکار در کشف (فاز بعد)",
};

const MODE_FA: Record<SeoOrchestratorMode, string> = {
  smart: "هوشمند",
  comprehensive: "جامع",
  manual: "دستی",
};

const CONN_FA: Record<ConnectionState, string> = {
  ok: "متصل",
  needs_key: "نیاز به کلید",
  error: "خطا",
  untested: "تست نشده",
};

const READINESS_FA: Record<ReadinessState, string> = {
  ready: "آمادهٔ استفاده",
  not_ready: "نام آماده",
};

const COST_FA: Record<string, string> = {
  free: "رایگان",
  credit: "اعتبار",
  quota: "سهمیه",
};

function Badge({ tone, children }: { tone: "mint" | "gold" | "rose" | "mist" | "navy" | "growth"; children: React.ReactNode }) {
  const cls =
    tone === "growth"
      ? "bg-growth/15 text-growth-deep"
      : tone === "mint"
      ? "bg-mint/12 text-mint-deep"
      : tone === "gold"
        ? "bg-gold/15 text-gold-deep"
        : tone === "rose"
          ? "bg-rose-soft/15 text-rose-soft"
          : tone === "navy"
            ? "bg-navy/8 text-navy-deep"
            : "bg-surface text-mist";
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${cls}`}>{children}</span>;
}

function connectionTone(c: ConnectionState): "growth" | "gold" | "rose" | "mist" {
  if (c === "ok") return "growth";
  if (c === "needs_key") return "gold";
  if (c === "error") return "rose";
  return "mist";
}

const AUTOFILL_INPUT_TYPES = new Set(["insertReplacementText", "insertFromPasswordManager"]);

function CardSecretKey({
  setting,
  editable,
  helpUrl,
}: {
  setting: SettingDto | undefined;
  editable: boolean;
  helpUrl?: string;
}) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [userEntered, setUserEntered] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = setting ? `seo-hub-key-${setting.def.key.replace(/\./g, "-")}` : "seo-hub-key";

  useEffect(() => {
    setEditing(false);
    setValue("");
    setUserEntered(false);
  }, [setting?.isSet, setting?.def.key]);

  const save = useMutation({
    mutationFn: (v: string | null) =>
      setting ? api(`/settings/${setting.def.key}`, { method: "PUT", body: { value: v } }) : Promise.reject(),
    onSuccess: () => {
      setEditing(false);
      setValue("");
      setUserEntered(false);
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["seo-tools-hub"] });
      toast("کلید ذخیره شد", "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره کلید انجام نشد", "danger"),
  });

  const openEditor = () => {
    setEditing(true);
    setValue("");
    setUserEntered(false);
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.readOnly = true;
      el.focus();
    });
  };

  const acceptInput = (e: SyntheticEvent<HTMLInputElement>) => {
    const it = (e.nativeEvent as InputEvent).inputType;
    if (it && AUTOFILL_INPUT_TYPES.has(it)) {
      setValue("");
      setUserEntered(false);
      return;
    }
    const v = e.currentTarget.value;
    setValue(v);
    setUserEntered(true);
  };

  if (!setting) return null;
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-navy/8 bg-surface/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-black text-navy-deep">{setting.def.label}</span>
        {helpUrl && (
          <a href={helpUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[10px] font-extrabold text-mint-deep">
            راهنمای کلید <ExternalLink size={11} />
          </a>
        )}
      </div>
      <p className="text-[10px] font-bold leading-5 text-mist">{setting.def.hint}</p>
      <p className="text-[10.5px] font-extrabold text-navy-deep">
        وضعیت کلید:{" "}
        <span className={setting.isSet ? "text-growth-deep" : "text-mist"}>{setting.isSet ? "ذخیره شده" : "ذخیره نشده"}</span>
      </p>
      {!editing ? (
        <button type="button" disabled={!editable} className="btn-ghost px-3 py-1 text-[10.5px] disabled:opacity-50" onClick={openEditor}>
          {setting.isSet ? "تغییر کلید" : "افزودن کلید"}
        </button>
      ) : (
        <>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            dir="ltr"
            readOnly
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            data-1p-ignore="true"
            data-lpignore="true"
            data-form-type="other"
            data-bwignore="true"
            aria-label={setting.def.label}
            className="field text-left text-[12px] [-webkit-text-security:disc]"
            placeholder="کلید API را دستی وارد کنید"
            value={value}
            onFocus={() => { if (inputRef.current) inputRef.current.readOnly = false; }}
            onBeforeInput={(e) => {
              const it = (e.nativeEvent as InputEvent).inputType;
              if (it && AUTOFILL_INPUT_TYPES.has(it)) e.preventDefault();
            }}
            onInput={acceptInput}
            onChange={acceptInput}
            disabled={!editable || save.isPending}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!editable || !userEntered || !value.trim() || save.isPending}
              className="btn-ghost px-3 py-1 text-[10.5px] disabled:opacity-50"
              onClick={() => value.trim() && save.mutate(value.trim())}
            >
              ذخیره کلید
            </button>
            <button type="button" disabled={save.isPending} className="btn-ghost px-3 py-1 text-[10.5px]" onClick={() => { setEditing(false); setValue(""); setUserEntered(false); }}>
              انصراف
            </button>
            {setting.isSet && (
              <button
                type="button"
                disabled={!editable || save.isPending}
                className="btn-ghost px-3 py-1 text-[10.5px] text-rose-soft disabled:opacity-50"
                onClick={() => save.mutate(null)}
              >
                پاک کردن
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ToolCard({
  tool,
  editable,
  catOn,
  reg,
  settingByKey,
  searchUsage,
  searchProvider,
  onToggle,
  onTest,
  testingId,
  testResult,
  lastTestedId,
  psiLighthouseOn,
  onToggleLighthouse,
}: {
  tool: HubTool;
  editable: boolean;
  catOn: boolean;
  reg: SeoToolRegistryState;
  settingByKey: Map<string, SettingDto>;
  searchUsage?: SearchUsage;
  searchProvider?: string;
  onToggle: (id: string, on: boolean) => void;
  onTest: (id: string, paid?: boolean) => void;
  testingId: string | null;
  testResult: { id: string; ok: boolean; message: string } | null;
  lastTestedId: string | null;
  psiLighthouseOn?: boolean;
  onToggleLighthouse?: (on: boolean) => void;
}) {
  const switchDisabled = !editable || !catOn || !tool.operational || tool.operationalStatus === "blocked";
  const registryOn = reg.tools[tool.id]?.enabled === true;
  const isSerper = tool.id === "serper_search";
  const secretKey = tool.needsSecretKey ?? (isSerper ? "discovery.webSearchKey" : undefined);

  return (
    <article className="rounded-2xl border border-navy/8 bg-panel/60 p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h4 className="text-[13px] font-black text-navy-deep">{tool.labelFa}</h4>
          <p className="mt-1 text-[10.5px] font-bold leading-6 text-mist">{tool.purposeFa}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-extrabold text-mist">فعال</span>
          <Switch
            on={registryOn}
            disabled={switchDisabled}
            label={`فعال بودن ${tool.labelFa}`}
            onChange={(v) => onToggle(tool.id, v)}
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Badge tone={registryOn ? "growth" : "mist"}>{registryOn ? "روشن" : "خاموش"}</Badge>
        <Badge tone={connectionTone(tool.connection)}>اتصال: {CONN_FA[tool.connection]}</Badge>
        <Badge tone={tool.readiness === "ready" ? "growth" : "gold"}>{READINESS_FA[tool.readiness]}</Badge>
        <Badge tone="navy">{COST_FA[tool.costKind] ?? tool.costKind}</Badge>
      </div>

      <p className="mt-2 text-[10px] font-bold text-mist">{tool.costNoteFa}</p>

      {tool.id === "google_psi" && onToggleLighthouse !== undefined && (
        <label className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-navy/6 bg-surface/40 px-3 py-2">
          <span className="text-[10.5px] font-extrabold text-navy">Lighthouse (همان پاسخ PSI)</span>
          <Switch
            on={psiLighthouseOn === true}
            disabled={switchDisabled || !registryOn}
            label="Lighthouse از PSI"
            onChange={onToggleLighthouse}
          />
        </label>
      )}

      {isSerper && searchUsage && (
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl border border-navy/6 bg-surface/40 p-3 text-[10px] font-bold text-navy">
          <dt className="text-mist">ارائه‌دهنده</dt>
          <dd>{searchProvider || "—"}</dd>
          <dt className="text-mist">امروز (اعتبار)</dt>
          <dd>{faNum(searchUsage.today)}</dd>
          <dt className="text-mist">این ماه</dt>
          <dd>{faNum(searchUsage.month)}</dd>
          <dt className="text-mist">موجودی Serper</dt>
          <dd className="font-black text-growth-deep">
            {searchUsage.balance != null ? faNum(searchUsage.balance) : "—"}
          </dd>
          {searchUsage.cap > 0 && (
            <>
              <dt className="text-mist">سقف داخلی تریبون</dt>
              <dd>
                {faNum(searchUsage.used)} / {faNum(searchUsage.cap)}
              </dd>
            </>
          )}
        </dl>
      )}

      {secretKey && <CardSecretKey setting={settingByKey.get(secretKey)} editable={editable} helpUrl={tool.keyHelpUrl} />}

      {tool.lastErrorMessage && (
        <p className="mt-3 rounded-xl border border-rose-soft/20 bg-rose-soft/8 px-3 py-2 text-[10px] font-bold leading-5 text-rose-soft">
          آخرین خطا
          {tool.lastErrorAt ? ` (${fmtDate(new Date(tool.lastErrorAt))} ${fmtTime(new Date(tool.lastErrorAt))})` : ""}: {tool.lastErrorMessage}
        </p>
      )}

      {tool.lastOkAt && (
        <p className="mt-2 text-[10px] font-bold text-growth-deep">
          آخرین تست موفق: {fmtDate(new Date(tool.lastOkAt))} {fmtTime(new Date(tool.lastOkAt))}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!editable || !tool.operational || testingId === tool.id}
          className="btn-primary px-3 py-1.5 text-[10.5px] disabled:opacity-50"
          onClick={() => onTest(tool.id, isSerper)}
        >
          {testingId === tool.id ? <Loader2 size={14} className="animate-spin" /> : "تست اتصال"}
        </button>
        {tool.docsUrl && (
          <a href={tool.docsUrl} target="_blank" rel="noreferrer" className="btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-[10.5px]">
            مستندات <ExternalLink size={11} />
          </a>
        )}
        {testResult && testResult.id === tool.id && lastTestedId === tool.id && (
          <span className={`flex items-center gap-1 text-[10px] font-extrabold ${testResult.ok ? "text-growth-deep" : "text-rose-soft"}`}>
            {testResult.ok ? <CircleCheck size={12} /> : <CircleX size={12} />}
            {testResult.message}
          </span>
        )}
      </div>

      {tool.operationalStatus === "blocked" && (
        <p className="mt-2 text-[10px] font-bold text-mist">این ابزار هنوز برای استفاده در تحلیل فعال نیست.</p>
      )}

      <details className="mt-3 rounded-xl border border-navy/6 bg-surface/30">
        <summary className="cursor-pointer list-none px-3 py-2 text-[10.5px] font-extrabold text-navy">
          تنظیمات پیشرفته این ابزار
        </summary>
        <ToolAdvancedMeta className="space-y-1 border-t border-navy/6 px-3 py-2 text-[10px] font-bold leading-5 text-mist" tool={tool} reg={reg} />
      </details>
    </article>
  );
}

function ToolAdvancedMeta({ className, tool, reg }: { className: string; tool: HubTool; reg: SeoToolRegistryState }) {
  return (
    <div className={className}>
      <p>
        شناسه: <span dir="ltr">{tool.id}</span> · اولویت: {faNum(tool.priority)}
        {tool.signal ? ` · سیگنال: ${tool.signal}` : ""}
      </p>
      {tool.id === "ahrefs_dr" && <p>نسخهٔ DR در رجیستری: {reg.ahrefsDrVersion}</p>}
      {tool.id === "playwright_render" && <p>وابسته به متغیر محیطی RENDER_ENABLED روی سرور API</p>}
      {tool.id === "crawlee_crawl" && <p>خزش با safeFetch و سقف صفحهٔ onPageMaxPages ({faNum(reg.onPageMaxPages)})</p>}
    </div>
  );
}

export function SeoToolHub({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<SeoToolCategory>("on_page");
  const [testMsg, setTestMsg] = useState<{ id: string; ok: boolean; message: string } | null>(null);
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: () => api<SettingDto[]>("/settings") });
  const hub = useQuery({ queryKey: ["seo-tools-hub"], queryFn: () => api<HubDto>("/integrations/seo-tools") });
  const [draft, setDraft] = useState<SeoToolRegistryState | null>(null);
  const draftRef = useRef<SeoToolRegistryState | null>(null);
  const pendingSaveRef = useRef<SeoToolRegistryState | null>(null);
  const saveBaseRef = useRef<SeoToolRegistryState | null>(null);
  const drainingSaveRef = useRef(false);
  const [savePending, setSavePending] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  const serverReg = useMemo(() => {
    if (!hub.data) return null;
    return { ...hub.data.registry, executionMode: "on_demand" as const };
  }, [hub.data]);

  useEffect(() => {
    if (!serverReg) return;
    if (!saveBaseRef.current && !draftRef.current) {
      saveBaseRef.current = structuredClone(serverReg);
    }
  }, [serverReg]);

  const patchHasChanges = (patch: Partial<SeoToolRegistryState>) =>
    !!(patch.tools && Object.keys(patch.tools).length) ||
    !!(patch.categories && SEO_TOOL_CATEGORIES.some((c) => patch.categories![c] !== undefined)) ||
    patch.orchestratorMode != null ||
    patch.onPageMaxPages != null ||
    patch.analysisSiteCap != null ||
    patch.ahrefsDrVersion != null;

  const drainRegistrySaves = useCallback(async () => {
    if (drainingSaveRef.current) return;
    drainingSaveRef.current = true;
    setSavePending(true);
    try {
      while (pendingSaveRef.current) {
        const snapshot = pendingSaveRef.current;
        pendingSaveRef.current = null;
        const base = saveBaseRef.current ?? snapshot;
        const patch = diffSeoToolRegistryPatch(base, snapshot);
        if (!patchHasChanges(patch)) continue;
        try {
          await api("/settings/seo.toolRegistry", {
            method: "PUT",
            body: { merge: true, value: JSON.stringify(patch) },
          });
          setSaveError(null);
          const fresh = await api<HubDto>("/integrations/seo-tools");
          const synced = { ...fresh.registry, executionMode: "on_demand" as const };
          saveBaseRef.current = structuredClone(synced);
          if (draftRef.current === snapshot) {
            draftRef.current = synced;
            setDraft(synced);
          }
          await qc.invalidateQueries({ queryKey: ["seo-tools-hub"] });
          await qc.invalidateQueries({ queryKey: ["settings"] });
        } catch (e) {
          setSaveError(e);
          draftRef.current = null;
          setDraft(null);
          saveBaseRef.current = serverReg ? structuredClone(serverReg) : null;
          pendingSaveRef.current = null;
          break;
        }
      }
    } finally {
      drainingSaveRef.current = false;
      const more = pendingSaveRef.current !== null;
      setSavePending(more);
      if (more) void drainRegistrySaves();
    }
  }, [qc, serverReg]);

  const patch = useCallback(
    (next: SeoToolRegistryState) => {
      if (!editable) return;
      const frozen = { ...next, executionMode: "on_demand" as const, customized: true };
      draftRef.current = frozen;
      setDraft(frozen);
      pendingSaveRef.current = frozen;
      setSavePending(true);
      void drainRegistrySaves();
    },
    [editable, drainRegistrySaves],
  );

  const setCategory = useCallback(
    (cat: SeoToolCategory, on: boolean) => {
      const base = draftRef.current ?? serverReg;
      if (!base) return;
      patch({ ...base, categories: { ...base.categories, [cat]: on } });
    },
    [patch, serverReg],
  );

  const setTool = useCallback(
    (id: string, enabled: boolean) => {
      const base = draftRef.current ?? serverReg;
      if (!base) return;
      let tools = { ...base.tools };
      if (id === "google_lighthouse" && enabled) {
        tools = {
          ...tools,
          google_psi: { ...tools.google_psi, enabled: true },
          google_lighthouse: { ...tools.google_lighthouse, enabled: true },
        };
      } else if (id === "google_psi" && !enabled) {
        tools = {
          ...tools,
          google_psi: { ...tools.google_psi, enabled: false },
          google_lighthouse: { ...tools.google_lighthouse, enabled: false },
        };
      } else {
        tools = { ...tools, [id]: { ...tools[id], enabled } };
      }
      patch({ ...base, tools });
    },
    [patch, serverReg],
  );

  const test = useMutation({
    mutationFn: ({ id, confirmPaid }: { id: string; confirmPaid?: boolean }) =>
      api<{ ok: boolean; message: string; ms?: number }>(`/integrations/seo-tools/${encodeURIComponent(id)}/test`, {
        method: "POST",
        body: confirmPaid ? { confirmPaid: true } : {},
      }),
    onSuccess: (res, { id }) => {
      setTestMsg({ id, ok: res.ok, message: res.message });
      qc.invalidateQueries({ queryKey: ["seo-tools-hub"] });
    },
  });

  const settingByKey = useMemo(() => {
    const m = new Map<string, SettingDto>();
    for (const s of settingsQ.data ?? []) m.set(s.def.key, s);
    return m;
  }, [settingsQ.data]);

  if (hub.isPending || settingsQ.isPending) {
    return <p className="py-8 text-center text-[12px] font-bold text-mist">در حال بارگذاری مرکز ابزار…</p>;
  }
  if (hub.isError) return <p className="text-[12px] font-extrabold text-rose-soft">{(hub.error as Error).message}</p>;

  const data = hub.data!;
  const reg = draft ?? serverReg!;

  const runTest = (id: string, needsPaidConfirm?: boolean) => {
    if (needsPaidConfirm) {
      const ok = window.confirm("این تست یک اعتبار جست‌وجوی وب مصرف می‌کند. ادامه می‌دهید؟");
      if (!ok) return;
      test.mutate({ id, confirmPaid: true });
    } else {
      test.mutate({ id });
    }
  };

  const catOn = reg.categories[tab];
  const tabTools = data.tools.filter((t) => t.category === tab && t.id !== "google_lighthouse");
  const lighthouseOn = reg.tools.google_lighthouse?.enabled === true;

  return (
    <section className="space-y-5">
      <header className="glass rounded-3xl p-4 sm:p-5">
        <h2 className="text-[16px] font-black text-navy-deep">مرکز مدیریت ابزارهای سئو</h2>
        <p className="mt-2 max-w-2xl text-[11px] font-bold leading-6 text-mist">
          روشن بودن ابزار فقط برای تحلیل درخواستی است و اجرای خودکار در کشف را فعال نمی‌کند. گزارش و شواهد زبانی از Provider هوش
          مصنوعی فعال پنل تولید می‌شود.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass rounded-2xl p-4">
          <p className="text-[10px] font-black text-mist">ابزارهای روشن</p>
          <p className="mt-1 text-[20px] font-black text-navy-deep">
            {faNum(data.summary.enabledCount)} <span className="text-[13px] font-bold text-mist">از {faNum(data.summary.totalCount)}</span>
          </p>
        </div>
        <div className="glass rounded-2xl p-4">
          <p className="text-[10px] font-black text-mist">اتصال</p>
          <p className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-extrabold">
            <Badge tone="growth">{faNum(data.summary.connection.ok)} متصل</Badge>
            <Badge tone="gold">{faNum(data.summary.connection.needs_key)} کلید</Badge>
            <Badge tone="rose">{faNum(data.summary.connection.error)} خطا</Badge>
            <Badge tone="mist">{faNum(data.summary.connection.untested)} تست نشده</Badge>
          </p>
        </div>
        <div className="glass rounded-2xl p-4">
          <p className="text-[10px] font-black text-mist">آمادگی استفاده</p>
          <p className="mt-2 flex flex-wrap gap-1.5">
            <Badge tone="growth">{faNum(data.summary.readiness.ready)} آماده</Badge>
            <Badge tone="gold">{faNum(data.summary.readiness.not_ready)} در انتظار تست</Badge>
          </p>
        </div>
        <div className="glass rounded-2xl p-4">
          <p className="text-[10px] font-black text-mist">سیاست اجرا</p>
          <p className="mt-1 text-[12px] font-extrabold text-navy-deep">{EXEC_FA[reg.executionMode]}</p>
          <p className="mt-1 text-[10px] font-bold text-mist">کشف جدید سئو را خودکار اجرا نمی‌کند. ابزارهای گوگل اختیاری‌اند.</p>
          {savePending && <p className="mt-1 text-[10px] font-bold text-navy">در حال ذخیره…</p>}
          {saveError != null ? <p className="mt-1 text-[10px] font-bold text-rose-soft">ذخیره نشد. وضعیت قبلی برگشت.</p> : null}
        </div>
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
          data.aiProviderReady ? "border-growth/30 bg-growth/10" : "border-gold/30 bg-gold/10"
        }`}
      >
        <div className="flex items-center gap-2">
          <Sparkles size={18} className={data.aiProviderReady ? "text-growth-deep" : "text-gold-deep"} />
          <span className="text-[11px] font-extrabold text-navy-deep">
            هوش مصنوعی پنل: {data.aiProviderReady ? `فعال (${data.aiProviderName ?? "ارائه‌دهنده"})` : "غیرفعال — جمع‌بندی گزارش سئو تولید نمی‌شود"}
          </span>
        </div>
      </div>

      <details className="glass rounded-2xl p-4">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-[12px] font-black text-navy-deep">
          <ChevronDown size={16} className="text-mist" />
          تنظیمات پیشرفته (ارکستر، سقف‌ها، legacy)
        </summary>
        <form
          className="mt-4 grid gap-3 border-t border-navy/8 pt-4 sm:grid-cols-2 lg:grid-cols-3"
          onSubmit={(e: FormEvent) => e.preventDefault()}
        >
          <label className="block space-y-1">
            <span className="text-[10.5px] font-black text-mist">حالت اجرا</span>
            <select
              className="field text-[12px]"
              disabled={!editable || savePending}
              value={reg.executionMode}
              onChange={(e) => patch({ ...reg, executionMode: e.target.value as SeoExecutionMode })}
            >
              {SEO_EXECUTION_MODES.map((m) => (
                <option key={m} value={m}>
                  {EXEC_FA[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[10.5px] font-black text-mist">ارکستر</span>
            <select
              className="field text-[12px]"
              disabled={!editable || savePending}
              value={reg.orchestratorMode}
              onChange={(e) => patch({ ...reg, orchestratorMode: e.target.value as SeoOrchestratorMode })}
            >
              {SEO_ORCHESTRATOR_MODES.map((m) => (
                <option key={m} value={m}>
                  {MODE_FA[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[10.5px] font-black text-mist">سقف صفحات On-page</span>
            <input
              type="number"
              min={1}
              max={20}
              className="field text-[12px]"
              disabled={!editable || savePending}
              value={reg.onPageMaxPages}
              onChange={(e) => patch({ ...reg, onPageMaxPages: Number(e.target.value) || 8 })}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10.5px] font-black text-mist">سقف صف تحلیل</span>
            <select
              className="field text-[12px]"
              disabled={!editable || savePending}
              value={reg.analysisSiteCap}
              onChange={(e) => patch({ ...reg, analysisSiteCap: Number(e.target.value) as 20 | 50 | 200 })}
            >
              {SEO_ANALYSIS_SITE_CAPS.map((n) => (
                <option key={n} value={n}>
                  {faNum(n)} دامنه
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[10.5px] font-black text-mist">نسخهٔ Ahrefs DR</span>
            <select
              className="field text-[12px]"
              disabled={!editable || savePending}
              value={reg.ahrefsDrVersion}
              onChange={(e) => patch({ ...reg, ahrefsDrVersion: e.target.value === "dr4" ? "dr4" : "dr3" })}
            >
              <option value="dr3">dr3 (رایگان)</option>
              <option value="dr4">dr4</option>
            </select>
          </label>
        </form>
        {!reg.customized && (
          <p className="mt-3 text-[10px] font-bold leading-6 text-mist">
            تا سفارشی‌سازی رجیستری، کشف همچنان این پرچم‌ها را می‌خواند (بدون تغییر خودکار):{" "}
            {SEO_LEGACY_SETTING_HINTS.map((h) => h.labelFa).join(" · ")}
          </p>
        )}
      </details>

      {savePending && (
        <p className="flex items-center gap-2 text-[11px] font-bold text-mint-deep">
          <Loader2 size={14} className="animate-spin" /> در حال ذخیره…
        </p>
      )}
      {saveError instanceof ApiError && <p className="text-[11px] font-extrabold text-rose-soft">{saveError.message}</p>}
      {saveError != null && !(saveError instanceof ApiError) ? (
        <p className="text-[11px] font-extrabold text-rose-soft">ذخیره نشد. وضعیت قبلی برگشت.</p>
      ) : null}

      <div className="glass rounded-3xl p-2 sm:p-3">
        <TabsPanel
          tab={tab}
          setTab={setTab}
          data={data}
          catOn={catOn}
          setCategory={setCategory}
          editable={editable}
          savePending={savePending}
          reg={reg}
          tabTools={tabTools}
          lighthouseOn={lighthouseOn}
          setTool={setTool}
          settingByKey={settingByKey}
          runTest={runTest}
          test={test}
          testMsg={testMsg}
        />
      </div>
    </section>
  );
}

function TabsPanel(props: {
  tab: SeoToolCategory;
  setTab: (t: SeoToolCategory) => void;
  data: HubDto;
  catOn: boolean;
  setCategory: (c: SeoToolCategory, on: boolean) => void;
  editable: boolean;
  savePending: boolean;
  reg: SeoToolRegistryState;
  tabTools: HubTool[];
  lighthouseOn: boolean;
  setTool: (id: string, on: boolean) => void;
  settingByKey: Map<string, SettingDto>;
  runTest: (id: string, paid?: boolean) => void;
  test: { isPending: boolean; variables?: { id: string } };
  testMsg: { id: string; ok: boolean; message: string } | null;
}) {
  const {
    tab,
    setTab,
    data,
    catOn,
    setCategory,
    editable,
    savePending,
    reg,
    tabTools,
    lighthouseOn,
    setTool,
    settingByKey,
    runTest,
    test,
    testMsg,
  } = props;

  return (
    <>
      <div className="flex flex-wrap gap-1 border-b border-navy/8 px-2 pb-2 pt-1">
        {TAB_ORDER.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setTab(cat)}
            className={`rounded-xl px-4 py-2.5 text-[12px] font-extrabold transition sm:flex-1 ${
              tab === cat ? "bg-mint/12 text-mint-deep" : "text-navy/70 hover:bg-surface/80"
            }`}
          >
            {data.categories[cat]}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-navy/6 px-3 py-3 sm:px-4">
        <p className="text-[11px] font-bold text-mist">
          <Zap size={14} className="ml-1 inline text-mint" />
          ابزارهای این دسته در تحلیل درخواستی {catOn ? "مجاز" : "غیرفعال"} هستند.
        </p>
        <div className="flex items-center gap-2">
          <span className="text-[10.5px] font-extrabold text-navy">دسته</span>
          <Switch on={catOn} disabled={!editable || savePending} label={`دسته ${data.categories[tab]}`} onChange={(v) => setCategory(tab, v)} />
        </div>
      </div>

      <div className="grid gap-4 p-3 sm:grid-cols-2 sm:p-4">
        {tabTools.map((t) => (
          <ToolCard
            key={t.id}
            tool={t}
            editable={editable}
            catOn={catOn}
            reg={reg}
            settingByKey={settingByKey}
            searchUsage={t.id === "serper_search" ? data.searchUsage : undefined}
            searchProvider={t.id === "serper_search" ? data.searchProvider : undefined}
            onToggle={setTool}
            onTest={runTest}
            testingId={test.isPending && test.variables ? test.variables.id : null}
            testResult={testMsg}
            lastTestedId={testMsg?.id ?? null}
            psiLighthouseOn={t.id === "google_psi" ? lighthouseOn : undefined}
            onToggleLighthouse={t.id === "google_psi" ? (v) => setTool("google_lighthouse", v) : undefined}
          />
        ))}
      </div>
      {!tabTools.length && <p className="px-4 pb-6 text-center text-[11px] font-bold text-mist">ابزاری در این دسته نیست.</p>}
    </>
  );
}