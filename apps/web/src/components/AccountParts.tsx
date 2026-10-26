import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CalendarClock, CheckCircle2, ExternalLink, FileText, MessageCircle, Paperclip, Pencil, Phone, Plus, ShieldAlert, Trash2 } from "lucide-react";
import {
  ACK_LABELS, ASSET_KINDS, ASSET_LABELS, BASIS_LABELS, ENTRY_LABELS, FACILITY_BASES, FACILITY_STATUS_LABELS, faNum, fmtInput, fmtShort, fmtToman, formatJalali, isoToJalali, parseToman, tehranIsoDate,
  type AccountSummaryDto, type AssetKind, type EntryDto, type FacilityBasis, type FacilityDto, type FacilityDirection, type SupplierFiltersDto,
} from "@triboon/shared";
import { api, ApiError, uploadFile } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { Chip, Field, Modal, MultiChips, Select } from "./ui";
import { JalaliDateInput } from "./JalaliDateInput";
import { FilePicker, PendingFiles } from "./RequestExtras";

/** «۳ روز پیش» / «امروز» برای یک تاریخ ISO (برخلاف relDay که برای پیگیری‌هاست و «عقب‌افتاده» می‌گوید). */
export const ago = (iso: string) => {
  const d = Math.round((Date.now() - Date.parse(`${iso.slice(0, 10)}T12:00:00Z`)) / 86_400_000);
  return d <= 0 ? "امروز" : d === 1 ? "دیروز" : d < 60 ? `${faNum(d)} روز پیش` : `${faNum(Math.round(d / 30))} ماه پیش`;
};

/** تاریخ میلادی ISO را شمسی با ارقام فارسی نشان می‌دهد. */
export const jd = (iso: string) => faNum(formatJalali(isoToJalali(iso.slice(0, 10))));

const BASIS_ICON: Record<FacilityBasis, typeof Phone> = { verbal: Phone, chat: MessageCircle, written: FileText, contract: FileText, invoice: FileText };

