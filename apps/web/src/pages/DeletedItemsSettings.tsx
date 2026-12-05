import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { fmtDate, fmtTime, formatDeletionRow } from "@triboon/shared";
import { api } from "../lib/api";
import { Chip, EmptyHint, ListSkeleton } from "../components/ui";

interface AuditRow {
  id: number;
  at: string;
  actor: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  via: string | null;
  tool: string | null;
  before?: unknown;
  after?: unknown;
}

const PAGE = 80;

export function DeletedItemsTab() {
  const [extra, setExtra] = useState<AuditRow[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const q = useQuery({
    queryKey: ["audit", "deletions"],
    queryFn: () => api<AuditRow[]>(`/audit?deletions=1&limit=${PAGE}&offset=0`),
  });

  const list = [...(q.data ?? []), ...extra];

  useEffect(() => {
    if (q.data && q.data.length < PAGE) setHasMore(false);
  }, [q.data]);

  const loadMore = async () => {
    const nextOffset = list.length;
    setLoadingMore(true);
    try {
      const chunk = await api<AuditRow[]>(`/audit?deletions=1&limit=${PAGE}&offset=${nextOffset}`);
      setExtra((prev) => [...prev, ...chunk]);
      if (chunk.length < PAGE) setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section className="glass rounded-3xl p-4 sm:p-5">
      <div className="mb-3 flex items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-rose-soft/12 text-rose-deep"><Trash2 size={16} /></span>
        <div className="min-w-0">
          <h2 className="text-[14px] font-black text-navy-deep">حذف‌شده‌ها</h2>
          <p className="mt-0.5 text-[11px] font-bold leading-5 text-mist">
            سجل حذف، بایگانی و ابطال — فقط برای مدیر تهاتر و مدیر سیستم.
          </p>
        </div>
      </div>

      {q.isPending && <ListSkeleton rows={8} />}
      {q.isError && <p className="py-6 text-center text-[12px] font-bold text-rose-soft">{(q.error as Error).message}</p>}
      {list.length === 0 && !q.isPending && <EmptyHint icon={<Trash2 size={22} />} text="هنوز موردی در سجل حذف ثبت نشده است." />}

      {list.length > 0 && (
        <div className="scroll-thin max-h-[min(70vh,42rem)] overflow-y-auto rounded-2xl border border-navy/8">
          <div className="sticky top-0 z-10 hidden grid-cols-[minmax(0,1fr)_5.5rem_4.5rem] gap-2 border-b border-navy/8 bg-panel/95 px-3 py-2 text-[10px] font-black text-mist backdrop-blur sm:grid">
            <span>مورد</span>
            <span className="text-left">زمان</span>
            <span className="text-left">کاربر</span>
          </div>
          <ul>
            {list.map((row) => {
              const { typeLabel, actionLabel, title, reason } = formatDeletionRow(row);
              const at = new Date(row.at);
              const actor = row.actor ?? "سیستم";
              return (
                <li key={row.id} className="border-b border-navy/6 px-3 py-2.5 last:border-0 sm:grid sm:grid-cols-[minmax(0,1fr)_5.5rem_4.5rem] sm:items-start sm:gap-2">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-extrabold leading-snug text-navy-deep">{title}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <Chip tone="mist">{typeLabel}</Chip>
                      <Chip tone="rose">{actionLabel}</Chip>
                      {row.via === "mcp" && <Chip tone="vio">MCP</Chip>}
                    </div>
                    {reason && (
                      <p className="mt-2 rounded-xl bg-surface/70 px-2.5 py-1.5 text-[11px] font-bold leading-5 text-navy/85">
                        <span className="text-mist">توضیح: </span>{reason}
                      </p>
                    )}
                    <p className="mt-1.5 text-[10.5px] font-bold text-mist sm:hidden">
                      {actor} · {fmtDate(at)} {fmtTime(at)}
                    </p>
                  </div>
                  <div className="hidden text-left text-[10.5px] font-bold leading-4 text-mist sm:block">
                    <div className="text-[11px] font-extrabold text-navy">{fmtDate(at)}</div>
                    <div>{fmtTime(at)}</div>
                  </div>
                  <div className="hidden truncate text-left text-[11px] font-extrabold text-navy sm:block" title={actor}>
                    {actor}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {list.length > 0 && hasMore && (q.data?.length ?? 0) >= PAGE && (
        <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className="btn-ghost mt-3 w-full py-2 text-[12px] disabled:opacity-50">
          {loadingMore ? "در حال بارگذاری…" : "قدیمی‌تر"}
        </button>
      )}
    </section>
  );
}