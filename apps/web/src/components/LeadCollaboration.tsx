import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageSquare, Pencil, Reply, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { type LeadTimelineFilter, type LeadTimelineItemDto, fmtAgo, fmtDate, fmtTime, stageById } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useMe } from "../lib/auth";
import { useApp } from "../lib/store";
import { Avatar, Chip, Select, colorFor } from "./ui";

const FILTERS: { value: LeadTimelineFilter; label: string }[] = [
  { value: "all", label: "همه" },
  { value: "team", label: "گفتگو" },
  { value: "call", label: "تماس" },
  { value: "message", label: "پیام تماسی" },
  { value: "note", label: "یادداشت" },
  { value: "meeting", label: "جلسه" },
  { value: "stage", label: "مرحله و پایپ‌لاین" },
];

function parseTarget(id: string): { targetType: string; targetId: string } {
  const i = id.indexOf(":");
  return { targetType: id.slice(0, i), targetId: id.slice(i + 1) };
}

export function LeadCollaborationPanel({ leadId, enabled }: { leadId: string; enabled: boolean }) {
  const me = useMe();
  const qc = useQueryClient();
  const { toast } = useApp();
  const [filter, setFilter] = useState<LeadTimelineFilter>("all");
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<LeadTimelineItemDto | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickBottom = useRef(true);

  const q = useInfiniteQuery({
    queryKey: ["leads", "timeline", leadId, filter],
    queryFn: ({ pageParam }) => api<{ items: LeadTimelineItemDto[]; nextCursor: string | null }>(
      `/leads/${leadId}/timeline?filter=${filter}&limit=25${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
    ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
    refetchInterval: enabled ? 12_000 : false,
  });

  const items = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);

  useEffect(() => {
    if (!stickBottom.current || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [items.length, q.dataUpdatedAt]);

  const send = useMutation({
    mutationFn: () => {
      const p = replyTo ? parseTarget(replyTo.id) : null;
      return api<{ id: number }>(`/leads/${leadId}/comments`, {
        method: "POST",
        body: {
          body: body.trim(),
          ...(p ? { replyToType: p.targetType, replyToId: p.targetId } : {}),
        },
      });
    },
    onSuccess: async () => {
      setBody("");
      setReplyTo(null);
      stickBottom.current = true;
      await qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId] });
      await qc.invalidateQueries({ queryKey: ["leads", "detail", leadId] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ارسال نشد", "danger"),
  });

  const react = useMutation({
    mutationFn: (p: { id: string; kind: "like" | "dislike" }) => {
      const t = parseTarget(p.id);
      return api(`/leads/${leadId}/reactions`, { method: "POST", body: { ...t, kind: p.kind } });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId] }),
  });

  return (
    <div
    className="flex min-h-0 min-w-0 flex-1 flex-col border-s border-navy/10 bg-panel/40"
      dir="rtl"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-navy/8 px-4 py-3">
        <MessageSquare size={16} className="text-vio" />
        <span className="text-[12px] font-black text-navy">گفتگو و فعالیت‌ها</span>
        <span className="ms-auto w-[140px]">
          <Select pill value={filter} onChange={(v) => setFilter(v as LeadTimelineFilter)} ariaLabel="فیلتر"
            options={FILTERS.map((f) => ({ value: f.value, label: f.label }))} />
        </span>
      </div>

      <div ref={scrollRef} className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
        onScroll={() => { if (scrollRef.current) stickBottom.current = scrollRef.current.scrollHeight - scrollRef.current.scrollTop < 120; }}>
        {q.isPending && <p className="text-center text-[11px] font-bold text-mist"><Loader2 className="mx-auto mb-1 animate-spin" size={18} />در حال بارگذاری…</p>}
        {items.map((it) => (
          <TimelineCard key={`${it.id}-${it.at}`} item={it} meId={me?.id} onReply={() => { setReplyTo(it); stickBottom.current = false; }}
            onReact={(kind) => react.mutate({ id: it.id, kind })} leadId={leadId} />
        ))}
        {q.hasNextPage && (
          <button type="button" disabled={q.isFetchingNextPage} onClick={() => { stickBottom.current = false; q.fetchNextPage(); }}
            className="mx-auto block text-[11px] font-extrabold text-vio hover:underline">
            {q.isFetchingNextPage ? "در حال بارگذاری…" : "نمایش قدیمی‌تر"}
          </button>
        )}
      </div>

      <div className="shrink-0 space-y-2 border-t border-navy/8 bg-panel p-3">
        {replyTo && (
          <div className="flex items-center gap-2 rounded-xl bg-surface/80 px-2.5 py-1.5 text-[10px] font-bold text-mist">
            <Reply size={12} /> پاسخ به: {replyTo.title}
            <button type="button" onClick={() => setReplyTo(null)} className="ms-auto text-rose-deep">لغو</button>
          </div>
        )}
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={3000}
          className="field w-full resize-none text-[12.5px]" placeholder="نظر یا پیام برای هم‌تیمی‌ها…" />
        <button type="button" disabled={!body.trim() || send.isPending} onClick={() => send.mutate()}
          className="btn-triboon w-full justify-center py-2.5 text-[12.5px] disabled:opacity-50">
          {send.isPending ? "در حال ارسال…" : "ارسال"}
        </button>
      </div>
    </div>
  );
}

function TimelineCard({ item, meId, onReply, onReact, leadId }: {
  item: LeadTimelineItemDto; meId?: string; onReply: () => void; onReact: (k: "like" | "dislike") => void; leadId: string;
}) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.detail ?? "");
  const isTeam = item.source === "comment";
  const parsed = parseTarget(item.id);
  const mine = item.actorId && meId === item.actorId;

  const save = useMutation({
    mutationFn: () => api(`/leads/${leadId}/comments/${parsed.targetId}`, { method: "PATCH", body: { body: draft.trim() } }),
    onSuccess: () => { setEditing(false); qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId] }); toast("ویرایش شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const del = useMutation({
    mutationFn: () => api(`/leads/${leadId}/comments/${parsed.targetId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId] }),
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });

  const st = (s: string | null) => { try { return s ? stageById(s).title : "—"; } catch { return s ?? "—"; } };
  const stageHint = item.fromStage || item.toStage ? `${st(item.fromStage)} ← ${st(item.toStage)}` : null;

  return (
    <article className={`rounded-2xl border p-3 ${isTeam ? "border-vio/25 bg-vio/[0.06]" : "border-navy/8 bg-ink/80"}`}>
      <div className="flex items-start gap-2.5">
        {item.actorName ? <Avatar name={item.actorName} color={colorFor(item.actorName)} size={28} /> : <span className="grid size-7 place-items-center rounded-full bg-surface text-[10px] font-black text-mist">•</span>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[11.5px] font-extrabold text-navy-deep">{item.actorName ?? "سیستم"}</span>
            <Chip tone={isTeam ? "vio" : "mist"}>{item.title}</Chip>
            {item.edited && <span className="text-[9px] font-bold text-mist">· ویرایش‌شده</span>}
          </div>
          <p className="mt-0.5 text-[9.5px] font-bold text-mist">{fmtDate(new Date(item.at))} · {fmtTime(new Date(item.at))} · {fmtAgo(item.at)}</p>
          {stageHint && <p className="mt-1 text-[10.5px] font-bold text-mint-deep">{stageHint}</p>}
          {editing ? (
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="field mt-2 w-full text-[12px]" rows={3} />
          ) : item.detail ? (
            <p className="mt-2 whitespace-pre-wrap text-[12.5px] font-bold leading-6 text-navy-deep">{item.detail}</p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-extrabold">
            <button type="button" onClick={() => onReact("like")}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${item.reactions.mine === "like" ? "border-mint bg-mint/15 text-mint-deep" : "border-navy/12 text-mist"}`}>
              <ThumbsUp size={11} /> {item.reactions.like || ""}
            </button>
            <button type="button" onClick={() => onReact("dislike")}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${item.reactions.mine === "dislike" ? "border-rose-soft/40 bg-rose-soft/10 text-rose-deep" : "border-navy/12 text-mist"}`}>
              <ThumbsDown size={11} /> {item.reactions.dislike || ""}
            </button>
            <button type="button" onClick={onReply} className="text-vio hover:underline"><Reply size={11} className="inline" /> پاسخ</button>
            {isTeam && mine && !editing && (
              <>
                <button type="button" onClick={() => setEditing(true)} className="text-mist hover:text-navy"><Pencil size={11} className="inline" /></button>
                <button type="button" onClick={() => del.mutate()} className="text-rose-deep"><Trash2 size={11} className="inline" /></button>
              </>
            )}
            {editing && (
              <button type="button" onClick={() => save.mutate()} className="text-mint-deep">ذخیره</button>
            )}
          </div>
          {item.reactions.users.length > 0 && (
            <p className="mt-1 text-[9px] font-bold text-mist" title={item.reactions.users.map((u) => `${u.name} (${u.kind === "like" ? "پسند" : "نپسند"})`).join("، ")}>
              {item.reactions.users.slice(0, 5).map((u) => u.name).join("، ")}{item.reactions.users.length > 5 ? "…" : ""}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}