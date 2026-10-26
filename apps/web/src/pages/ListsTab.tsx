import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, Upload } from "lucide-react";
import { faNum, formatJalali, isoToJalali, tehranIsoDate } from "@triboon/shared";
import type { ApiErrorBody } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { Chip, Field, Select } from "../components/ui";
import { JalaliDateInput } from "../components/JalaliDateInput";

interface ListRow { id: number; kind: "reportage" | "backlink"; title: string; effectiveFrom: string; isActive: boolean; items: number }
interface UploadResult { id: number; count: number; skipped: number; diff: { previousCount: number; added: number; removed: number; addedSample: string[]; removedSample: string[] } }

const KIND_LABEL = { reportage: "رپورتاژ", backlink: "بک‌لینک" } as const;

/** آپلود multipart؛ تابع api() فقط JSON می‌فرستد. */
async function uploadList(form: FormData): Promise<UploadResult> {
  let res: Response;
  try { res = await fetch("/api/barter-lists", { method: "POST", body: form, credentials: "same-origin" }); }
  catch { throw new ApiError(0, "ارتباط با سرور برقرار نشد"); }
  const data = await res.json().catch(() => null);
  if (!res.ok) { const b = data as ApiErrorBody | null; throw new ApiError(res.status, b?.error ?? `خطای ${res.status}`, b?.fields); }
  return data as UploadResult;
}

export function ListsTab() {
  const can = useCan();
  const qc = useQueryClient();
  const { toast } = useApp();
  const lists = useQuery({ queryKey: ["lists"], queryFn: () => api<ListRow[]>("/barter-lists") });
  const file = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<string>("reportage");
  const [title, setTitle] = useState("");
  const [from, setFrom] = useState(tehranIsoDate(new Date()));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f = file.current?.files?.[0];
    if (!f) { setErr(new ApiError(400, "فایل اکسل را انتخاب کنید", { file: "الزامی است" })); return; }
    const form = new FormData();
    form.set("file", f); form.set("kind", kind); form.set("title", title); form.set("effectiveFrom", from);
    setBusy(true); setErr(null); setResult(null);
    try {
      const r = await uploadList(form);
      setResult(r);
      qc.invalidateQueries({ queryKey: ["lists"] });
      toast("لیست جدید فعال شد", "success");
      setTitle(""); if (file.current) file.current.value = "";
    } catch (e2) { setErr(e2 instanceof ApiError ? e2 : new ApiError(0, "آپلود نشد")); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
      <section className="glass rounded-3xl p-5">
        <h3 className="mb-3 text-[14px] font-black text-navy-deep">لیست‌های تهاتر</h3>
        <div className="space-y-2">
          {lists.data?.map((l) => (
            <div key={l.id} className="light-inset flex items-center gap-3 rounded-2xl p-3">
              <FileSpreadsheet size={18} className="shrink-0 text-vio" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-extrabold text-navy-deep">{l.title}</div>
                <div className="text-[10.5px] font-bold text-mist">{KIND_LABEL[l.kind]} · از {faNum(formatJalali(isoToJalali(l.effectiveFrom)))} · {faNum(l.items)} دامنه</div>
              </div>
              <Chip tone={l.isActive ? "growth" : "mist"}>{l.isActive ? "فعال" : "بایگانی"}</Chip>
            </div>
          ))}
        </div>
      </section>

      {can("settings.manage") ? (
        <form onSubmit={submit} className="glass space-y-3.5 rounded-3xl p-5">
          <h3 className="text-[14px] font-black text-navy-deep">آپلود نسخهٔ تازه</h3>
          <p className="text-[11px] font-bold leading-6 text-mist">ستون اول فایل اکسل باید دامنه‌ها باشد. نسخهٔ فعال قبلی از همین نوع بایگانی می‌شود و تفاوت‌ها را نشان می‌دهیم.</p>
          <Field label="نوع لیست"><Select value={kind} onChange={setKind} options={[{ value: "reportage", label: "رپورتاژ" }, { value: "backlink", label: "بک‌لینک" }]} /></Field>
          <Field label="عنوان" error={err?.fields?.title}><input value={title} onChange={(e) => setTitle(e.target.value)} className="field" placeholder="مثلاً پیشنهاد تهاتر رپورتاژ مهر ۱۴۰۵" /></Field>
          <Field label="تاریخ اجرا" error={err?.fields?.effectiveFrom}><JalaliDateInput value={from} onChange={setFrom} /></Field>
          <Field label="فایل اکسل" error={err?.fields?.file}>
            <input ref={file} type="file" accept=".xlsx" className="field text-[12px] file:me-3 file:rounded-full file:border-0 file:bg-mint/10 file:px-3 file:py-1 file:text-[11px] file:font-extrabold file:text-mint-deep" />
          </Field>
          {err && !err.fields && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-soft">{err.message}</p>}
          <button disabled={busy || !title.trim()} className="btn-triboon w-full justify-center py-2.5 text-[12.5px] disabled:opacity-50"><Upload size={14} /> {busy ? "در حال بارگذاری…" : "آپلود و فعال‌سازی"}</button>
          {result && (
            <div className="rounded-2xl bg-growth/8 p-3.5 text-[11.5px] font-bold leading-6 text-growth-deep">
              {faNum(result.count)} دامنه ثبت شد{result.skipped > 0 && ` (${faNum(result.skipped)} ردیف نامعتبر رد شد)`}.
              نسبت به نسخهٔ قبل ({faNum(result.diff.previousCount)} دامنه): <b>{faNum(result.diff.added)}</b> اضافه و <b>{faNum(result.diff.removed)}</b> حذف.
              {result.diff.removedSample.length > 0 && <div className="mt-1 text-rose-soft" dir="ltr">− {result.diff.removedSample.slice(0, 8).join("، ")}</div>}
              {result.diff.addedSample.length > 0 && <div className="mt-1" dir="ltr">+ {result.diff.addedSample.slice(0, 8).join("، ")}</div>}
            </div>
          )}
        </form>
      ) : (
        <p className="glass rounded-3xl p-5 text-[12px] font-bold text-mist">آپلود لیست فقط برای مدیر سیستم فعال است.</p>
      )}
    </div>
  );
}
