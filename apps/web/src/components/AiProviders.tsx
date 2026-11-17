import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { AI_PROVIDER_ROLES, AI_PROVIDER_ROLE_LABELS, faNum, fmtDate, fmtTime, type AiProviderDto, type AiProviderRole } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { clearDraft, readDraft, useDraftSave } from "../lib/draft";
import { Chip, Field, FormActions, Modal } from "./ui";

interface TestResult { ok: boolean; status: string; message: string; ms: number }
interface ModelOption { id: string; name: string }

const STATUS: Record<AiProviderDto["status"], { label: string; tone: string }> = {
  active: { label: "فعال", tone: "growth" },
  inactive: { label: "غیرفعال", tone: "navy" },
  exhausted: { label: "اعتبار تمام شد", tone: "gold" },
};

/** کارت «ارائه‌دهندهٔ سفارشی»: افزودن هر API سازگار با OpenAI؛ با فعال‌شدن همهٔ کارهای AI از آن می‌گذرند و با اتمام اعتبار خودکار به OpenRouter برمی‌گردند. */
export function AiProviders({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const list = useQuery({ queryKey: ["ai-providers"], queryFn: () => api<AiProviderDto[]>("/integrations/ai/providers") });
  const [editing, setEditing] = useState<AiProviderDto | "new" | null>(null);
  const [results, setResults] = useState<Record<number, TestResult>>({});
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["ai-providers"] }); void qc.invalidateQueries({ queryKey: ["ai-usage"] }); void qc.invalidateQueries({ queryKey: ["ai-models-health"] }); };
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger");

  const act = useMutation({
    mutationFn: ({ id, verb }: { id: number; verb: "activate" | "deactivate" }) => api<AiProviderDto>(`/integrations/ai/providers/${id}/${verb}`, { method: "POST" }),
    onSuccess: (p) => { refresh(); toast(p.status === "active" ? `«${p.name}» فعال شد` : `«${p.name}» غیرفعال شد`, "success"); },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api(`/integrations/ai/providers/${id}`, { method: "DELETE" }),
    onSuccess: () => { refresh(); toast("ارائه‌دهنده حذف شد", "success"); },
    onError: fail,
  });
  const test = useMutation({
    mutationFn: (id: number) => api<TestResult>(`/integrations/ai/providers/${id}/test`, { method: "POST" }).then((r) => ({ id, r })),
    onSuccess: ({ id, r }) => { setResults((m) => ({ ...m, [id]: r })); refresh(); },
    onError: fail,
  });

  const items = list.data ?? [];
  return (
    <div className="rounded-2xl bg-surface/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[12.5px] font-black text-navy-deep">ارائه‌دهندهٔ سفارشی (سازگار با OpenAI)</h3>
          <p className="mt-0.5 text-[10.5px] font-bold leading-5 text-mist">با فعال‌شدن، همهٔ کارهای هوش مصنوعی از آن می‌گذرند. وقتی اعتبارش تمام شد، خودکار به OpenRouter برمی‌گردد.</p>
        </div>
        {editable && <button onClick={() => setEditing("new")} className="btn-ghost inline-flex items-center gap-1.5 px-3.5 py-2 text-[11.5px]"><Plus size={14} />افزودن</button>}
      </div>

      {list.isPending ? <p className="mt-3 text-[11px] font-bold text-mist">در حال بارگذاری…</p>
        : items.length === 0 ? <p className="mt-3 text-[11px] font-bold text-mist">هنوز ارائه‌دهنده‌ای اضافه نشده؛ OpenRouter فعلی استفاده می‌شود.</p>
        : (
          <ul className="mt-3 space-y-2">
            {items.map((p) => {
              const st = STATUS[p.status];
              const r = results[p.id];
              return (
                <li key={p.id} className="rounded-xl bg-panel/60 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12.5px] font-black text-navy-deep">{p.name}</span>
                    <Chip tone={st.tone}>{st.label}</Chip>
                    <span dir="ltr" className="text-[10.5px] font-bold text-mist">{p.baseUrl}</span>
                  </div>
                  <p className="mt-1 text-[10.5px] font-bold text-mist">
                    مدل اصلی: <span dir="ltr">{p.models.main ?? "—"}</span>
                    {p.lastBalance !== null && <> · موجودی: {faNum(Math.round(p.lastBalance))}{p.balancePeak ? ` (${faNum(Math.round((p.lastBalance / p.balancePeak) * 100))}٪ باقی‌مانده)` : ""}{p.lastBalanceAt ? ` (${fmtDate(new Date(p.lastBalanceAt))} ${fmtTime(new Date(p.lastBalanceAt))})` : ""}</>}
                  </p>
                  {p.status === "exhausted" && <p className="mt-1 text-[10.5px] font-bold text-gold-deep">اعتبار یا کلید مشکل داشت و سیستم به OpenRouter برگشت{p.statusReason ? ` (${p.statusReason})` : ""}. بعد از شارژ دوباره فعالش کنید.</p>}
                  {r && <p className={`mt-1 text-[11px] font-extrabold ${r.ok ? "text-growth-deep" : "text-rose-soft"}`}>{r.message}{r.ms ? ` · ${faNum(r.ms)} میلی‌ثانیه` : ""}</p>}
                  {editable && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {p.status === "active"
                        ? <button onClick={() => act.mutate({ id: p.id, verb: "deactivate" })} disabled={act.isPending} className="btn-ghost px-3 py-1.5 text-[11px]">غیرفعال‌سازی</button>
                        : <button onClick={() => act.mutate({ id: p.id, verb: "activate" })} disabled={act.isPending} className="btn-triboon px-3.5 py-1.5 text-[11px]">فعال‌سازی</button>}
                      <button onClick={() => test.mutate(p.id)} disabled={test.isPending} className="btn-ghost px-3 py-1.5 text-[11px]">{test.isPending && test.variables === p.id ? "در حال تست…" : "تست اتصال"}</button>
                      <button onClick={() => setEditing(p)} className="btn-ghost px-3 py-1.5 text-[11px]">ویرایش</button>
                      <button onClick={() => { if (window.confirm(`ارائه‌دهندهٔ «${p.name}» حذف شود؟`)) remove.mutate(p.id); }} className="btn-ghost px-3 py-1.5 text-[11px] text-rose-deep">حذف</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} wide>
        {editing !== null && <ProviderForm provider={editing === "new" ? null : editing} onDone={() => setEditing(null)} onSaved={refresh} />}
      </Modal>
    </div>
  );
}

interface Draft { name: string; baseUrl: string; models: Partial<Record<AiProviderRole, string>>; webSearch: boolean; balancePath: string; usdPerMillion: string; reasoningEffort: "" | "low" | "medium" | "high" }

function ProviderForm({ provider, onDone, onSaved }: { provider: AiProviderDto | null; onDone: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const draftKey = `ai-provider.${provider?.id ?? "new"}`;
  const saved = readDraft<Draft>(draftKey);
  const [form, setForm] = useState<Draft>({
    name: saved?.name ?? provider?.name ?? "",
    baseUrl: saved?.baseUrl ?? provider?.baseUrl ?? "",
    models: saved?.models ?? provider?.models ?? {},
    webSearch: saved?.webSearch ?? (provider ? provider.webSearch === "tools" : true),
    balancePath: saved?.balancePath ?? provider?.balancePath ?? "",
    usdPerMillion: saved?.usdPerMillion ?? (provider?.usdPerMillion != null ? String(provider.usdPerMillion) : ""),
    reasoningEffort: saved?.reasoningEffort ?? provider?.reasoningEffort ?? "",
  });
  // کلید هرگز در پیش‌نویس (localStorage) ذخیره نمی‌شود
  const [apiKey, setApiKey] = useState("");
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setModel = (r: AiProviderRole, v: string) => setForm((f) => ({ ...f, models: { ...f.models, [r]: v } }));
  useDraftSave(draftKey, form, !form.name && !form.baseUrl && !form.models.main);

  const models = useQuery({
    queryKey: ["ai-provider-models", provider?.id], enabled: false,
    queryFn: () => api<ModelOption[]>(`/integrations/ai/providers/${provider!.id}/models`),
  });

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name, baseUrl: form.baseUrl, models: Object.fromEntries(AI_PROVIDER_ROLES.map((r) => [r, form.models[r]?.trim() ?? ""])),
        webSearch: form.webSearch ? "tools" : "none", balancePath: form.balancePath.trim() || (provider ? null : undefined),
        reasoningEffort: form.reasoningEffort || (provider ? null : undefined),
        usdPerMillion: form.usdPerMillion.trim() ? Number(form.usdPerMillion.replace(/[^\d.]/g, "")) : (provider ? null : undefined),
        ...(apiKey ? { apiKey } : {}),
      };
      return provider
        ? api<AiProviderDto>(`/integrations/ai/providers/${provider.id}`, { method: "PATCH", body })
        : api<AiProviderDto>("/integrations/ai/providers", { method: "POST", body: { ...body, apiKey } });
    },
    onSuccess: () => { clearDraft(draftKey); onSaved(); toast(provider ? "ارائه‌دهنده به‌روزرسانی شد" : "ارائه‌دهنده اضافه شد؛ برای استفاده «فعال‌سازی» را بزنید", "success"); onDone(); },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  const cancel = () => { clearDraft(draftKey); onDone(); };

  return (
    <form onSubmit={submit}>
      <h3 className="text-lg font-black text-navy-deep">{provider ? "ویرایش ارائه‌دهنده" : "ارائه‌دهندهٔ هوش مصنوعی جدید"}</h3>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="نام" required error={err?.fields?.name}>
          <input value={form.name} onChange={(e) => set("name", e.target.value)} className="field" required />
        </Field>
        <Field label="آدرس API" required hint="آدرسی که /chat/completions به آن اضافه می‌شود؛ فقط https" error={err?.fields?.baseUrl}>
          <input value={form.baseUrl} onChange={(e) => set("baseUrl", e.target.value)} dir="ltr" className="field text-left" placeholder="https://example.com/v1" required />
        </Field>
        <Field label="کلید API" required={!provider} hint={provider ? (provider.isKeySet ? "تنظیم شده؛ خالی = بدون تغییر" : "تنظیم نشده") : undefined} error={err?.fields?.apiKey}>
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} dir="ltr" className="field text-left" autoComplete="new-password" required={!provider} />
        </Field>
        <Field label="مسیر موجودی" hint="اختیاری" error={err?.fields?.balancePath}>
          <input value={form.balancePath} onChange={(e) => set("balancePath", e.target.value)} dir="ltr" className="field text-left" placeholder="balance" />
        </Field>
        <Field label="سطح استدلال (effort)" hint="خالی = پیش‌فرض خود سرویس؛ بالاتر دقیق‌تر ولی کندتر و پرمصرف‌تر">
          <select value={form.reasoningEffort} onChange={(e) => set("reasoningEffort", e.target.value as Draft["reasoningEffort"])} className="field">
            <option value="">پیش‌فرض سرویس</option><option value="low">کم (low)</option><option value="medium">متوسط (medium)</option><option value="high">زیاد (high)</option>
          </select>
        </Field>
        <Field label="قیمت هر ۱ میلیون واحد اعتبار (دلار)" hint="اختیاری؛ مثلاً ۰٫۱۵ برای ۱۰ میلیون واحد = ۱٫۵ دلار" error={err?.fields?.usdPerMillion}>
          <input value={form.usdPerMillion} onChange={(e) => set("usdPerMillion", e.target.value)} dir="ltr" inputMode="decimal" className="field text-left" placeholder="0.15" />
        </Field>
      </div>

      <div className="mt-5 rounded-2xl bg-surface/50 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] font-extrabold text-navy">مدل‌ها (شناسه‌ها مخصوص همین سرویس‌اند)</p>
          {provider && <button type="button" onClick={() => void models.refetch()} className="btn-ghost px-3 py-1.5 text-[11px]">{models.isFetching ? "در حال دریافت…" : "دریافت فهرست مدل‌ها"}</button>}
        </div>
        <datalist id="ai-provider-model-list">{(models.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {AI_PROVIDER_ROLES.map((r) => (
            <Field key={r} label={AI_PROVIDER_ROLE_LABELS[r]} required={r === "main"} hint={r === "main" ? undefined : "خالی = همان مدل اصلی"}>
              <input list="ai-provider-model-list" value={form.models[r] ?? ""} onChange={(e) => setModel(r, e.target.value)} dir="ltr" className="field text-left" required={r === "main"} />
            </Field>
          ))}
        </div>
        {models.isSuccess && models.data.length === 0 && <p className="mt-2 text-[10.5px] font-bold text-mist">فهرستی دریافت نشد؛ شناسه را دستی وارد کنید.</p>}
        {err?.fields?.models && <p className="mt-2 text-[10.5px] font-bold text-rose-soft">{err.fields.models}</p>}
      </div>

      <label className="mt-4 flex items-center gap-2 text-[12px] font-extrabold text-navy">
        <input type="checkbox" checked={form.webSearch} onChange={(e) => set("webSearch", e.target.checked)} className="size-4 accent-mint" />
        این سرویس جست‌وجوی وب دارد (tools: web_search)
      </label>

      {err && !err.fields && <p role="alert" className="mt-4 rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}

      <FormActions>
        <button type="submit" disabled={save.isPending} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px]">{save.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        <button type="button" onClick={cancel} className="btn-ghost px-5 py-2.5 text-[12px]">انصراف</button>
      </FormActions>
    </form>
  );
}