/** نوار «مصرف از تعهد»؛ رنگ سبز تا ۸۰٪، نارنجی تا ۱۰۰٪ و قرمز اگر از تعهد گذشته باشد. */
export function UsageBar({ used, total, height = 8 }: { used: number; total: number; height?: number }) {
  const pct = total > 0 ? Math.min(100, (Math.max(0, used) / total) * 100) : used > 0 ? 100 : 0;
  const color = used > total ? "#c8193f" : pct >= 80 ? "#d97706" : "#008a76";
  return (
    <div className="overflow-hidden rounded-full bg-surface" style={{ height }} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

export const netText = (net: number) =>
  net === 0 ? "حساب صاف است" : net > 0 ? `ما ${fmtToman(net)} به آن‌ها بدهکاریم` : `آن‌ها ${fmtToman(-net)} به ما بدهکارند`;

/** سه کارت خلاصه: دریافتی، اعطایی و تراز. */
export function SummaryCards({ s, portal }: { s: AccountSummaryDto; portal?: boolean }) {
  const dir = (key: FacilityDirection, title: string, hint: string, tone: string) => {
    const t = s[key];
    return (
      <div className="glass rounded-3xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <span className={`grid size-8 place-items-center rounded-xl ${tone}`}>{key === "received" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}</span>
          <div className="min-w-0"><h3 className="text-[13.5px] font-black text-navy-deep">{title}</h3><p className="text-[10px] font-bold text-mist">{hint}</p></div>
        </div>
        <div className="mt-4 text-[22px] font-black tabular-nums text-navy-deep">{fmtShort(t.remaining)}<span className="ms-1.5 text-[11px] font-extrabold text-mist">مانده</span></div>
        <div className="mt-2"><UsageBar used={t.used} total={t.committed} /></div>
        <div className="mt-2 flex justify-between text-[10.5px] font-bold text-mist">
          <span>استفاده: <b className="text-navy">{fmtShort(t.used)}</b></span><span>تعهد: <b className="text-navy">{fmtShort(t.committed)}</b></span>
        </div>
        {t.overdrawn > 0 && <p className="mt-2 flex items-center gap-1 text-[10.5px] font-extrabold text-rose-soft"><AlertTriangle size={12} /> {fmtShort(t.overdrawn)} بیش از تعهد</p>}
      </div>
    );
  };
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {dir("received", portal ? "اعتبار دریافتی ما از شما" : "دریافتی", portal ? "اعتباری که شما به تریبون داده‌اید" : "آن‌ها به ما اعتبار داده‌اند", "bg-vio/10 text-vio")}
      {dir("given", portal ? "اعتبار اعطایی ما به شما" : "اعطایی", portal ? "اعتباری که تریبون به شما داده است" : "ما به آن‌ها اعتبار داده‌ایم", "bg-growth/10 text-growth-deep")}
      <div className="glass rounded-3xl p-4 sm:p-5">
        <h3 className="text-[13.5px] font-black text-navy-deep">تراز حساب</h3>
        <p className="text-[10px] font-bold text-mist">دریافت‌شده − تحویل‌شده − پرداخت نقدی</p>
        <div className={`mt-4 text-[17px] font-black leading-7 ${s.net === 0 ? "text-navy" : s.net > 0 ? "text-gold-deep" : "text-vio"}`}>
          {portal ? (s.net === 0 ? "حساب صاف است" : s.net > 0 ? `تریبون ${fmtToman(s.net)} به شما بدهکار است` : `شما ${fmtToman(-s.net)} به تریبون بدهکارید`) : netText(s.net)}
        </div>
        <div className="mt-3 space-y-1 text-[10.5px] font-bold text-mist">
          {s.paymentsOut > 0 && <div>پرداخت نقدی ما: <b className="text-navy">{fmtToman(s.paymentsOut)}</b></div>}
          {s.paymentsIn > 0 && <div>دریافت نقدی از آن‌ها: <b className="text-navy">{fmtToman(s.paymentsIn)}</b></div>}
          {s.expiringSoon > 0 && <div className="flex items-center gap-1 text-gold-deep"><CalendarClock size={11} /> {faNum(s.expiringSoon)} تعهد تا ۳۰ روز دیگر منقضی می‌شود</div>}
          {s.openDisputes > 0 && <div className="flex items-center gap-1 text-rose-soft"><ShieldAlert size={11} /> {faNum(s.openDisputes)} ردیف مورد اعتراض</div>}
        </div>
      </div>
    </div>
  );
}

/** کارت یک تعهد. */
export function FacilityCard({ f, onUse, onEdit, onAdmin, portal }: {
  f: FacilityDto; onUse?: () => void; onEdit?: () => void; onAdmin?: (a: "amount" | "close" | "cancel" | "reopen") => void; portal?: boolean;
}) {
  const can = useCan();
  const Icon = BASIS_ICON[f.basis];
  const closed = f.status !== "active";
  return (
    <article className={`glass rounded-3xl p-4 sm:p-5 ${closed ? "opacity-75" : ""}`}>
      <header className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="text-[14px] font-black text-navy-deep">{f.title}</h4>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Chip tone={f.direction === "received" ? "vio" : "growth"}>{f.direction === "received" ? "دریافتی" : "اعطایی"}</Chip>
            <Chip tone="mist">{ASSET_LABELS[f.assetKind]}</Chip>
            {!f.legacy && <Chip tone={f.basis === "verbal" || f.basis === "chat" ? "gold" : "sky"}><Icon size={10} /> {BASIS_LABELS[f.basis]}</Chip>}
            {f.legacy && <Chip tone="sky">خودکار از توافق‌ها</Chip>}
            {closed && <Chip tone="rose">{FACILITY_STATUS_LABELS[f.status]}</Chip>}
            {f.overdrawn && <Chip tone="rose"><AlertTriangle size={10} /> بیش از تعهد</Chip>}
            {f.expired && !closed && f.remaining > 0 && <Chip tone="rose">منقضی شده</Chip>}
            {!f.expired && f.expiresInDays !== null && f.expiresInDays <= 30 && !closed && f.remaining > 0 && <Chip tone="gold"><CalendarClock size={10} /> {faNum(f.expiresInDays)} روز تا انقضا</Chip>}
          </div>
        </div>
        <div className="text-end">
          <div className="text-[19px] font-black tabular-nums text-navy-deep">{fmtShort(Math.max(0, f.remaining))}</div>
          <div className="text-[10px] font-bold text-mist">{f.remaining < 0 ? "بیش از تعهد" : "مانده"}</div>
        </div>
      </header>
      <div className="mt-3"><UsageBar used={f.used} total={f.amount} /></div>
      <div className="mt-1.5 flex justify-between text-[10.5px] font-bold text-mist">
        <span>استفاده: <b className="text-navy">{fmtToman(f.used)}</b></span><span>تعهد: <b className="text-navy">{fmtToman(f.amount)}</b></span>
      </div>
      {(f.evidence || f.orgNames.length > 0 || f.validUntil || (f.closedReason && closed)) && (
        <ul className="mt-3 space-y-0.5 text-[11px] font-bold text-navy/80">
          {f.evidence && <li>شاهد: {f.evidence}</li>}
          {f.orgNames.length > 0 && <li>شرکت‌های گروه: {f.orgNames.join("، ")}</li>}
          {f.validUntil && <li>اعتبار تا: {jd(f.validUntil)}</li>}
          {closed && f.closedReason && <li className="text-rose-soft">دلیل: {f.closedReason}</li>}
        </ul>
      )}
      {!portal && f.internalNote && <p className="mt-2 rounded-xl bg-gold/10 px-3 py-2 text-[11px] font-bold leading-5 text-gold-deep">یادداشت داخلی: {f.internalNote}</p>}
      {!portal && (f.evidenceUrl || f.attachments.length > 0) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {f.evidenceUrl && <a href={f.evidenceUrl} target="_blank" rel="noopener noreferrer nofollow" className="flex items-center gap-1 rounded-full bg-surface px-3 py-1 text-[10.5px] font-extrabold text-vio hover:underline"><ExternalLink size={11} /> لینک شاهد</a>}
          {f.attachments.map((a) => (
            <a key={a.id} href={`/api/accounts/attachments/${a.id}`} target="_blank" rel="noopener noreferrer" title={a.filename} className="overflow-hidden rounded-lg border border-navy/10">
              {a.mime.startsWith("image/") ? <img src={`/api/accounts/attachments/${a.id}`} alt={a.filename} loading="lazy" className="size-12 object-cover" /> : <span className="grid size-12 place-items-center text-mist"><FileText size={18} /></span>}
            </a>
          ))}
        </div>
      )}
      {!portal && !f.legacy && (
        <footer className="mt-4 flex flex-wrap items-center gap-2 border-t border-navy/8 pt-3">
          {!closed && can("accounts.manage") && <button onClick={onUse} className="btn-triboon px-4 py-2 text-[11.5px]"><Plus size={13} /> ثبت استفاده</button>}
          {can("accounts.manage") && <button onClick={onEdit} className="btn-ghost px-3 py-2 text-[11.5px]"><Pencil size={12} /> ویرایش</button>}
          {can("accounts.admin") && f.status === "active" && <button onClick={() => onAdmin?.("amount")} className="btn-ghost px-3 py-2 text-[11.5px]">تغییر مبلغ</button>}
          {can("accounts.admin") && f.status === "active" && <button onClick={() => onAdmin?.("close")} className="btn-ghost px-3 py-2 text-[11.5px]">بستن</button>}
          {can("accounts.admin") && f.status === "closed" && <button onClick={() => onAdmin?.("reopen")} className="btn-ghost px-3 py-2 text-[11.5px]">بازکردن دوباره</button>}
          {can("accounts.admin") && f.status === "active" && f.used === 0 && <button onClick={() => onAdmin?.("cancel")} className="btn-ghost px-3 py-2 text-[11.5px] text-rose-soft"><Trash2 size={12} /> لغو</button>}
        </footer>
      )}
    </article>
  );
}

