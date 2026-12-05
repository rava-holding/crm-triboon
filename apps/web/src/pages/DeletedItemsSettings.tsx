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
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="grid size-9 place-items-center rounded-xl bg-rose-soft/12 text-rose-deep"><Trash2 size={17} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-black text-navy-deep">حذف‌شده‌ها</h2>
          <p className="mt-1 text-[11.5px] font-bold leading-6 text-mist">
            هر حذف، بایگانی، ابطال یا ادغام در سیستم با تاریخ، ساعت و نام انجام‌دهنده اینجا ثبت می‌شود. فقط مدیر تهاتر و مدیر سیستم این صفحه را می‌بینند.
          </p>
        </div>
      </div>

      {q.isPending && <ListSkeleton rows={8} />}
      {q.isError && <p className="py-6 text-center text-[12px] font-bold text-rose-soft">{(q.error as Error).message}</p>}
      {list.length === 0 && !q.isPending && <EmptyHint icon={<Trash2 size={22} />} text="هنوز موردی در سجل حذف ثبت نشده است." />}

      <ul className="divide-y divide-navy/8">
        {list.map((row) => {
          const { typeLabel, actionLabel, detail } = formatDeletionRow(row);
          const at = new Date(row.at);
          return (
            <li key={row.id} className="flex flex-wrap items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-extrabold text-navy-deep">
                  <span>{typeLabel}</span>
                  <Chip tone="rose">{actionLabel}</Chip>
                  {row.via === "mcp" && <Chip tone="vio">MCP</Chip>}
                </div>
                {detail && <p className="mt-1 text-[11.5px] font-bold text-navy/85">{detail}</p>}
                {row.entityId && <p className="mt-0.5 text-[10px] font-bold text-mist ltr text-right" dir="ltr">{row.entityId}</p>}
              </div>
              <div className="text-left text-[10.5px] font-bold leading-5 text-mist sm:min-w-[7.5rem]">
                <div>{fmtDate(at)}</div>
                <div>{fmtTime(at)}</div>
                <div className="mt-1 text-[11px] font-extrabold text-navy">{row.actor ?? "سیستم"}</div>
              </div>
            </li>
          );
        })}
      </ul>

      {list.length > 0 && hasMore && (q.data?.length ?? 0) >= PAGE && (
        <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className="btn-ghost mt-4 w-full py-2.5 text-[12px] disabled:opacity-50">
          {loadingMore ? "در حال بارگذاری…" : "نمایش قدیمی‌تر"}
        </button>
      )}
    </section>
  );
}