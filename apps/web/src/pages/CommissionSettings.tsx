import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Calculator, Plus, Trash2 } from "lucide-react";
import {
  DEAL_LINE_KINDS, DEAL_LINE_LABELS, DEFAULT_SCHEME, LINE_TYPE_LABELS, PAY_MODES, PAY_MODE_LABELS, faNum, fmtInput, fmtToman, parseToman,
  periodLabel, periodOfInstant, tehranIsoDate, type CommissionRule, type DealLineKind, type LineType, type PayScheme, type RuleConditions, type SupplierFiltersDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { Chip, Field, Select } from "../components/ui";
import { JalaliDateInput } from "../components/JalaliDateInput";
import { recentPeriods } from "./Reports";

const PAYER_LABEL = { triboon: "تریبون → کارشناس", kousha: "کوشا → کارشناس" } as const;
type Payer = keyof typeof PAYER_LABEL;
interface RulesDto { setId: number | null; rules: (CommissionRule & { id: number | null })[]; versions: { id: number; effectiveFrom: string; note: string | null; createdAt: string }[] }

const TRI = [{ value: "", label: "هر دو" }, { value: "true", label: "بله" }, { value: "false", label: "خیر" }];
const triOf = (v: boolean | undefined) => (v === undefined ? "" : String(v));
const triTo = (s: string) => (s === "" ? undefined : s === "true");

/* ---------- قواعد کمیسیون ---------- */
export function RulesTab() {
  const [payer, setPayer] = useState<Payer>("triboon");
  const q = useQuery({ queryKey: ["commission-rules"], queryFn: () => api<Record<Payer, RulesDto>>("/commissions/rules") });
  const orgs = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000 });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(PAYER_LABEL) as Payer[]).map((p) => (
          <button key={p} onClick={() => setPayer(p)} className={`rounded-full px-4 py-2 text-[12px] font-extrabold transition ${payer === p ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70"}`}>{PAYER_LABEL[p]}</button>
        ))}
        <p className="ms-auto text-[11px] font-bold text-mist">اولین قاعدهٔ منطبق (از بالا) روی هر ردیف مبلغ اعمال می‌شود. بدون قاعدهٔ منطبق = ۰.</p>
      </div>
      {q.data && <RulesEditor key={`${payer}-${q.data[payer].setId}`} payer={payer} data={q.data[payer]} orgCodes={(orgs.data?.organizations ?? []).map((o) => o.name)} />}
    </div>
  );
}

const ORG_CODES: Record<string, string> = { "تریبون": "triboon", "آویشه": "avisheh", "ایماژ": "imaj", "یکتانت": "yektanet", "کوشا (شخصی)": "kousha" };

