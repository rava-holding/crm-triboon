import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { AlertTriangle, FileText, Link2, Loader2, Paperclip, Pencil, Trash2, X } from "lucide-react";
import { faNum, requestInfoGap, type RequestDetailDto } from "@triboon/shared";
import { HoverTip, Modal } from "./ui";

/** هشدار نرم: نیاز کم‌اطلاعات است و کشف نتیجهٔ ضعیفی می‌دهد. کشف را قفل نمی‌کند؛ با تکمیل نیاز خودکار می‌رود. */
export function NeedMoreInfo({ r }: { r: Pick<RequestDetailDto, "id" | "title" | "products" | "description" | "searchQueries" | "status" | "canEdit"> }) {
  const gap = requestInfoGap(r);
  if (!gap.low) return null;
  return (
    <div role="status" className="flex items-center gap-2 rounded-xl bg-gold/12 px-3 py-2 text-[11.5px] font-bold text-gold-deep">
      <AlertTriangle size={14} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{gap.text}</span>
      {r.canEdit && (
        <HoverTip text="تکمیل مشخصات نیاز">
          <Link to={`/request/${r.id}?edit=1`} aria-label="تکمیل مشخصات نیاز" className="grid size-7 shrink-0 place-items-center rounded-full bg-gold/15 transition hover:bg-gold/25"><Pencil size={13} /></Link>
        </HoverTip>
      )}
    </div>
  );
}

export interface LinkItem { url: string; title: string | null }

const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
export const isHttpUrl = (u: string) => { try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; } };

/** افزودن لینک‌های مرجع (صفحهٔ محصول، نمونه، فروشگاه مدنظر…). */
export function LinksEditor({ links, onChange, max = 10, disabled }: { links: LinkItem[]; onChange: (l: LinkItem[]) => void; max?: number; disabled?: boolean }) {
  const [url, setUrl] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // پیام خطا زیر نوار چسبانِ پایین مودال نماند
  useEffect(() => { if (err) box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [err]);
  const add = (raw = url) => {
    let u = raw.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    if (!isHttpUrl(u) || !u.includes(".")) { setErr("لینک معتبر نیست"); return; }
    if (links.some((l) => l.url === u)) { setErr("این لینک قبلاً اضافه شده"); return; }
    onChange([...links, { url: u, title: null }]);
    setUrl(""); setErr(null);
  };
  return (
    <div>
      <div ref={box} className="scroll-mb-28">
      {!disabled && links.length < max && (
        /* بدون دکمه: با چسباندن، Enter یا خروج از فیلد خودکار اضافه می‌شود */
        <input ref={field} value={url} onChange={(e) => { setUrl(e.target.value); setErr(null); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
          onPaste={(e) => { const t = e.clipboardData.getData("text").trim(); if (isHttpUrl(t)) { e.preventDefault(); add(t); } }}
          onBlur={() => add()}
          dir="ltr" placeholder="لینک را بچسبانید (https://…)" aria-label="لینک" className="field w-full text-left text-[12.5px]" />
      )}
      {err && <p className="mt-1 text-[11px] font-bold text-rose-soft">{err}</p>}
      </div>
      {links.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {links.map((l, i) => (
            <li key={l.url} className="light-inset flex items-center gap-2 rounded-xl px-3 py-1.5">
              <Link2 size={14} className="shrink-0 text-mist" />
              <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" className="min-w-0 flex-1 truncate text-start text-[12px] font-bold text-navy hover:text-mint-deep">{l.title || hostOf(l.url)}<span className="text-mist"> · {l.url.replace(/^https?:\/\//, "").slice(0, 60)}</span></a>
              {!disabled && <button type="button" onClick={() => { onChange(links.filter((_, j) => j !== i)); setErr(null); }} aria-label="حذف لینک" className="text-mist hover:text-rose-soft"><X size={14} /></button>}
            </li>
          ))}
        </ul>
      )}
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
  // آدرس‌ها داخل افکت ساخته و آزاد می‌شوند (با useMemo در StrictMode قبل از نمایش revoke می‌شد و عکس می‌شکست)
  const [urls, setUrls] = useState<(string | null)[]>([]);
  useEffect(() => {
    const made = files.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : null));
    setUrls(made);
    return () => made.forEach((u) => u && URL.revokeObjectURL(u));
  }, [files]);
  if (!files.length) return null;
  return (
    <ul className="mt-2 space-y-1.5">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="light-inset flex items-center gap-2.5 rounded-xl px-2 py-1.5">
          {urls[i]
            ? <img src={urls[i]!} alt="" className="size-9 shrink-0 rounded-lg object-cover" />
            : <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface text-mist"><FileText size={16} /></span>}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-start text-[11.5px] font-bold text-navy" dir="ltr">{f.name}</span>
            <span className="block text-[10px] font-bold text-mist">{sizeLabel(f.size)}</span>
          </span>
          <button type="button" onClick={() => onRemove(i)} aria-label="حذف فایل" className="grid size-7 shrink-0 place-items-center rounded-full text-mist hover:bg-surface hover:text-rose-soft"><X size={14} /></button>
        </li>
      ))}
    </ul>
  );
}

