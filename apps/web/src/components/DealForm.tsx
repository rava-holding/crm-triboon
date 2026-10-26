import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Trash2 } from "lucide-react";
import {
  DEAL_LINE_KINDS, DEAL_LINE_LABELS, fmtInput, fmtToman, parseToman, tehranIsoDate,
  type DealDto, type DealLineKind, type SupplierFiltersDto, type SupplierListDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { JalaliDateInput } from "./JalaliDateInput";
import { Field, Modal, Select } from "./ui";

interface LineState { kind: DealLineKind; amount: string; listKind: "reportage" | "backlink" }
export interface DealFormTarget {
  /** ویرایش توافق موجود */
  deal?: DealDto;
  /** ثبت توافق جدید برای تأمین‌کنندهٔ مشخص */
  supplier?: { id: string; name: string };
  leadId?: string | null;
}

const LIST_KIND_OPTIONS = [{ value: "reportage", label: "رپورتاژ" }, { value: "backlink", label: "بک‌لینک" }];
const KIND_OPTIONS = DEAL_LINE_KINDS.map((k) => ({ value: k, label: DEAL_LINE_LABELS[k] }));
const USAGE_OPTIONS = [{ value: "unknown", label: "نامشخص" }, { value: "used", label: "استفاده شده" }, { value: "unused", label: "استفاده نشده" }];

/** انتخاب تأمین‌کننده با جست‌وجو؛ فقط وقتی فرم بدون تأمین‌کنندهٔ ازپیش‌تعیین‌شده باز شود. */
export function SupplierPicker({ onPick }: { onPick: (s: { id: string; name: string }) => void }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const res = useQuery({
    queryKey: ["suppliers", "pick", debounced],
    queryFn: () => api<SupplierListDto>(`/suppliers?q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2, placeholderData: keepPreviousData,
  });
  return (
    <div>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="نام یا دامنهٔ تأمین‌کننده…" className="field pr-10!" autoFocus />
      </div>
      <div className="mt-2 max-h-52 space-y-1 overflow-y-auto">
        {res.data?.items.map((s) => (
          <button key={s.id} type="button" onClick={() => onPick({ id: s.id, name: s.name })}
            className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-[12.5px] font-bold text-navy hover:bg-surface/70">
            <span dir="ltr" className="truncate">{s.name}</span>
            {s.domain && s.domain !== s.name && <span className="text-[10.5px] text-mist" dir="ltr">{s.domain}</span>}
          </button>
        ))}
        {res.data && res.data.items.length === 0 && <p className="px-3 py-3 text-center text-[11.5px] font-bold text-mist">موردی پیدا نشد</p>}
      </div>
    </div>
  );
}

export function DealFormModal({ target, onClose }: { target: DealFormTarget | null; onClose: () => void }) {
  return (
    <Modal open={!!target} onClose={onClose} wide>
      {target && <DealFormBody key={target.deal?.id ?? target.supplier?.id ?? "new"} target={target} onClose={onClose} />}
    </Modal>
  );
}

function DealFormBody({ target, onClose }: { target: DealFormTarget; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const editing = target.deal ?? null;
  const [supplier, setSupplier] = useState<{ id: string; name: string } | null>(
    editing ? { id: editing.supplierId, name: editing.supplierName } : target.supplier ?? null,
  );
  const [date, setDate] = useState(editing?.dealDate ?? tehranIsoDate(new Date()));
  const [lines, setLines] = useState<LineState[]>(
    editing
      ? editing.lines.map((l) => ({ kind: l.kind, amount: fmtInput(String(l.amount)), listKind: l.listKind ?? "reportage" }))
      : [{ kind: "list_media", amount: "", listKind: "reportage" }],
  );
  const [recipient, setRecipient] = useState(editing?.recipientOrgId ? String(editing.recipientOrgId) : "");
  const [goods, setGoods] = useState(editing?.goods ?? "");
  const [cashPaid, setCashPaid] = useState(editing?.cashPaidAmount ? fmtInput(String(editing.cashPaidAmount)) : "");
  const [isAsset, setIsAsset] = useState(editing?.isAsset ?? false);
  const [usage, setUsage] = useState<string>(editing?.usage ?? "unknown");
  const [resoldTo, setResoldTo] = useState(editing?.resoldTo ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [err, setErr] = useState<{ message: string; fields?: Record<string, string> } | null>(null);

  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000 });
  const total = useMemo(() => lines.reduce((s, l) => s + parseToman(l.amount), 0), [lines]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        dealDate: date,
        recipientOrgId: recipient ? Number(recipient) : null,
        goods: goods.trim() || null,
        note: note.trim() || null,
        isAsset, usage,
        resoldTo: resoldTo.trim() || null,
        cashPaidAmount: parseToman(cashPaid),
        lines: lines.map((l) => ({ kind: l.kind, amount: parseToman(l.amount), ...(l.kind === "list_media" ? { listKind: l.listKind } : {}) })),
      };
      return editing
        ? api<DealDto>(`/deals/${editing.id}`, { method: "PATCH", body })
        : api<DealDto>("/deals", { method: "POST", body: { ...body, supplierId: supplier!.id, leadId: target.leadId ?? null } });
    },
    onSuccess: () => {
      for (const k of ["deals", "credits", "suppliers", "calls", "leads", "dashboard", "requests"]) qc.invalidateQueries({ queryKey: [k] });
      toast(editing ? "توافق ویرایش شد" : "توافق ثبت شد", "success");
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? { message: e.message, fields: e.fields } : { message: "ذخیره نشد" }),
  });

  const setLine = (i: number, patch: Partial<LineState>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const canSave = !!supplier && total > 0 && lines.every((l) => parseToman(l.amount) > 0) && !save.isPending;

  return (
    <form onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate(); }} className="space-y-4">
      <h3 className="text-[16px] font-black text-navy-deep">{editing ? "ویرایش توافق" : "ثبت توافق"}</h3>

      {!supplier ? (
        <Field label="تأمین‌کننده"><SupplierPicker onPick={setSupplier} /></Field>
      ) : (
        <div className="flex items-center justify-between rounded-2xl bg-growth/8 px-4 py-2.5">
          <span className="text-[13px] font-black text-navy-deep" dir="ltr">{supplier.name}</span>
          {!editing && !target.supplier && <button type="button" onClick={() => setSupplier(null)} className="text-[11px] font-extrabold text-mist hover:text-navy">تغییر</button>}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="تاریخ توافق" hint="تعیین‌کنندهٔ دورهٔ تسویه" error={err?.fields?.dealDate}>
          <JalaliDateInput value={date} onChange={setDate} />
        </Field>
        <Field label="دریافت‌کنندهٔ رسانه (شرکت گروه)" hint="اختیاری">
          <Select value={recipient} onChange={setRecipient} placeholder="—"
            options={[{ value: "", label: "—" }, ...(filters.data?.organizations ?? []).map((o) => ({ value: String(o.id), label: o.name }))]} />
        </Field>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between text-[12px] font-extrabold text-navy">
          <span>ردیف‌های مبلغ</span>
          <span className="text-[11px] text-growth-deep tabular-nums">جمع: {fmtToman(total)}</span>
        </div>
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-2xl border border-navy/8 p-2.5 sm:grid-cols-[170px_120px_1fr_auto]">
              <Select value={l.kind} onChange={(v) => setLine(i, { kind: v as DealLineKind })} options={KIND_OPTIONS} />
              {l.kind === "list_media"
                ? <Select value={l.listKind} onChange={(v) => setLine(i, { listKind: v as LineState["listKind"] })} options={LIST_KIND_OPTIONS} />
                : <span className="hidden sm:block" />}
              <input value={l.amount} onChange={(e) => setLine(i, { amount: fmtInput(e.target.value) })} dir="ltr" inputMode="numeric"
                placeholder="مبلغ (تومان)" className="field col-span-2 text-left sm:col-span-1" />
              <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} disabled={lines.length === 1} aria-label="حذف ردیف"
                className="grid size-8 place-items-center rounded-full text-mist hover:bg-rose-soft/10 hover:text-rose-soft disabled:opacity-30">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setLines((ls) => [...ls, { kind: "list_media", amount: "", listKind: "reportage" }])}
          className="mt-2 flex items-center gap-1.5 text-[11.5px] font-extrabold text-mint-deep hover:underline"><Plus size={13} /> افزودن ردیف</button>
        <p className="mt-1.5 text-[10.5px] font-bold leading-5 text-mist">«رسانه از لیست» و «شارژ پنل یکتانت» به اعتبار تأمین‌کننده اضافه می‌شوند؛ «نقد دریافتی» و «سایر» نه.</p>
        {err?.fields?.lines && <p className="mt-1 text-[11px] font-bold text-rose-soft">{err.fields.lines}</p>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="کالا / خدمت دریافتی" hint="اختیاری"><input value={goods} onChange={(e) => setGoods(e.target.value)} className="field" /></Field>
        <Field label="نقد پرداخت‌شده توسط ما" hint="اختیاری — خارج از مبالغ بالا">
          <input value={cashPaid} onChange={(e) => setCashPaid(fmtInput(e.target.value))} dir="ltr" inputMode="numeric" className="field text-left" placeholder="۰" />
        </Field>
        <Field label="وضعیت استفاده"><Select value={usage} onChange={setUsage} options={USAGE_OPTIONS} /></Field>
        <Field label="فروخته‌شده به" hint="اختیاری"><input value={resoldTo} onChange={(e) => setResoldTo(e.target.value)} className="field" /></Field>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 text-[12px] font-extrabold text-navy">
        <input type="checkbox" checked={isAsset} onChange={(e) => setIsAsset(e.target.checked)} className="tri-check" />
        دارایی است (کالا/خدمتِ قابل نگه‌داری، نه هزینه)
      </label>

      <Field label="یادداشت" hint="اختیاری"><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="field resize-none text-[12px]" /></Field>

      {err && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-soft">{err.message}</p>}
      <div className="flex gap-2.5">
        <button type="submit" disabled={!canSave} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-50">{save.isPending ? "در حال ذخیره…" : editing ? "ذخیرهٔ تغییرات" : "ثبت توافق"}</button>
        <button type="button" onClick={onClose} className="btn-ghost px-5 py-2.5 text-[12.5px]">انصراف</button>
      </div>
    </form>
  );
}
