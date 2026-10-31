import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Plug, Trash2 } from "lucide-react";
import { faNum, fmtDate, fmtTime, type SettingDto } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { Chip, EmptyHint, Field, Select } from "../components/ui";

interface TokenRow { id: number; name: string; prefix: string; scope: "read" | "write"; owner: string; mine: boolean; expiresAt: string | null; revokedAt: string | null; lastUsedAt: string | null; createdAt: string }
interface AuditRow { id: number; at: string; actor: string | null; action: string; entity: string; entityId: string | null; tool: string | null }

function CopyBox({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="relative min-w-0">
      {label && <div className="mb-1 text-[10.5px] font-black text-mist">{label}</div>}
      <pre dir="ltr" tabIndex={0} aria-label={label ?? "متن قابل کپی"} className="scroll-thin max-w-full overflow-x-auto rounded-2xl border border-navy/10 bg-surface/50 py-3 pl-3 pr-12 text-left text-[11.5px] font-bold leading-6 text-navy">{text}</pre>
      <button onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* کلیپ‌بورد در دسترس نیست */ } }}
        aria-label="کپی" className="absolute right-2 grid size-8 place-items-center rounded-full bg-panel text-mist shadow hover:text-navy" style={{ top: label ? 28 : 8 }}>
        {done ? <Check size={14} className="text-growth" /> : <Copy size={14} />}
      </button>
    </div>
  );
}

