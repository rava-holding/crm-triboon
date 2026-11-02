import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FlaskConical, LogOut, X } from "lucide-react";
import { ROLE_LABELS, type DevPanelStatusDto, type DevPanelUserDto } from "@triboon/shared";
import { api } from "../lib/api";
import { useMe } from "../lib/auth";

/** بعد از تغییر هویت، همه‌چیز (کش، حالت صفحه، نشست) باید از صفر بارگذاری شود. */
const reload = () => window.location.assign("/");

/**
 * پنل توسعه‌دهنده: فقط برای مدیرِ مجاز در DEV_PANEL_ALLOWED_USERNAMES دیده می‌شود
 * و با نشست کاربر انتخاب‌شده وارد پنل او می‌شود. برای بقیه هیچ چیزی رندر نمی‌شود.
 */
export function DevPanel() {
  const me = useMe();
  const status = useQuery({
    queryKey: ["dev", "status", me.id],
    queryFn: () => api<DevPanelStatusDto>("/dev/status"),
    staleTime: Infinity,
    retry: false,
  });
  const stop = useMutation({ mutationFn: () => api("/dev/impersonate/stop", { method: "POST" }), onSuccess: reload });
  const [open, setOpen] = useState(false);

  if (!status.data?.enabled) return null;
  const impersonating = status.data.impersonating;

  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="پنل توسعه‌دهنده"
        title={impersonating ? `در پنل «${me.name}» (${ROLE_LABELS[me.role]}) هستید` : "پنل توسعه‌دهنده"}
        className={`fixed bottom-24 left-4 z-[80] grid size-10 place-items-center rounded-full shadow-lg ring-1 transition hover:scale-105 lg:bottom-5 ${impersonating ? "bg-rose-soft text-white ring-2 ring-rose-soft/40" : "bg-panel text-navy ring-navy/15 hover:text-mint-deep"}`}>
        <FlaskConical size={18} />
      </button>
      {open && <UserPicker meId={me.id} impersonating={impersonating} actorName={status.data.actorName} onStop={() => stop.mutate()} stopping={stop.isPending} onClose={() => setOpen(false)} />}
    </>
  );
}

function UserPicker({ meId, impersonating, actorName, onStop, stopping, onClose }: {
  meId: string; impersonating: boolean; actorName?: string | null; onStop: () => void; stopping: boolean; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["dev", "users"], queryFn: () => api<DevPanelUserDto[]>("/dev/users"), staleTime: 0 });
  const go = useMutation({ mutationFn: (id: string) => api(`/dev/impersonate/${id}`, { method: "POST" }), onSuccess: reload });
  const needle = q.trim().toLowerCase();
  const rows = (list.data ?? []).filter((u) => u.id !== meId && (!needle || `${u.name} ${u.username} ${ROLE_LABELS[u.role]} ${u.organizationName ?? ""}`.toLowerCase().includes(needle)));

  return (
    <div role="dialog" aria-modal="true" aria-label="ورود به پنل کاربران" className="fixed inset-0 z-[95] grid place-items-center bg-navy-deep/50 p-4" onClick={onClose}>
      <div className="flex max-h-[80dvh] w-full max-w-md flex-col rounded-2xl bg-panel p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[14px] font-extrabold text-navy-deep">ورود به پنل کاربران (تست)</h2>
          <button onClick={onClose} aria-label="بستن" className="grid size-8 place-items-center rounded-full text-mist hover:bg-surface/70"><X size={16} /></button>
        </div>
        {impersonating && (
          <button onClick={onStop} disabled={stopping}
            className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl bg-rose-soft px-3 py-2 text-[13px] font-extrabold text-white disabled:opacity-60">
            <LogOut size={14} /> بازگشت به حساب خودم{actorName ? ` (${actorName})` : ""}
          </button>
        )}
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی نام، نام کاربری یا نقش"
          className="mb-3 w-full rounded-xl border border-navy/10 bg-surface/40 px-3 py-2 text-[13px] outline-none focus:border-mint" />
        {go.isError && <p className="mb-2 text-[12px] font-bold text-rose-soft">{(go.error as Error).message}</p>}
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          {list.isPending && <li className="p-3 text-[12px] text-mist">در حال بارگذاری…</li>}
          {list.isError && <li className="p-3 text-[12px] text-rose-soft">بارگذاری فهرست ناموفق بود.</li>}
          {rows.map((u) => (
            <li key={u.id}>
              <button disabled={go.isPending} onClick={() => go.mutate(u.id)} aria-label={`ورود به حساب ${u.name}`}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-start transition hover:bg-surface/70 disabled:opacity-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold text-navy-deep">{u.name}</span>
                  <span className="block truncate text-[11px] font-bold text-mist" dir="ltr">{u.username}</span>
                </span>
                <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[10.5px] font-extrabold text-navy">
                  {ROLE_LABELS[u.role]}{u.organizationName ? ` · ${u.organizationName}` : ""}
                </span>
              </button>
            </li>
          ))}
          {list.data && !rows.length && <li className="p-3 text-[12px] text-mist">کاربری پیدا نشد.</li>}
        </ul>
      </div>
    </div>
  );
}