function RulesEditor({ payer, data, orgCodes }: { payer: Payer; data: RulesDto; orgCodes: string[] }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [rules, setRules] = useState<CommissionRule[]>(() => data.rules.map((r) => ({ ...r })));
  const [from, setFrom] = useState(tehranIsoDate(new Date()));
  const [note, setNote] = useState("");
  const [previewPeriod, setPreviewPeriod] = useState(periodOfInstant(new Date()));
  const [err, setErr] = useState<ApiError | null>(null);
  const periods = useMemo(() => recentPeriods(12), []);
  const body = () => ({ rules: rules.map((r, i) => ({ priority: (i + 1) * 10, label: r.label, conditions: r.conditions, ratePct: r.ratePct, fixedAmount: r.fixedAmount })) });

  const save = useMutation({
    mutationFn: () => api<{ recomputed: number }>(`/commissions/rules/${payer}`, { method: "PUT", body: { effectiveFrom: from, note: note || undefined, ...body() } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["commission-rules"] }); toast(`نسخهٔ تازه ثبت شد؛ ${faNum(r.recomputed)} توافق دوباره محاسبه شد`, "success"); setErr(null); },
    onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "ذخیره نشد")),
  });
  const preview = useMutation({
    mutationFn: () => api<{ deals: number; current: string; proposed: string; changed: { supplier: string; current: string; proposed: string }[] }>("/commissions/rules/preview", { method: "POST", body: { payer, period: previewPeriod, ...body() } }),
    onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "پیش‌نمایش انجام نشد")),
  });

  const set = (i: number, patch: Partial<CommissionRule>) => setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setCond = (i: number, patch: Partial<RuleConditions>) => setRules((rs) => rs.map((r, j) => {
    if (j !== i) return r;
    const c = { ...r.conditions, ...patch };
    for (const k of Object.keys(c) as (keyof RuleConditions)[]) { const v = c[k]; if (v === undefined || (Array.isArray(v) && v.length === 0)) delete c[k]; }
    return { ...r, conditions: c };
  }));
  const move = (i: number, d: -1 | 1) => setRules((rs) => { const n = [...rs]; const j = i + d; if (j < 0 || j >= n.length) return rs; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const toggleKind = (i: number, k: DealLineKind) => {
    const cur = rules[i].conditions.kinds ?? [];
    setCond(i, { kinds: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] });
  };

  return (
    <div className="space-y-3">
      {rules.map((r, i) => (
        <article key={i} className="glass rounded-2xl p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="grid size-6 place-items-center rounded-full bg-vio/10 text-[10.5px] font-black text-vio">{faNum(i + 1)}</span>
            <input value={r.label} onChange={(e) => set(i, { label: e.target.value })} className="field min-w-[200px] flex-1 py-2! text-[12.5px] font-extrabold" placeholder="عنوان قاعده" />
            <div className="flex items-center gap-1.5">
              <input value={r.fixedAmount !== null ? fmtInput(String(r.fixedAmount)) : r.ratePct ?? ""} dir="ltr" inputMode="decimal"
                onChange={(e) => r.fixedAmount !== null ? set(i, { fixedAmount: parseToman(e.target.value) }) : set(i, { ratePct: e.target.value.replace(/[^\d.]/g, "") })}
                className="field w-28 py-2! text-center text-[12.5px]" aria-label="مقدار" />
              <button onClick={() => r.fixedAmount !== null ? set(i, { fixedAmount: null, ratePct: "0" }) : set(i, { ratePct: null, fixedAmount: 0 })}
                className="rounded-full border border-navy/12 px-3 py-1.5 text-[11px] font-extrabold text-navy hover:border-mint">{r.fixedAmount !== null ? "تومان ثابت" : "درصد"}</button>
            </div>
            <button onClick={() => move(i, -1)} aria-label={`انتقال قاعدهٔ ${faNum(i + 1)} به بالا`} title="بالا" className="grid size-8 place-items-center rounded-full transition text-mist hover:bg-surface hover:text-navy"><ArrowUp size={15} /></button>
            <button onClick={() => move(i, 1)} aria-label={`انتقال قاعدهٔ ${faNum(i + 1)} به پایین`} title="پایین" className="grid size-8 place-items-center rounded-full transition text-mist hover:bg-surface hover:text-navy"><ArrowDown size={15} /></button>
            <button onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))} aria-label={`حذف قاعدهٔ ${faNum(i + 1)}`} title="حذف (با «ذخیره» اعمال می‌شود)" className="grid size-8 place-items-center rounded-full transition text-mist hover:bg-rose-soft/10 hover:text-rose-soft"><Trash2 size={15} /></button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <div className="mb-1 text-[10.5px] font-black text-mist">نوع ردیف مبلغ (خالی = همه)</div>
              <div className="flex flex-wrap gap-1.5">
                {DEAL_LINE_KINDS.map((k) => (
                  <button key={k} onClick={() => toggleKind(i, k)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-extrabold transition ${r.conditions.kinds?.includes(k) ? "border-mint bg-mint text-white" : "border-navy/12 bg-panel text-mist hover:text-navy"}`}>{DEAL_LINE_LABELS[k]}</button>
                ))}
              </div>
            </div>
            <Field label="دارایی؟"><Select value={triOf(r.conditions.isAsset)} onChange={(v) => setCond(i, { isAsset: triTo(v) })} options={TRI} /></Field>
            <Field label="فروخته‌شده؟"><Select value={triOf(r.conditions.resold)} onChange={(v) => setCond(i, { resold: triTo(v) })} options={TRI} /></Field>
            <Field label="تحویل‌گیرنده">
              <Select value={r.conditions.recipientOrgs?.[0] ?? ""} onChange={(v) => setCond(i, { recipientOrgs: v ? [v] : undefined })} placeholder="هر سازمان"
                options={[{ value: "", label: "هر سازمان" }, ...orgCodes.map((n) => ({ value: ORG_CODES[n] ?? n, label: n }))]} />
            </Field>
            <Field label="حداقل مبلغ ردیف"><input value={r.conditions.minAmount ? fmtInput(String(r.conditions.minAmount)) : ""} onChange={(e) => setCond(i, { minAmount: parseToman(e.target.value) || undefined })} dir="ltr" className="field text-left" placeholder="—" /></Field>
            <Field label="حداکثر مبلغ ردیف"><input value={r.conditions.maxAmount ? fmtInput(String(r.conditions.maxAmount)) : ""} onChange={(e) => setCond(i, { maxAmount: parseToman(e.target.value) || undefined })} dir="ltr" className="field text-left" placeholder="—" /></Field>
          </div>
        </article>
      ))}
      <button onClick={() => setRules((rs) => [...rs, { priority: 0, label: "قاعدهٔ تازه", conditions: {}, ratePct: "0", fixedAmount: null }])} className="btn-ghost px-4 py-2 text-[12px]"><Plus size={14} /> قاعدهٔ تازه</button>

      <section className="glass space-y-3 rounded-2xl p-4">
        <h4 className="text-[13px] font-black text-navy-deep">پیش‌نمایش روی توافق‌های یک ماه</h4>
        <div className="flex flex-wrap items-center gap-2">
          <Select pill value={previewPeriod} onChange={setPreviewPeriod} options={periods.map((p) => ({ value: p, label: periodLabel(p) }))} />
          <button onClick={() => preview.mutate()} className="btn-ghost px-4 py-2 text-[12px]"><Calculator size={14} /> محاسبه</button>
        </div>
        {preview.data && (
          <div className="text-[12px] font-bold leading-7 text-navy">
            {faNum(preview.data.deals)} توافق · جمع با قواعد فعلی <b>{faNum(Number(preview.data.current).toLocaleString("en-US"))}</b> ← با قواعد جدید <b className="text-growth-deep">{faNum(Number(preview.data.proposed).toLocaleString("en-US"))}</b> تومان
            {preview.data.changed.slice(0, 6).map((c, i) => <div key={i} className="text-[11px] text-mist" dir="auto">{c.supplier}: {faNum(Number(c.current).toLocaleString("en-US"))} ← {faNum(Number(c.proposed).toLocaleString("en-US"))}</div>)}
          </div>
        )}
      </section>

      <section className="glass space-y-3 rounded-2xl p-4">
        <h4 className="text-[13px] font-black text-navy-deep">ذخیره به‌عنوان نسخهٔ تازه</h4>
        <p className="text-[11px] font-bold leading-6 text-mist">قواعد فقط از «تاریخ اجرا» به بعد اثر می‌کنند و ماه بسته‌شده هرگز تغییر نمی‌کند.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="تاریخ اجرا" error={err?.fields?.effectiveFrom}><JalaliDateInput value={from} onChange={setFrom} /></Field>
          <Field label="یادداشت" hint="اختیاری"><input value={note} onChange={(e) => setNote(e.target.value)} className="field" /></Field>
        </div>
        {err && !err.fields?.effectiveFrom && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}{err.fields ? ` — ${Object.values(err.fields)[0]}` : ""}</p>}
        <button onClick={() => { setErr(null); save.mutate(); }} disabled={save.isPending} className="btn-triboon px-6 py-2.5 text-[12.5px]">ذخیرهٔ نسخه</button>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {data.versions.map((v) => <Chip key={v.id} tone={v.id === data.setId ? "growth" : "mist"}>از {v.effectiveFrom}{v.id === data.setId ? " · فعلی" : ""}{v.note ? ` — ${v.note}` : ""}</Chip>)}
        </div>
      </section>
    </div>
  );
}

/* ---------- طرح‌های پرداخت + شبیه‌ساز ---------- */
interface SchemeRow { userId: string; name: string; role: string; scheme: PayScheme; hasScheme: boolean; versions: { id: number; effectiveFrom: string }[] }
interface SimResult { inputs: { sales: number; triboon: string; kousha: string }; lines: { type: LineType; payer: string | null; amount: string; label: string }[]; warnings: string[]; total: string; rounded: number }

export function SchemesTab() {
  const q = useQuery({ queryKey: ["pay-schemes"], queryFn: () => api<SchemeRow[]>("/commissions/schemes") });
  const [userId, setUserId] = useState<string>("");
  const row = q.data?.find((r) => r.userId === userId) ?? q.data?.[0];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {q.data?.map((r) => (
          <button key={r.userId} onClick={() => setUserId(r.userId)}
            className={`rounded-full px-4 py-2 text-[12px] font-extrabold transition ${row?.userId === r.userId ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70"}`}>
            {r.name}{!r.hasScheme && <span className="ms-1 text-[10px] text-mist">(بدون طرح)</span>}
          </button>
        ))}
      </div>
      {row && <SchemeEditor key={row.userId} row={row} />}
    </div>
  );
}

const BELOW = [{ value: "none", label: "هیچ" }, { value: "warn", label: "فقط هشدار" }, { value: "prorate", label: "کسر نسبی حقوق" }];
const METHOD = [{ value: "total", label: "کل مبلغ (نرخ پلهٔ رسیده روی همهٔ فروش)" }, { value: "marginal", label: "مازاد (هر نرخ فقط روی بازهٔ خودش)" }];
const DRAW = [{ value: "none", label: "ندارد" }, { value: "non_recoverable", label: "غیرقابل‌بازیافت" }, { value: "recoverable", label: "قابل‌بازیافت (کسری به ماه بعد)" }];

function SchemeEditor({ row }: { row: SchemeRow }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [s, setS] = useState<PayScheme>({ ...DEFAULT_SCHEME, ...row.scheme });
  const [from, setFrom] = useState(tehranIsoDate(new Date()));
  const [err, setErr] = useState<ApiError | null>(null);
  const [sim, setSim] = useState<{ sales: string; triboon: string; kousha: string; carry: string; real: boolean; period: string }>({ sales: "", triboon: "", kousha: "", carry: "", real: false, period: periodOfInstant(new Date()) });
  const periods = useMemo(() => recentPeriods(18), []);
  const set = <K extends keyof PayScheme>(k: K, v: PayScheme[K]) => setS((x) => ({ ...x, [k]: v }));

  const save = useMutation({
    mutationFn: () => api(`/commissions/schemes/${row.userId}`, { method: "PUT", body: { effectiveFrom: from, config: s } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["pay-schemes"] }); toast("طرح ذخیره شد", "success"); setErr(null); },
    onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "ذخیره نشد")),
  });
  const run = useMutation({
    mutationFn: () => api<SimResult>("/commissions/simulate", { method: "POST", body: {
      scheme: s,
      ...(sim.real ? { real: { period: sim.period, payeeId: row.userId } } : { sales: parseToman(sim.sales), triboon: parseToman(sim.triboon), kousha: parseToman(sim.kousha) }),
      carryIn: sim.carry.startsWith("-") ? -parseToman(sim.carry) : parseToman(sim.carry),
    } }),
    onError: (e) => toast(e instanceof ApiError ? e.message : "شبیه‌سازی انجام نشد", "danger"),
  });

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="glass space-y-3.5 rounded-3xl p-5">
        <h3 className="text-[14px] font-black text-navy-deep">طرح پرداخت {row.name}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="حالت"><Select value={s.mode} onChange={(v) => set("mode", v as PayScheme["mode"])} options={PAY_MODES.map((m) => ({ value: m, label: PAY_MODE_LABELS[m] }))} /></Field>
          <Field label="حقوق ماهانه (تومان)"><input value={s.salary ? fmtInput(String(s.salary)) : ""} onChange={(e) => set("salary", parseToman(e.target.value))} dir="ltr" className="field text-left" placeholder="۰" /></Field>
        </div>
        <div>
          <div className="mb-1 text-[11px] font-extrabold text-navy">پایهٔ فروش (انواعی که در کف و پله حساب می‌شوند)</div>
          <div className="flex flex-wrap gap-1.5">
            {DEAL_LINE_KINDS.map((k) => (
              <button key={k} onClick={() => set("baseKinds", s.baseKinds.includes(k) ? s.baseKinds.filter((x) => x !== k) : [...s.baseKinds, k])}
                className={`rounded-full border px-3 py-1 text-[11px] font-extrabold transition ${s.baseKinds.includes(k) ? "border-mint bg-mint text-white" : "border-navy/12 bg-panel text-mist hover:text-navy"}`}>{DEAL_LINE_LABELS[k]}</button>
            ))}
          </div>
        </div>
        {s.mode !== "commission" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="کف فروش (تومان)"><input value={s.floor ? fmtInput(String(s.floor)) : ""} onChange={(e) => set("floor", parseToman(e.target.value))} dir="ltr" className="field text-left" placeholder="۰ = بدون کف" /></Field>
            <Field label="رفتار زیر کف"><Select value={s.belowFloor} onChange={(v) => set("belowFloor", v as PayScheme["belowFloor"])} options={BELOW} /></Field>
          </div>
        )}
        {s.mode === "commission" && <Field label="تهاتر حقوق با کمیسیون (draw)"><Select value={s.draw} onChange={(v) => set("draw", v as PayScheme["draw"])} options={DRAW} /></Field>}
        <div>
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-extrabold text-navy">
            <span>پله‌های فروش</span>
            <button onClick={() => set("tiers", [...s.tiers, { from: 0, ratePct: "0.5" }])} className="text-mint-deep hover:underline">+ پله</button>
          </div>
          <div className="space-y-1.5">
            {s.tiers.map((t, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-mist">از</span>
                <input value={t.from ? fmtInput(String(t.from)) : ""} onChange={(e) => set("tiers", s.tiers.map((x, j) => (j === i ? { ...x, from: parseToman(e.target.value) } : x)))} dir="ltr" className="field w-44 py-2! text-left text-[12px]" placeholder="مبلغ فروش" />
                <input value={t.ratePct} onChange={(e) => set("tiers", s.tiers.map((x, j) => (j === i ? { ...x, ratePct: e.target.value.replace(/[^\d.]/g, "") } : x)))} dir="ltr" className="field w-20 py-2! text-center text-[12px]" />
                <span className="text-[11px] font-bold text-mist">٪</span>
                <button onClick={() => set("tiers", s.tiers.filter((_, j) => j !== i))} className="text-mist hover:text-rose-soft" aria-label="حذف پله"><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
          {s.tiers.length > 0 && <div className="mt-2"><Field label="روش پله"><Select value={s.tierMethod} onChange={(v) => set("tierMethod", v as PayScheme["tierMethod"])} options={METHOD} /></Field></div>}
        </div>
        <div className="grid gap-3 border-t border-navy/8 pt-3 sm:grid-cols-2">
          <Field label="تاریخ اجرا" error={err?.fields?.effectiveFrom}><JalaliDateInput value={from} onChange={setFrom} /></Field>
          <div className="flex items-end"><button onClick={() => { setErr(null); save.mutate(); }} disabled={save.isPending} className="btn-triboon w-full justify-center py-3 text-[12.5px]">ذخیرهٔ نسخهٔ تازه</button></div>
        </div>
        {err && !err.fields?.effectiveFrom && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}
        {row.versions.length > 0 && <div className="flex flex-wrap gap-1.5">{row.versions.map((v) => <Chip key={v.id} tone="mist">از {v.effectiveFrom}</Chip>)}</div>}
      </section>

      <section className="glass space-y-3.5 rounded-3xl p-5">
        <h3 className="flex items-center gap-2 text-[14px] font-black text-navy-deep"><Calculator size={15} /> شبیه‌ساز</h3>
        <p className="text-[11px] font-bold leading-6 text-mist">طرح بالا (حتی ذخیره‌نشده) روی اعداد دستی یا روی ماه واقعی این کارشناس اجرا می‌شود؛ خروجی گام‌به‌گام است.</p>
        <label className="flex cursor-pointer items-center gap-2 text-[12px] font-extrabold text-navy">
          <input type="checkbox" className="tri-check" checked={sim.real} onChange={(e) => setSim({ ...sim, real: e.target.checked })} /> از ماه واقعی بخوان
        </label>
        {sim.real ? (
          <Select value={sim.period} onChange={(v) => setSim({ ...sim, period: v })} options={periods.map((p) => ({ value: p, label: periodLabel(p) }))} />
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="فروش پایه"><input value={sim.sales} onChange={(e) => setSim({ ...sim, sales: fmtInput(e.target.value) })} dir="ltr" className="field text-left" placeholder="۱٬۲۰۰٬۰۰۰٬۰۰۰" /></Field>
            <Field label="کمیسیون تریبون"><input value={sim.triboon} onChange={(e) => setSim({ ...sim, triboon: fmtInput(e.target.value) })} dir="ltr" className="field text-left" placeholder="۰" /></Field>
            <Field label="کمیسیون کوشا"><input value={sim.kousha} onChange={(e) => setSim({ ...sim, kousha: fmtInput(e.target.value) })} dir="ltr" className="field text-left" placeholder="۰" /></Field>
          </div>
        )}
        <Field label="مانده از ماه قبل" hint="منفی = بدهی"><input value={sim.carry} onChange={(e) => setSim({ ...sim, carry: e.target.value.startsWith("-") ? `-${fmtInput(e.target.value)}` : fmtInput(e.target.value) })} dir="ltr" className="field text-left" placeholder="۰" /></Field>
        <button onClick={() => run.mutate()} disabled={run.isPending} className="btn-ghost px-4 py-2.5 text-[12px]"><Calculator size={14} /> اجرا</button>
        {run.data && (
          <div className="light-inset rounded-2xl p-4">
            <div className="mb-2 text-[11px] font-bold text-mist">فروش پایه: {fmtToman(run.data.inputs.sales)} · کمیسیون تریبون {faNum(Number(run.data.inputs.triboon).toLocaleString("en-US"))} · کوشا {faNum(Number(run.data.inputs.kousha).toLocaleString("en-US"))}</div>
            {run.data.lines.map((l, i) => (
              <div key={i} className="flex items-center justify-between py-1 text-[12px] font-bold text-navy">
                <span>{l.label} <span className="text-[10px] text-mist">({LINE_TYPE_LABELS[l.type]})</span></span>
                <span className={Number(l.amount) < 0 ? "text-rose-soft" : ""} dir="ltr">{faNum(Number(l.amount).toLocaleString("en-US", { maximumFractionDigits: 3 }))}</span>
              </div>
            ))}
            {run.data.lines.length === 0 && <p className="text-[11.5px] font-bold text-mist">خروجی ندارد</p>}
            {run.data.warnings.map((w) => <p key={w} className="mt-1 text-[11px] font-bold text-gold-deep">{w}</p>)}
            <div className="mt-2 flex items-center justify-between border-t border-navy/10 pt-2 text-[13px] font-black text-navy-deep"><span>مبلغ نهایی</span><span dir="ltr">{fmtToman(run.data.rounded)}</span></div>
          </div>
        )}
      </section>
    </div>
  );
}
