import { useRef, useState } from "react";
import { FileText, Link2, Loader2, Paperclip, Plus, Trash2, X } from "lucide-react";
import { faNum } from "@triboon/shared";

export interface LinkItem { url: string; title: string | null }

const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
export const isHttpUrl = (u: string) => { try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; } };

/** افزودن لینک‌های مرجع (صفحهٔ محصول، نمونه، فروشگاه مدنظر…). */
export function LinksEditor({ links, onChange, max = 10, disabled }: { links: LinkItem[]; onChange: (l: LinkItem[]) => void; max?: number; disabled?: boolean }) {
  const [url, setUrl] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const add = () => {
    let u = url.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    if (!isHttpUrl(u) || !u.includes(".")) { setErr("لینک معتبر نیست"); return; }
    if (links.some((l) => l.url === u)) { setErr("این لینک قبلاً اضافه شده"); return; }
    onChange([...links, { url: u, title: null }]);
    setUrl(""); setErr(null);
  };
  return (
    <div>
      {links.length > 0 && (
        <ul className="mb-2 space-y-1.5">
          {links.map((l, i) => (
            <li key={l.url} className="light-inset flex items-center gap-2 rounded-xl px-3 py-2">
              <Link2 size={14} className="shrink-0 text-mist" />
              <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" className="min-w-0 flex-1 truncate text-start text-[12px] font-bold text-navy hover:text-mint-deep">{l.title || hostOf(l.url)}<span className="text-mist/70"> · {l.url.replace(/^https?:\/\//, "").slice(0, 60)}</span></a>
              {!disabled && <button type="button" onClick={() => onChange(links.filter((_, j) => j !== i))} aria-label="حذف لینک" className="text-mist hover:text-rose-soft"><X size={14} /></button>}
            </li>
          ))}
        </ul>
      )}
      {!disabled && links.length < max && (
        <div className="flex gap-2">
          <input value={url} onChange={(e) => { setUrl(e.target.value); setErr(null); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            dir="ltr" placeholder="https://…" aria-label="لینک" className="field flex-1 text-left text-[12.5px]" />
          <button type="button" onClick={add} className="btn-ghost shrink-0 px-3.5 text-[12px]"><Plus size={14} /> افزودن</button>
        </div>
      )}
      {err && <p className="mt-1 text-[11px] font-bold text-rose-soft">{err}</p>}
    </div>
  );
}

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,application/pdf";
const MAX_BYTES = 5 * 1024 * 1024;
const sizeLabel = (n: number) => (n >= 1024 * 1024 ? `${faNum((n / 1024 / 1024).toFixed(1))} مگابایت` : `${faNum(Math.max(1, Math.round(n / 1024)))} کیلوبایت`);

/** انتخاب فایل: عکس یا PDF تا ۵ مگابایت. فایل‌های محلی (هنوز آپلودنشده) یا پیوست‌های سرور را نشان می‌دهد. */
export function FilePicker({ files, onAdd, max = 10, busy }: { files: File[]; onAdd: (f: File[]) => void; max?: number; busy?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const pick = (list: FileList | null) => {
    if (!list) return;
    const ok: File[] = [];
    for (const f of Array.from(list)) {
      if (!ACCEPT.split(",").includes(f.type)) { setErr(`«${f.name}»: فقط عکس یا PDF مجاز است`); continue; }
      if (f.size > MAX_BYTES) { setErr(`«${f.name}»: بیش از ۵ مگابایت است`); continue; }
      ok.push(f);
    }
    if (ok.length) setErr(null);
    onAdd(ok.slice(0, Math.max(0, max - files.length)));
    if (ref.current) ref.current.value = "";
  };
  return (
    <div>
      <input ref={ref} type="file" accept={ACCEPT} multiple hidden onChange={(e) => pick(e.target.files)} />
      <button type="button" disabled={busy || files.length >= max} onClick={() => ref.current?.click()}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-navy/20 px-4 py-3 text-[12px] font-extrabold text-mist transition hover:border-mint/50 hover:text-mint-deep disabled:opacity-50">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Paperclip size={15} />} افزودن عکس یا PDF (تا ۵ مگابایت)
      </button>
      {err && <p className="mt-1 text-[11px] font-bold text-rose-soft">{err}</p>}
    </div>
  );
}

/** پیش‌نمایش فایل‌های انتخاب‌شده قبل از ثبت. */
export function PendingFiles({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  if (!files.length) return null;
  return (
    <ul className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="light-inset relative overflow-hidden rounded-xl">
          {f.type.startsWith("image/") ? <img src={URL.createObjectURL(f)} alt={f.name} className="h-20 w-full object-cover" /> : <div className="grid h-20 place-items-center text-mist"><FileText size={26} /></div>}
          <div className="truncate px-2 py-1 text-[10.5px] font-bold text-navy" dir="ltr">{f.name}</div>
          <div className="px-2 pb-1 text-[9.5px] font-bold text-mist">{sizeLabel(f.size)}</div>
          <button type="button" onClick={() => onRemove(i)} aria-label="حذف فایل" className="absolute left-1 top-1 grid size-6 place-items-center rounded-full bg-black/55 text-white"><Trash2 size={12} /></button>
        </li>
      ))}
    </ul>
  );
}

export interface ServerAttachment { id: number; filename: string; mime: string; size: number }

/** پیوست‌های ذخیره‌شده؛ عکس‌ها بندانگشتی و با کلیک در برگهٔ جدید باز می‌شوند. */
export function AttachmentGrid({ items, onDelete, canDelete }: { items: ServerAttachment[]; onDelete?: (id: number) => void; canDelete?: boolean }) {
  if (!items.length) return null;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((a) => (
        <li key={a.id} className="light-inset group relative overflow-hidden rounded-xl">
          <a href={`/api/requests/attachments/${a.id}`} target="_blank" rel="noopener noreferrer" className="block">
            {a.mime.startsWith("image/") ? <img src={`/api/requests/attachments/${a.id}`} alt={a.filename} loading="lazy" className="h-24 w-full object-cover" />
              : <div className="grid h-24 place-items-center text-mist"><FileText size={30} /></div>}
            <div className="truncate px-2 py-1 text-[10.5px] font-bold text-navy" dir="ltr">{a.filename}</div>
            <div className="px-2 pb-1 text-[9.5px] font-bold text-mist">{sizeLabel(a.size)}</div>
          </a>
          {canDelete && onDelete && (
            <button type="button" onClick={() => onDelete(a.id)} aria-label="حذف پیوست" className="absolute left-1 top-1 grid size-6 place-items-center rounded-full bg-black/55 text-white opacity-0 transition group-hover:opacity-100 focus:opacity-100"><Trash2 size={12} /></button>
          )}
        </li>
      ))}
    </ul>
  );
}