export interface ServerAttachment { id: number; filename: string; mime: string; size: number }

/** پیوست‌های ذخیره‌شده؛ عکس‌ها بندانگشتی و با کلیک در برگهٔ جدید باز می‌شوند. */
export function AttachmentGrid({ items, onDelete, canDelete }: { items: ServerAttachment[]; onDelete?: (id: number) => void; canDelete?: boolean }) {
  const [view, setView] = useState<ServerAttachment | null>(null);
  if (!items.length) return null;
  const url = (a: ServerAttachment) => `/api/requests/attachments/${a.id}`;
  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((a) => {
          const isImg = a.mime.startsWith("image/");
          const body = (
            <>
              {isImg ? <img src={url(a)} alt={a.filename} loading="lazy" className="h-24 w-full object-cover" />
                : <div className="grid h-24 place-items-center text-mist"><FileText size={30} /></div>}
              <div className="truncate px-2 py-1 text-[10.5px] font-bold text-navy" dir="ltr">{a.filename}</div>
              <div className="px-2 pb-1 text-[9.5px] font-bold text-mist">{sizeLabel(a.size)}</div>
            </>
          );
          return (
            <li key={a.id} className="light-inset group relative overflow-hidden rounded-xl">
              {/* عکس در پنجرهٔ روی صفحه باز می‌شود؛ PDF در برگهٔ جدید */}
              {isImg
                ? <button type="button" onClick={() => setView(a)} aria-label={`نمایش ${a.filename}`} className="block w-full cursor-zoom-in text-start">{body}</button>
                : <a href={url(a)} target="_blank" rel="noopener noreferrer" className="block">{body}</a>}
              {canDelete && onDelete && (
                <button type="button" onClick={() => onDelete(a.id)} aria-label="حذف پیوست" className="absolute left-1 top-1 grid size-6 place-items-center rounded-full bg-black/55 text-white opacity-0 transition group-hover:opacity-100 focus:opacity-100"><Trash2 size={12} /></button>
              )}
            </li>
          );
        })}
      </ul>
      <Modal open={!!view} onClose={() => setView(null)} wide label={view?.filename}>
        {view && (
          <div>
            <img src={url(view)} alt={view.filename} className="mx-auto max-h-[72dvh] w-auto max-w-full rounded-xl object-contain" />
            <div className="mt-3 flex items-center gap-3 text-[11.5px] font-bold text-mist">
              <span className="min-w-0 flex-1 truncate" dir="ltr">{view.filename} · {sizeLabel(view.size)}</span>
              <a href={url(view)} target="_blank" rel="noopener noreferrer" className="btn-ghost shrink-0 px-3.5 py-1.5 text-[11.5px]">باز کردن در برگهٔ جدید</a>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
