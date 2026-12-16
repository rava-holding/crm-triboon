import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ExternalLink, Pencil, Search, UserPlus } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { faNum, fmtAgo, type ContactListDto, type ContactListItem, type SupplierListDto } from "@triboon/shared";
import { api } from "../lib/api";
import { ContactForm } from "./Suppliers";
import { SuppliersTabs } from "../components/SuppliersTabs";
import { Avatar, colorFor, EmptyHint, Modal, PhoneActions } from "../components/ui";

const PAGE = 40;
const CHANNEL_LABEL = { tel: "تلفن", whatsapp: "واتساپ", meet: "حضوری" } as const;

/** فهرست همهٔ مخاطب‌های تأمین‌کننده‌ها در یک جا؛ افزودن و ویرایش با همان فرم صفحهٔ تأمین‌کننده. */
export function ContactsPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const hasPhone = params.get("phone") === "1";
  const channel = params.get("channel") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const set = (k: string, v: string) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); if (k !== "page") n.delete("page"); return n; }, { replace: true });

  // جست‌وجو با کمی تأخیر؛ مقدار تایپ‌شده در ورودی محلی می‌ماند
  const [term, setTerm] = useState(q);
  useEffect(() => { const t = setTimeout(() => term !== q && set("q", term.trim()), 300); return () => clearTimeout(t); }, [term]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useQuery({
    queryKey: ["contacts", q, hasPhone, channel, page],
    queryFn: () => api<ContactListDto>(`/contacts?limit=${PAGE}&offset=${(page - 1) * PAGE}${q ? `&q=${encodeURIComponent(q)}` : ""}${hasPhone ? "&hasPhone=1" : ""}${channel ? `&channel=${channel}` : ""}`),
    placeholderData: keepPreviousData,
  });
  const [editing, setEditing] = useState<{ supplierId: string; supplierName: string; edit?: ContactListItem } | null>(null);
  const [picking, setPicking] = useState(false);
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));

  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-[11px] font-extrabold transition ${on ? "border-vio bg-vio text-ink" : "border-navy/12 bg-panel text-mist hover:text-navy"}`;

  return (
    <div className="space-y-4">
      <SuppliersTabs current="contacts" />
      <section className="glass space-y-3 rounded-3xl px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 basis-full sm:flex-1 sm:basis-auto sm:max-w-sm">
            <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
            <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="جست‌وجوی نام، سمت، شماره یا تأمین‌کننده…" aria-label="جست‌وجوی مخاطب" className="field rounded-full! py-2.5! pr-10! text-[12px]" />
          </div>
          <span className="text-[11px] font-bold text-mist">{list.data ? `${faNum(total)} مخاطب` : "…"}</span>
          <button onClick={() => setPicking(true)} className="btn-triboon ms-auto px-4 py-2.5 text-[12px]"><UserPlus size={14} /> افزودن مخاطب</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button onClick={() => { set("phone", ""); set("channel", ""); }} aria-pressed={!hasPhone && !channel} className={chip(!hasPhone && !channel)}>همه</button>
          <button onClick={() => set("phone", hasPhone ? "" : "1")} aria-pressed={hasPhone} className={chip(hasPhone)}>دارای شماره</button>
          {(["whatsapp", "tel"] as const).map((c) => <button key={c} onClick={() => set("channel", channel === c ? "" : c)} aria-pressed={channel === c} className={chip(channel === c)}>{CHANNEL_LABEL[c]}</button>)}
        </div>
      </section>

      {list.isError && <p className="py-10 text-center text-[12px] font-bold text-rose-soft">بارگذاری مخاطب‌ها انجام نشد</p>}
      {list.data && list.data.items.length === 0 && <EmptyHint icon={<UserPlus size={22} />} text="مخاطبی با این فیلتر پیدا نشد" />}

      {list.data && list.data.items.length > 0 && (
        <section className={`glass overflow-hidden rounded-3xl transition-opacity ${list.isFetching ? "opacity-70" : ""}`}>
          <ul className="divide-y divide-navy/6">
            {list.data.items.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition hover:bg-mint/[0.04]">
                <Avatar name={c.name ?? c.supplierName} color={colorFor(c.supplierName)} size={34} />
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate text-[12.5px] font-black text-navy-deep">{c.name ?? <span className="text-mist">بدون نام</span>}{c.role && <span className="ms-2 text-[10.5px] font-bold text-mist">{c.role}</span>}</p>
                  <Link to={`/suppliers/${c.supplierId}`} className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-[11px] font-bold text-vio hover:underline" dir="auto">
                    <span className="truncate">{c.supplierName}</span><ExternalLink size={10} className="shrink-0" />
                  </Link>
                </div>
                <div className="flex items-center gap-2">
                  {c.phone ? (
                    <PhoneActions phone={c.phone} display={c.phoneDisplay} size="sm" />
                  ) : <span className="text-[10.5px] font-bold text-mist" dir="ltr">{c.phoneRaw ?? "بدون شماره"}</span>}
                </div>
                <div className="flex w-28 flex-col text-[10.5px] font-bold text-mist">
                  <span>{faNum(c.calls)} تماس</span>
                  {c.lastCallAt && <span>{fmtAgo(c.lastCallAt)}</span>}
                </div>
                {c.doNotContact && <span className="rounded-full bg-rose-soft/10 px-2 py-0.5 text-[9.5px] font-black text-rose-deep">تماس نگیرید</span>}
                <button onClick={() => setEditing({ supplierId: c.supplierId, supplierName: c.supplierName, edit: c })} aria-label={`ویرایش ${c.name ?? "مخاطب"}`} title="ویرایش"
                  className="ms-auto grid size-8 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy"><Pencil size={14} /></button>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav className="flex items-center justify-center gap-3 border-t border-navy/8 px-4 py-3 text-[11.5px] font-extrabold" aria-label="صفحه‌بندی">
              <button disabled={page <= 1} onClick={() => set("page", String(page - 1))} className="btn-ghost px-4 py-1.5 disabled:opacity-40">قبلی</button>
              <span className="tabular-nums text-mist">{faNum(page)} از {faNum(pages)}</span>
              <button disabled={page >= pages} onClick={() => set("page", String(page + 1))} className="btn-ghost px-4 py-1.5 disabled:opacity-40">بعدی</button>
            </nav>
          )}
        </section>
      )}

      <Modal open={picking} onClose={() => setPicking(false)} label="انتخاب تأمین‌کننده">
        {picking && <SupplierPicker onPick={(s) => { setPicking(false); setEditing({ supplierId: s.id, supplierName: s.name }); }} />}
      </Modal>
      <Modal open={!!editing} onClose={() => setEditing(null)} label={editing?.edit ? "ویرایش مخاطب" : "افزودن مخاطب"}>
        {editing && (
          <div className="space-y-3">
            <p className="pe-10 text-[11px] font-bold text-mist">تأمین‌کننده: <b className="text-navy-deep" dir="auto">{editing.supplierName}</b></p>
            <ContactForm
              key={editing.edit?.id ?? "new"}
              supplierId={editing.supplierId}
              edit={editing.edit && {
                id: editing.edit.id, name: editing.edit.name, role: editing.edit.role, channel: editing.edit.channel,
                phone: editing.edit.phone, phoneDisplay: editing.edit.phoneDisplay, phoneRaw: editing.edit.phoneRaw,
                phoneExtension: editing.edit.phoneExtension, phoneExtensionDisplay: editing.edit.phoneExtensionDisplay, attnName: editing.edit.attnName,
              }}
              onDone={() => setEditing(null)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}

/** اول تأمین‌کننده را پیدا کن، بعد فرم مخاطب باز می‌شود. */
function SupplierPicker({ onPick }: { onPick: (s: { id: string; name: string }) => void }) {
  const [term, setTerm] = useState("");
  const res = useQuery({
    queryKey: ["suppliers", "pick", term],
    queryFn: () => api<SupplierListDto>(`/suppliers?q=${encodeURIComponent(term.trim())}`),
    enabled: term.trim().length >= 2,
  });
  return (
    <div className="space-y-3">
      <h3 className="pe-10 text-[15px] font-black text-navy-deep">مخاطب برای کدام تأمین‌کننده؟</h3>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
        <input autoFocus value={term} onChange={(e) => setTerm(e.target.value)} placeholder="نام یا دامنهٔ تأمین‌کننده…" className="field pr-10!" />
      </div>
      <ul className="max-h-72 space-y-0.5 overflow-y-auto">
        {term.trim().length < 2 && <li className="p-3 text-[11.5px] font-bold text-mist">حداقل دو حرف بنویسید.</li>}
        {res.data?.items.slice(0, 12).map((s) => (
          <li key={s.id}>
            <button onClick={() => onPick({ id: s.id, name: s.name })} className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-start transition hover:bg-surface/70">
              <span className="truncate text-[12.5px] font-extrabold text-navy-deep" dir="auto">{s.name}</span>
              {s.domain && s.domain !== s.name && <span className="truncate text-[10.5px] font-bold text-mist" dir="ltr">{s.domain}</span>}
            </button>
          </li>
        ))}
        {res.data && res.data.items.length === 0 && <li className="p-3 text-[11.5px] font-bold text-mist">تأمین‌کننده‌ای پیدا نشد.</li>}
      </ul>
    </div>
  );
}