export function McpTab() {
  const can = useCan();
  const qc = useQueryClient();
  const { toast } = useApp();
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api<SettingDto[]>("/settings"), enabled: can("settings.view") });
  const tokens = useQuery({ queryKey: ["tokens"], queryFn: () => api<TokenRow[]>(`/tokens${can("users.manage") ? "?all=1" : ""}`) });
  const activity = useQuery({ queryKey: ["audit", "mcp"], queryFn: () => api<AuditRow[]>("/audit?via=mcp&limit=15"), enabled: can("settings.view"), refetchInterval: 30_000 });

  const [name, setName] = useState("");
  const [scope, setScope] = useState("write");
  const [days, setDays] = useState("90");
  const [fresh, setFresh] = useState<string | null>(null);
  const [tool, setTool] = useState("claude");
  const [err, setErr] = useState<string | null>(null);

  const enabled = settings.data?.find((s) => s.def.key === "mcp.enabled")?.value === true;
  const publicUrl = String(settings.data?.find((s) => s.def.key === "app.publicUrl")?.value ?? "");
  const base = (publicUrl || window.location.origin).replace(/\/+$/, "");
  const mcpUrl = `${base}/mcp`;
  const tokenText = fresh ?? "<توکن شما>";
  const secretUrl = `${base}/mcp/t/${tokenText}`;

  const create = useMutation({
    mutationFn: () => api<{ token: string }>("/tokens", { method: "POST", body: { name, scope, expiresInDays: days ? Number(days) : null } }),
    onSuccess: (r) => { setFresh(r.token); setName(""); setErr(null); qc.invalidateQueries({ queryKey: ["tokens"] }); },
    onError: (e) => setErr(e instanceof ApiError ? e.fields?.name ?? e.message : "ساخته نشد"),
  });
  const revoke = useMutation({
    mutationFn: (id: number) => api(`/tokens/${id}`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["tokens"] }); toast("توکن لغو شد", "success"); },
  });
  const toggle = useMutation({
    mutationFn: (v: boolean) => api("/settings/mcp.enabled", { method: "PUT", body: { value: v } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }),
  });

  const snippets: Record<string, string> = {
    claude: `claude mcp add --transport http --scope user triboon ${secretUrl}`,
    claudeHeader: `claude mcp add --transport http triboon ${mcpUrl} \\\n  --header "Authorization: Bearer ${tokenText}"`,
    web: secretUrl,
    gemini: JSON.stringify({ mcpServers: { triboon: { httpUrl: mcpUrl, headers: { Authorization: `Bearer ${tokenText}` } } } }, null, 2),
    cursor: JSON.stringify({ mcpServers: { triboon: { url: mcpUrl, headers: { Authorization: `Bearer ${tokenText}` } } } }, null, 2),
    curl: `curl -s ${mcpUrl} \\\n  -H "Authorization: Bearer ${tokenText}" \\\n  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
  };

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-2 [&>*]:min-w-0">
      <section className="glass space-y-4 rounded-3xl p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-vio/10 text-vio"><Plug size={17} /></span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[14px] font-black text-navy-deep">اتصال ایجنت هوش مصنوعی (MCP)</h3>
            <p className="text-[11px] font-bold leading-6 text-mist">هر ایجنتی که MCP بفهمد (Claude، ChatGPT، Gemini، Cursor …) با اعتبار خودِ شما همان کارهای پنل را انجام می‌دهد. کارهای پرریسک فقط بعد از تأیید شما اجرا می‌شود و همه‌چیز در تاریخچه با برچسب «MCP» ثبت می‌شود.</p>
          </div>
          <Chip tone={enabled ? "growth" : "rose"}>{enabled ? "فعال" : "خاموش"}</Chip>
        </div>
        {can("settings.manage") && (
          <button onClick={() => toggle.mutate(!enabled)} disabled={toggle.isPending} className="btn-ghost px-4 py-2 text-[12px]">{enabled ? "خاموش کردن MCP" : "روشن کردن MCP"}</button>
        )}
        {!enabled && <p className="rounded-xl bg-gold/12 px-3 py-2 text-[11.5px] font-bold text-gold-deep">تا MCP روشن نشود هیچ توکنی کار نمی‌کند. {can("settings.manage") ? "" : "از مدیر سیستم بخواهید روشنش کند."}</p>}
        <CopyBox label="آدرس MCP" text={mcpUrl} />
        {!publicUrl && <p className="text-[10.5px] font-bold text-mist">برای استفاده از Claude.ai/ChatGPT، «آدرس عمومی سامانه» را (در پیکربندی ← MCP) با HTTPS تنظیم کنید.</p>}

        <div>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {[["claude", "Claude Code"], ["web", "Claude.ai / ChatGPT"], ["claudeHeader", "Claude Code (هدر)"], ["gemini", "Gemini CLI"], ["cursor", "Cursor"], ["curl", "تست با curl"]].map(([id, label]) => (
              <button key={id} onClick={() => setTool(id)} className={`rounded-full px-3.5 py-1.5 text-[11.5px] font-extrabold transition ${tool === id ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70"}`}>{label}</button>
            ))}
          </div>
          <CopyBox text={snippets[tool]} />
          {tool === "web" && <p className="mt-1 text-[10.5px] font-bold leading-6 text-mist">این آدرس را به‌عنوان «کانکتور سفارشی» (بدون احراز هویت/OAuth) اضافه کنید. توکن داخل آدرس است؛ آدرس را مثل رمز نگه دارید و با لغو توکن از همین صفحه فوراً از کار می‌افتد.</p>}
          {tool === "claude" && <p className="mt-1 text-[10.5px] font-bold leading-6 text-mist">توکن داخل آدرس است و بدون تأیید مرورگر (OAuth) وصل می‌شود. در ‎~/.claude.json ذخیره می‌شود؛ آن را در گیت یا چت نگذارید.</p>}
          {tool === "gemini" && <p className="mt-1 text-[10.5px] font-bold text-mist">در فایل ‎~/.gemini/settings.json قرار دهید.</p>}
          {tool === "cursor" && <p className="mt-1 text-[10.5px] font-bold text-mist">در فایل ‎.cursor/mcp.json قرار دهید.</p>}
        </div>
        <p className="text-[10.5px] font-bold leading-6 text-mist">Claude.ai و ChatGPT هدر نمی‌پذیرند: یا آدرس بدون توکن را بدهید تا با OAuth وصل شوند، یا از تب «Claude.ai / ChatGPT» آدرسی که توکن در آن است را بدهید تا بدون OAuth وصل شوند.</p>
      </section>

      <section className="glass space-y-4 rounded-3xl p-5">
        <h3 className="flex items-center gap-2 text-[14px] font-black text-navy-deep"><KeyRound size={15} /> توکن‌های شخصی</h3>
        {fresh && (
          <div className="rounded-2xl border border-growth/40 bg-growth/8 p-3">
            <p className="mb-2 text-[11.5px] font-extrabold text-growth-deep">توکن ساخته شد؛ همین حالا کپی کنید، دیگر نمایش داده نمی‌شود.</p>
            <CopyBox text={fresh} />
            <button onClick={() => setFresh(null)} className="mt-2 text-[11px] font-extrabold text-mist hover:text-navy">پنهان کردن</button>
          </div>
        )}
        <form className="grid gap-3 sm:grid-cols-[1fr_150px_130px_auto]" onSubmit={(e) => { e.preventDefault(); setErr(null); create.mutate(); }}>
          <Field label="نام توکن" error={err ?? undefined}><input value={name} onChange={(e) => setName(e.target.value)} className="field" placeholder="مثلاً لپ‌تاپ کوشا" /></Field>
          <Field label="دسترسی"><Select value={scope} onChange={setScope} options={[{ value: "write", label: "خواندن و نوشتن" }, { value: "read", label: "فقط خواندن" }]} /></Field>
          <Field label="انقضا"><Select value={days} onChange={setDays} options={[{ value: "30", label: "۳۰ روز" }, { value: "90", label: "۹۰ روز" }, { value: "365", label: "یک سال" }, { value: "", label: "بدون انقضا" }]} /></Field>
          <div className="flex items-end"><button disabled={create.isPending || name.trim().length < 2} className="btn-triboon h-[46px] px-5 text-[12px] disabled:opacity-50">ساخت</button></div>
        </form>
        <div className="space-y-2">
          {tokens.data?.length === 0 && <EmptyHint icon={<KeyRound size={18} />} text="هنوز توکنی نساخته‌اید" />}
          {tokens.data?.map((t) => (
            <div key={t.id} className={`light-inset flex items-center gap-3 rounded-2xl p-3 ${t.revokedAt ? "opacity-50" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-navy-deep">{t.name}<Chip tone={t.scope === "write" ? "gold" : "sky"}>{t.scope === "write" ? "نوشتن" : "فقط خواندن"}</Chip>{t.revokedAt && <Chip tone="rose">لغوشده</Chip>}</div>
                <div className="mt-0.5 text-[10.5px] font-bold text-mist"><span dir="ltr">{t.prefix}…</span>{!t.mine && ` · ${t.owner}`} · آخرین استفاده: {t.lastUsedAt ? `${fmtDate(new Date(t.lastUsedAt))} ${fmtTime(new Date(t.lastUsedAt))}` : "هرگز"}{t.expiresAt && ` · انقضا ${fmtDate(new Date(t.expiresAt))}`}</div>
              </div>
              {!t.revokedAt && <button onClick={() => revoke.mutate(t.id)} aria-label="لغو" title="لغو توکن" className="text-mist hover:text-rose-soft"><Trash2 size={15} /></button>}
            </div>
          ))}
        </div>
      </section>

      {can("settings.view") && (
        <section className="glass rounded-3xl p-5 xl:col-span-2">
          <h3 className="mb-3 text-[14px] font-black text-navy-deep">فعالیت اخیر ایجنت‌ها <span className="text-[10.5px] font-bold text-mist">({faNum(activity.data?.length ?? 0)} مورد آخر)</span></h3>
          {activity.data?.length === 0 && <p className="text-[11.5px] font-bold text-mist">هنوز کاری از طریق MCP انجام نشده.</p>}
          <div className="divide-y divide-navy/8">
            {activity.data?.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-[11.5px] font-bold text-navy">
                <span className="font-extrabold text-navy-deep">{a.actor ?? "؟"}</span>
                <Chip tone="vio">{a.tool ?? a.action}</Chip>
                <span className="text-mist">{a.entity}{a.entityId ? ` #${a.entityId.slice(0, 8)}` : ""}</span>
                <span className="ms-auto text-[10px] text-mist">{fmtDate(new Date(a.at))} · {fmtTime(new Date(a.at))}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