/* ---------- فرم تعهد ---------- */
export function FacilityForm({ supplierId, facility, onDone }: { supplierId: string; facility?: FacilityDto; onDone: () => void }) {
  const { toast } = useApp();
  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000 });
  const [direction, setDirection] = useState<FacilityDirection>(facility?.direction ?? "received");
  const [assetKind, setAssetKind] = useState<AssetKind>(facility?.assetKind ?? "goods");
  const [title, setTitle] = useState(facility?.title ?? "");
  const [amount, setAmount] = useState(facility ? fmtInput(String(facility.amount)) : "");
  const [basis, setBasis] = useState<FacilityBasis>(facility?.basis ?? "written");
  const [evidence, setEvidence] = useState(facility?.evidence ?? "");
  const [evidenceUrl, setEvidenceUrl] = useState(facility?.evidenceUrl ?? "");
  const [validUntil, setValidUntil] = useState(facility?.validUntil ?? "");
  const [orgIds, setOrgIds] = useState<string[]>((facility?.orgIds ?? []).map(String));
  const [note, setNote] = useState(facility?.internalNote ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState<ApiError | null>(null);
  const editing = !!facility;
  const save = useMutation({
    mutationFn: async () => {
      const shared = { assetKind, title: title.trim(), basis, evidence: evidence.trim() || null, evidenceUrl: evidenceUrl.trim() || null, validUntil: validUntil || null, orgIds: orgIds.map(Number), internalNote: note.trim() || null };
      const id = editing
        ? (await api(`/accounts/facilities/${facility!.id}`, { method: "PUT", body: shared }), facility!.id)
        : (await api<{ id: string }>(`/accounts/${supplierId}/facilities`, { method: "POST", body: { ...shared, direction, amount: parseToman(amount) } })).id;
      let failed = 0;
      for (const f of files) { try { await uploadFile(`/accounts/facilities/${id}/attachments`, f); } catch { failed++; } }
      return failed;
    },
    onSuccess: (failed) => { toast(editing ? "تعهد ذخیره شد" : "تعهد ثبت شد", "success"); if (failed) toast(`${faNum(failed)} پیوست آپلود نشد`, "danger"); onDone(); },
    onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "ذخیره نشد")),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate(); }} className="space-y-3.5 pt-2">
      <h3 className="text-[16px] font-black text-navy-deep">{editing ? "ویرایش تعهد" : "تعهد اعتبار تازه"}</h3>
      {!editing && (
        <div className="grid grid-cols-2 gap-2">
          {(["received", "given"] as const).map((d) => (
            <button type="button" key={d} onClick={() => setDirection(d)} aria-pressed={direction === d}
              className={`rounded-2xl border p-3 text-start transition ${direction === d ? "border-mint/60 bg-mint/[0.07]" : "border-navy/12"}`}>
              <div className="flex items-center gap-1.5 text-[12.5px] font-black text-navy-deep">{d === "received" ? <ArrowDownLeft size={14} className="text-vio" /> : <ArrowUpRight size={14} className="text-growth-deep" />} {d === "received" ? "دریافتی" : "اعطایی"}</div>
              <p className="mt-1 text-[10.5px] font-bold leading-5 text-mist">{d === "received" ? "آن‌ها به ما اعتبار داده‌اند (ما کالا/خدمت می‌گیریم)" : "ما به آن‌ها اعتبار داده‌ایم (آن‌ها از رسانهٔ ما استفاده می‌کنند)"}</p>
            </button>
          ))}
        </div>
      )}
      <Field label="عنوان" error={err?.fields?.title}><input value={title} onChange={(e) => setTitle(e.target.value)} className="field" placeholder="مثلاً: خرید تجهیزات اداری از مسترکالا" autoFocus /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="مبلغ تعهد (تومان)" error={err?.fields?.amount}>
          <input value={amount} onChange={(e) => setAmount(fmtInput(e.target.value))} disabled={editing} inputMode="numeric" dir="ltr" className="field text-left disabled:opacity-60" placeholder="۱٬۰۰۰٬۰۰۰٬۰۰۰" />
        </Field>
        <Field label="نوع"><Select value={assetKind} onChange={(v) => setAssetKind(v as AssetKind)} options={ASSET_KINDS.map((k) => ({ value: k, label: ASSET_LABELS[k] }))} /></Field>
      </div>
      {editing && <p className="-mt-2 text-[10.5px] font-bold text-mist">برای تغییر مبلغ از «تغییر مبلغ» روی کارت تعهد استفاده کنید (با دلیل ثبت می‌شود).</p>}
      <Field label="تعهد چطور گرفته شد؟" hint="لفظی و چتی هم ثبت می‌شود؛ شاهدش را بنویسید">
        <div className="flex flex-wrap gap-1.5">
          {FACILITY_BASES.map((b) => (
            <button type="button" key={b} onClick={() => setBasis(b)} aria-pressed={basis === b}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-extrabold transition ${basis === b ? "border-mint bg-mint text-white" : "border-navy/12 text-mist hover:text-navy"}`}>{BASIS_LABELS[b]}</button>
          ))}
        </div>
      </Field>
      <Field label="توضیح شاهد" error={err?.fields?.evidence}><input value={evidence} onChange={(e) => setEvidence(e.target.value)} className="field" placeholder="مثلاً: تلفنی با آقای احمدی، ۱۲ آبان" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="لینک شاهد" hint="اختیاری" error={err?.fields?.evidenceUrl}><input value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} dir="ltr" className="field text-left" placeholder="https://…" /></Field>
        <Field label="اعتبار تا" hint="اختیاری"><JalaliDateInput value={validUntil} onChange={setValidUntil} showPeriod={false} /></Field>
      </div>
      <Field label="شرکت‌های گروه ذی‌نفع" hint="یک یا چند شرکت — اختیاری">
        <MultiChips value={orgIds} onChange={setOrgIds} ariaLabel="شرکت‌های ذی‌نفع" options={(filters.data?.organizations ?? []).map((o) => ({ value: String(o.id), label: o.name }))} />
      </Field>
      <Field label="یادداشت داخلی" hint="برای طرف‌حساب نمایش داده نمی‌شود"><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="field resize-y text-[12.5px]" /></Field>
      <Field label="عکس چت یا سند" hint="اختیاری — فقط برای ما دیده می‌شود">
        <PendingFiles files={files} onRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))} />
        <FilePicker files={[...files, ...Array(facility?.attachments.length ?? 0) as File[]]} onAdd={(f) => setFiles((x) => [...x, ...f])} busy={save.isPending} />
      </Field>
      {err && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-soft">{err.message}</p>}
      <button disabled={save.isPending || title.trim().length < 2 || (!editing && parseToman(amount) <= 0)} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">{save.isPending ? "در حال ذخیره…" : editing ? "ذخیره" : "ثبت تعهد"}</button>
    </form>
  );
}

/* ---------- فرم استفاده یا پرداخت ---------- */
export function EntryForm({ supplierId, facilities, facilityId, mode, onDone }: {
  supplierId: string; facilities: FacilityDto[]; facilityId?: string; mode: "usage" | "payment"; onDone: () => void;
}) {
  const { toast } = useApp();
  const can = useCan();
  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000 });
  const usable = facilities.filter((f) => !f.legacy && f.status === "active");
  const [fid, setFid] = useState(facilityId ?? usable[0]?.id ?? "");
  const f = usable.find((x) => x.id === fid);
  const [type, setType] = useState<"usage" | "adjust" | "payment_out" | "payment_in">(mode === "usage" ? "usage" : "payment_out");
  const [increases, setIncreases] = useState(true);
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(tehranIsoDate(new Date()));
  const [desc, setDesc] = useState("");
  const [orgIds, setOrgIds] = useState<string[]>([]);
  const [visible, setVisible] = useState(true);
  const [over, setOver] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<ApiError | null>(null);
  const amt = parseToman(amount);
  const adds = type === "usage" || (type === "adjust" && increases);
  const exceeds = !!f && adds && amt > f.remaining;

  const save = useMutation({
    mutationFn: () => api(`/accounts/${supplierId}/entries`, { method: "POST", body: {
      type, amount: amt, occurredOn: on, description: desc.trim() || null, orgIds: orgIds.map(Number), visible,
      ...(mode === "usage" ? { facilityId: fid, ...(type === "adjust" ? { increases } : {}), ...(over ? { allowOverdraw: true, overdrawReason: reason.trim() } : {}) } : {}),
    } }),
    onSuccess: () => { toast("ثبت شد", "success"); onDone(); },
    onError: (e) => { const x = e instanceof ApiError ? e : new ApiError(0, "ثبت نشد"); setErr(x); if (x.fields?.amount === "بیشتر از مانده") setOver(true); },
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate(); }} className="space-y-3.5 pt-2">
      <h3 className="text-[16px] font-black text-navy-deep">{mode === "usage" ? "ثبت استفاده از اعتبار" : "ثبت پرداخت نقدی"}</h3>
      {mode === "usage" ? (
        <>
          <Field label="از کدام تعهد؟">
            <Select value={fid} onChange={setFid} placeholder="انتخاب تعهد" options={usable.map((x) => ({ value: x.id, label: `${x.direction === "received" ? "دریافتی" : "اعطایی"} · ${x.title} (مانده ${fmtShort(Math.max(0, x.remaining))})` }))} />
          </Field>
          {f && <p className="-mt-1 text-[11px] font-bold text-mist">{f.direction === "received" ? "ما از این اعتبار کالا/خدمت گرفته‌ایم." : "آن‌ها از اعتبار رسانه‌ای/پنلی ما استفاده کرده‌اند."} مانده فعلی: <b className="text-navy">{fmtToman(Math.max(0, f.remaining))}</b></p>}
          {can("accounts.admin") && (
            <div className="flex gap-1.5">
              {([["usage", "استفاده"], ["adjust", "تعدیل (اصلاح)"]] as const).map(([v, l]) => <button type="button" key={v} onClick={() => setType(v)} aria-pressed={type === v} className={`rounded-full border px-3 py-1 text-[11px] font-extrabold ${type === v ? "border-mint bg-mint text-white" : "border-navy/12 text-mist"}`}>{l}</button>)}
              {type === "adjust" && <button type="button" onClick={() => setIncreases((x) => !x)} className="rounded-full border border-navy/12 px-3 py-1 text-[11px] font-extrabold text-navy">{increases ? "مصرف زیاد شود" : "مصرف کم شود"}</button>}
            </div>
          )}
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {(["payment_out", "payment_in"] as const).map((t) => <button type="button" key={t} onClick={() => setType(t)} aria-pressed={type === t} className={`rounded-2xl border p-3 text-[12px] font-extrabold ${type === t ? "border-mint/60 bg-mint/[0.07] text-navy-deep" : "border-navy/12 text-mist"}`}>{ENTRY_LABELS[t]}</button>)}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="مبلغ (تومان)" error={err?.fields?.amount}><input value={amount} onChange={(e) => { setAmount(fmtInput(e.target.value)); setOver(false); }} inputMode="numeric" dir="ltr" className="field text-left" autoFocus placeholder="۳۰۰٬۰۰۰٬۰۰۰" /></Field>
        <Field label="تاریخ"><JalaliDateInput value={on} onChange={setOn} showPeriod={false} /></Field>
      </div>
      <Field label={mode === "usage" ? "چه کالا یا خدمتی؟" : "توضیح"} error={err?.fields?.description}><input value={desc} onChange={(e) => setDesc(e.target.value)} className="field" placeholder={mode === "usage" ? "مثلاً: ۱۰ دستگاه لپ‌تاپ" : "مثلاً: تسویهٔ نقدی ماه مهر"} /></Field>
      {mode === "usage" && (
        <Field label="کدام شرکت‌های گروه؟" hint="یک یا چند شرکت — اختیاری"><MultiChips value={orgIds} onChange={setOrgIds} ariaLabel="شرکت‌ها" options={(filters.data?.organizations ?? []).map((o) => ({ value: String(o.id), label: o.name }))} /></Field>
      )}
      <label className="flex items-center gap-2 text-[12px] font-extrabold text-navy"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} className="size-4 accent-[#c8193f]" /> برای طرف‌حساب هم نمایش داده شود</label>
      {(exceeds || over) && (
        <div className="rounded-2xl border border-gold/40 bg-gold/10 p-3 text-[11.5px] font-bold leading-6 text-gold-deep">
          این مبلغ از مانده تعهد بیشتر است. اگر قول گرفته‌اید و می‌خواهید با این حال ثبت شود، دلیلش را بنویسید.
          <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={over} onChange={(e) => setOver(e.target.checked)} className="size-4 accent-[#c8193f]" /> ثبت با وجود بیش‌بودن از تعهد</label>
          {over && <input value={reason} onChange={(e) => setReason(e.target.value)} className="field mt-2 text-[12px]" placeholder="دلیل (الزامی)" />}
        </div>
      )}
      {err && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-soft">{err.message}</p>}
      <button disabled={save.isPending || amt <= 0 || (mode === "usage" && !fid) || (over && reason.trim().length < 3)} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">{save.isPending ? "در حال ثبت…" : "ثبت"}</button>
    </form>
  );
}

/* ---------- ریز حساب ---------- */
export function EntriesList({ entries, onVoid, portal, onAck }: {
  entries: EntryDto[]; onVoid?: (e: EntryDto) => void; portal?: boolean; onAck?: (e: EntryDto, state: "confirmed" | "disputed") => void;
}) {
  const can = useCan();
  if (!entries.length) return <p className="py-6 text-center text-[12px] font-bold text-mist">هنوز ردیفی ثبت نشده.</p>;
  return (
    <ul className="divide-y divide-navy/6">
      {entries.map((e) => {
        const payment = e.type === "payment_in" || e.type === "payment_out";
        const sign = e.type === "adjust" && !e.increases ? -1 : 1;
        return (
          <li key={e.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3 ${e.voided ? "opacity-50" : ""}`}>
            <div className="w-[88px] shrink-0 text-[11px] font-bold tabular-nums text-mist">{jd(e.occurredOn)}</div>
            <div className="min-w-[200px] flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`text-[12.5px] font-black ${e.voided ? "line-through" : ""} text-navy-deep`}>{e.legacy ? (e.description?.startsWith("اعتبار از توافق") ? "اعتبار از توافق" : "استفاده (از توافق‌ها)") : ENTRY_LABELS[e.type]}</span>
                {e.facilityTitle && <span className="text-[11px] font-bold text-mist">· {e.facilityTitle}</span>}
                {e.orgNames.map((n) => <Chip key={n} tone="mist">{n}</Chip>)}
                {!e.visible && !portal && <Chip tone="gold">فقط داخلی</Chip>}
                {e.ack === "confirmed" && <Chip tone="growth"><CheckCircle2 size={10} /> {portal ? "تأیید شد" : ACK_LABELS.confirmed}</Chip>}
                {e.ack === "disputed" && <Chip tone="rose"><ShieldAlert size={10} /> {ACK_LABELS.disputed}</Chip>}
                {e.voided && <Chip tone="rose">باطل</Chip>}
              </div>
              {(e.description && !e.legacy) && <p className="mt-0.5 text-[11.5px] font-bold text-navy/80">{e.description}</p>}
              {e.legacy && e.description && <p className="mt-0.5 text-[11.5px] font-bold text-navy/80">{e.description}</p>}
              {e.ackNote && e.ack === "disputed" && <p className="mt-0.5 text-[11px] font-bold text-rose-soft">اعتراض: {e.ackNote}</p>}
              {e.voided && e.voidReason && <p className="mt-0.5 text-[11px] font-bold text-rose-soft">دلیل ابطال: {e.voidReason}</p>}
              {!portal && e.createdByName && <p className="mt-0.5 text-[10px] font-bold text-mist/80">ثبت: {e.createdByName}</p>}
            </div>
            <div className={`w-32 shrink-0 text-end text-[13px] font-black tabular-nums ${payment ? "text-gold-deep" : sign < 0 ? "text-growth-deep" : "text-navy-deep"}`}>
              {sign < 0 ? "−" : ""}{fmtToman(e.amount)}
            </div>
            <div className="flex w-[150px] shrink-0 justify-end gap-1.5">
              {!portal && !e.voided && !e.legacy && can("accounts.admin") && <button onClick={() => onVoid?.(e)} className="rounded-full px-2.5 py-1 text-[10.5px] font-extrabold text-mist hover:bg-rose-soft/10 hover:text-rose-soft">ابطال</button>}
              {portal && !e.voided && !e.legacy && e.ack === "none" && (
                <>
                  <button onClick={() => onAck?.(e, "confirmed")} className="rounded-full bg-growth/10 px-3 py-1 text-[11px] font-extrabold text-growth-deep hover:bg-growth/20">تأیید</button>
                  <button onClick={() => onAck?.(e, "disputed")} className="rounded-full bg-rose-soft/10 px-3 py-1 text-[11px] font-extrabold text-rose-soft hover:bg-rose-soft/20">اعتراض</button>
                </>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function VoidDialog({ entry, onClose, onDone }: { entry: EntryDto | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const [reason, setReason] = useState("");
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: () => api(`/accounts/entries/${entry!.id}/void`, { method: "POST", body: { reason: reason.trim() } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["accounts"] }); toast("ردیف باطل شد", "success"); setReason(""); onDone(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ابطال نشد", "danger"),
  });
  return (
    <Modal open={!!entry} onClose={onClose}>
      {entry && (
        <form onSubmit={(e) => { e.preventDefault(); run.mutate(); }} className="space-y-4 pt-2">
          <h3 className="text-[16px] font-black text-navy-deep">ابطال ردیف</h3>
          <p className="text-[12px] font-bold leading-6 text-navy/80">ردیف «{entry.description || ENTRY_LABELS[entry.type]}» به مبلغ {fmtToman(entry.amount)} باطل می‌شود. حذف نمی‌شود و در سابقه می‌ماند، ولی در جمع‌ها نمی‌آید.</p>
          <Field label="دلیل ابطال"><input value={reason} onChange={(e) => setReason(e.target.value)} className="field" autoFocus /></Field>
          <button disabled={run.isPending || reason.trim().length < 3} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">ابطال ردیف</button>
        </form>
      )}
    </Modal>
  );
}

export { Paperclip };
