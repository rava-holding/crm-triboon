import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Handshake, Plus, Search, Trash2 } from "lucide-react";
import {
  DEAL_LINE_KINDS, DEAL_LINE_LABELS, faNum, fmtInputLatin, fmtToman, parseToman, tehranIsoDate,
  type DealDto, type DealLineKind, type SupplierFiltersDto, type SupplierListDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { useMe } from "../lib/auth";
import { clearDraft, readDraft, useDraftSave } from "../lib/draft";
import { JalaliDateInput } from "./JalaliDateInput";
import { Field, Modal, MoneyInput, MultiChips, Select, initialOf } from "./ui";

interface LineState { kind: DealLineKind; amount: string; listKind: "reportage" | "backlink" }
export interface DealFormTarget {
  /** ویرایش توافق موجود */
  deal?: DealDto;
  /** ثبت توافق جدید برای تأمین‌کنندهٔ مشخص */
  supplier?: { id: string; name: string };
  leadId?: string | null;
  /** مبلغ تقریبی پیش‌پرشده برای ردیف اول (مثلاً از لحظهٔ موفق‌شدن سرنخ) */
  initialAmount?: number | null;
  /** خلاصه/یادداشت پیش‌پرشده (مثلاً یادداشت موفقیت سرنخ) */
  initialNote?: string | null;
}

const LIST_KIND_OPTIONS = [{ value: "reportage", label: "رپورتاژ" }, { value: "backlink", label: "بک‌لینک" }];
const KIND_OPTIONS = DEAL_LINE_KINDS.map((k) => ({ value: k, label: DEAL_LINE_LABELS[k] }));
const USAGE_OPTIONS = [{ value: "unknown", label: "نامشخص" }, { value: "used", label: "استفاده شده" }, { value: "unused", label: "استفاده نشده" }];

function DealFormSection({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-navy/8 bg-surface/40 p-4">
      <h4 className="mb-3 flex items-center gap-2 text-[12.5px] font-black text-navy-deep">
        <span className="grid size-5 place-items-center rounded-full bg-navy-deep text-[10px] font-black text-ink">{faNum(n)}</span>{title}
        {hint && <span className="text-[10.5px] font-bold text-mist">{hint}</span>}
      </h4>
      {children}
    </section>
  );
}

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
            <span dir="auto" className="truncate">{s.name}</span>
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
  const me = useMe();
  // پیش‌نویس فقط برای ثبت توافقِ تازه؛ ویرایش از روی خودِ توافق پر می‌شود
  const draftKey = `deal:${me.id}:${target.supplier?.id ?? "new"}`;
  type Draft = { supplier: { id: string; name: string } | null; date: string; lines: LineState[]; recipients: string[]; goods: string; cashPaid: string; isAsset: boolean; usage: string; resoldTo: string; note: string };
  const saved = useRef(editing ? null : readDraft<Draft>(draftKey)).current;
  const [supplier, setSupplier] = useState<{ id: string; name: string } | null>(
    editing ? { id: editing.supplierId, name: editing.supplierName } : target.supplier ?? saved?.supplier ?? null,
  );
  const [date, setDate] = useState(editing?.dealDate ?? saved?.date ?? tehranIsoDate(new Date()));
  const [lines, setLines] = useState<LineState[]>(
    editing
      ? editing.lines.map((l) => ({ kind: l.kind, amount: fmtInputLatin(String(l.amount)), listKind: l.listKind ?? "reportage" }))
      : saved?.lines?.length
        ? saved.lines
        : [{ kind: "list_media", amount: target.initialAmount ? fmtInputLatin(String(target.initialAmount)) : "", listKind: "reportage" }],
  );
  const [recipients, setRecipients] = useState<string[]>(editing ? (editing.recipientOrgIds ?? []).map(String) : saved?.recipients ?? []);
  const [goods, setGoods] = useState(editing?.goods ?? saved?.goods ?? "");
  const [cashPaid, setCashPaid] = useState(editing?.cashPaidAmount ? fmtInputLatin(String(editing.cashPaidAmount)) : saved?.cashPaid ?? "");
  const [isAsset, setIsAsset] = useState(editing?.isAsset ?? saved?.isAsset ?? false);
  const [usage, setUsage] = useState<string>(editing?.usage ?? saved?.usage ?? "unknown");
  const [resoldTo, setResoldTo] = useState(editing?.resoldTo ?? saved?.resoldTo ?? "");
  const [note, setNote] = useState(editing?.note ?? saved?.note ?? target.initialNote ?? "");
  const blank = !goods.trim() && !note.trim() && !cashPaid && !resoldTo.trim() && lines.every((l) => !l.amount);
  useDraftSave(draftKey, { supplier, date, lines, recipients, goods, cashPaid, isAsset, usage, resoldTo, note } satisfies Draft, !!editing || blank);
  const [err, setErr] = useState<{ message: string; fields?: Record<string, string> } | null>(null);

  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000 });
  const total = useMemo(() => lines.reduce((s, l) => s + parseToman(l.amount), 0), [lines]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        dealDate: date,
        recipientOrgIds: recipients.map(Number),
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
      clearDraft(draftKey);
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? { message: e.message, fields: e.fields } : { message: "ذخیره نشد" }),
  });

  const setLine = (i: number, patch: Partial<LineState>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const canSave = !!supplier && total > 0 && lines.every((l) => parseToman(l.amount) > 0) && !save.isPending;

  const KIND_STYLE: Record<DealLineKind, { dot: string; tag: string | null }> = {
    list_media: { dot: "#6d4ab5", tag: "به اعتبار رسانهٔ تأمین‌کننده اضافه می‌شود" },
    yektanet_panel: { dot: "var(--color-gold-deep)", tag: "به اعتبار پنل یکتانت اضافه می‌شود" },
    cash_received: { dot: "var(--color-growth)", tag: null },
    other: { dot: "#94a3b8", tag: null },
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate(); }} className="space-y-4">
      <header className="flex items-center gap-3 pe-10">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-growth/12 text-growth-deep"><Handshake size={21} /></span>
        <div className="min-w-0">
          <h3 className="text-[17px] font-black text-navy-deep">{editing ? "ویرایش توافق" : "ثبت توافق"}</h3>
          <p className="text-[11px] font-bold text-mist">مبلغ‌ها تومان‌اند؛ دورهٔ تسویه از تاریخ توافق تعیین می‌شود.</p>
        </div>
      </header>

      {!supplier ? (
        <Field label="تأمین‌کننده" required><SupplierPicker onPick={setSupplier} /></Field>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-growth/30 bg-growth/[0.07] px-4 py-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-growth text-[14px] font-black uppercase text-white">{initialOf(supplier.name)}</span>
          <span className="min-w-0 flex-1"><span className="block text-[10px] font-black text-growth-deep">تأمین‌کننده</span><span className="block truncate text-right text-[14px] font-black text-navy-deep" dir="auto">{supplier.name}</span></span>
          {!editing && !target.supplier && <button type="button" onClick={() => setSupplier(null)} className="text-[11px] font-extrabold text-mist hover:text-navy">تغییر</button>}
        </div>
      )}

      <DealFormSection n={1} title="زمان و گیرنده">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="تاریخ توافق" required error={err?.fields?.dealDate}><JalaliDateInput value={date} onChange={setDate} /></Field>
          <Field label="دریافت‌کنندهٔ رسانه (شرکت‌های گروه)" optional hint="یک یا چند شرکت">
            <MultiChips value={recipients} onChange={setRecipients} ariaLabel="شرکت‌های دریافت‌کننده" options={(filters.data?.organizations ?? []).map((o) => ({ value: String(o.id), label: o.name }))} />
          </Field>
        </div>
      </DealFormSection>

      <DealFormSection n={2} title="مبلغ‌ها">
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="rounded-2xl border border-navy/8 bg-panel p-2.5">
              <div className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[180px_120px_1fr_auto]">
                <div className="flex items-center gap-2"><span className="size-2.5 shrink-0 rounded-full" style={{ background: KIND_STYLE[l.kind].dot }} /><div className="min-w-0 flex-1"><Select value={l.kind} onChange={(v) => setLine(i, { kind: v as DealLineKind })} options={KIND_OPTIONS} /></div></div>
                {l.kind === "list_media"
                  ? <Select value={l.listKind} onChange={(v) => setLine(i, { listKind: v as LineState["listKind"] })} options={LIST_KIND_OPTIONS} />
                  : <span className="hidden sm:block" />}
                <div className="col-span-2 min-w-0 sm:col-span-1">
                  <MoneyInput value={l.amount} showWords suffix=""
                    onChange={(e) => setLine(i, { amount: fmtInputLatin(e.target.value) })}
                    placeholder="مبلغ (تومان)" className="pr-3! font-black" />
                </div>
                <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} disabled={lines.length === 1} aria-label="حذف ردیف"
                  className="grid size-8 place-items-center rounded-full text-mist hover:bg-rose-soft/10 hover:text-rose-soft disabled:opacity-30"><Trash2 size={14} /></button>
              </div>
              {KIND_STYLE[l.kind].tag && <p className="mt-1.5 ps-5 text-[10.5px] font-bold text-mist">↳ {KIND_STYLE[l.kind].tag}</p>}
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setLines((ls) => [...ls, { kind: "list_media", amount: "", listKind: "reportage" }])}
          className="mt-2.5 flex items-center gap-1.5 rounded-full border border-dashed border-mint/50 px-3.5 py-1.5 text-[11.5px] font-extrabold text-mint-deep hover:bg-mint/[0.06]"><Plus size={13} /> افزودن ردیف</button>
        {err?.fields?.lines && <p className="mt-1 text-[11px] font-bold text-rose-soft">{err.fields.lines}</p>}
      </DealFormSection>

      <DealFormSection n={3} title="کالا یا خدمت دریافتی" hint="اختیاری">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="چه چیزی گرفتیم؟"><input value={goods} onChange={(e) => setGoods(e.target.value)} className="field" placeholder="مثلاً: ۱۰ دستگاه لپ‌تاپ" /></Field>
          <Field label="نقد پرداخت‌شده توسط ما" hint="خارج از مبالغ بالا">
            <MoneyInput value={cashPaid} showWords suffix="" onChange={(e) => setCashPaid(fmtInputLatin(e.target.value))} className="pr-3!" placeholder="0" />
          </Field>
          <Field label="وضعیت استفاده"><Select value={usage} onChange={setUsage} options={USAGE_OPTIONS} /></Field>
          <Field label="فروخته‌شده به"><input value={resoldTo} onChange={(e) => setResoldTo(e.target.value)} className="field" /></Field>
        </div>
        <label className="mt-3 flex cursor-pointer items-center gap-2.5 text-[12px] font-extrabold text-navy">
          <input type="checkbox" checked={isAsset} onChange={(e) => setIsAsset(e.target.checked)} className="tri-check" />
          دارایی است (کالا/خدمتِ قابل نگه‌داری، نه هزینه)
        </label>
      </DealFormSection>

      <Field label="یادداشت" hint="اختیاری"><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="field resize-none text-[12px]" /></Field>

      {err && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}
      <footer className="sticky -bottom-5 z-10 -mx-5 -mb-5 flex items-center gap-3 border-t border-navy/10 bg-panel px-5 py-3.5 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
        <div className="min-w-0">
          <div className="text-[10px] font-black text-mist">جمع توافق</div>
          <div className="text-[17px] font-black tabular-nums text-growth-deep">{fmtToman(total)}</div>
        </div>
        <button type="button" onClick={onClose} className="btn-ghost ms-auto px-5 py-2.5 text-[12.5px]">انصراف</button>
        <button type="submit" disabled={!canSave} className="btn-triboon px-7 py-2.5 text-[12.5px] disabled:opacity-50">{save.isPending ? "در حال ذخیره…" : editing ? "ذخیرهٔ تغییرات" : "ثبت توافق"}</button>
      </footer>
    </form>
  );
}
