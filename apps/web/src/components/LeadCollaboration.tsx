import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Loader2, MessageSquare, MoreHorizontal, Pencil, Reply, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";
import {
  type LeadThreadPageDto,
  type LeadTimelineFilter,
  type LeadTimelineItemDto,
  fmtAgo,
  fmtDate,
  fmtFollowUp,
  fmtTime,
  stageById,
} from "@triboon/shared";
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

const GOLD = "#FFC107";

type ThreadKey = { type: string; id: string };

function parseTarget(id: string): ThreadKey {
  const i = id.indexOf(":");
  return { type: id.slice(0, i), id: id.slice(i + 1) };
}

function toReactionTarget(t: ThreadKey) {
  return { targetType: t.type, targetId: t.id };
}

function chronOrder(pages: { items: LeadTimelineItemDto[] }[]) {
  return pages.slice().reverse().flatMap((p) => [...p.items].reverse());
}

function ReactionButton({ kind, count, active, onClick }: { kind: "like" | "dislike"; count: number; active: boolean; onClick: () => void }) {
  const Icon = kind === "like" ? ThumbsUp : ThumbsDown;
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded px-1 py-0.5 transition hover:bg-navy/5 motion-reduce:transition-none"
      aria-pressed={active}
    >
      <Icon
        size={14}
        className={`motion-reduce:transform-none ${active ? "scale-110 motion-safe:animate-[react-pop_0.16s_ease]" : "text-mist"}`}
        style={active ? { color: GOLD, fill: GOLD, stroke: GOLD } : { fill: "none" }}
        strokeWidth={active ? 0 : 2}
      />
      {count > 0 && <span className={`text-[10px] font-extrabold ${active ? "" : "text-mist"}`} style={active ? { color: GOLD } : undefined}>{count}</span>}
    </button>
  );
}

export function LeadCollaborationPanel({ leadId, enabled }: { leadId: string; enabled: boolean }) {
  const me = useMe();
  const qc = useQueryClient();
  const { toast } = useApp();
  const [filter, setFilter] = useState<LeadTimelineFilter>("all");
  const [body, setBody] = useState("");
  const [thread, setThread] = useState<ThreadKey | null>(null);
  const [threadQuote, setThreadQuote] = useState<LeadTimelineItemDto | null>(null);
  const [edit, setEdit] = useState<{ commentId: string; body: string } | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const threadScrollRef = useRef<HTMLDivElement>(null);
  const savedMainScroll = useRef(0);
  const stickBottomMain = useRef(true);
  const stickBottomThread = useRef(true);
  const loadingOlder = useRef(false);
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const threadItemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const sending = useRef(false);

  const q = useInfiniteQuery({
    queryKey: ["leads", "timeline", leadId, filter],
    queryFn: ({ pageParam }) => api<{ items: LeadTimelineItemDto[]; nextCursor: string | null }>(
      `/leads/${leadId}/timeline?filter=${filter}&limit=25${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
    ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: enabled && !thread,
    refetchInterval: enabled && !thread ? 12_000 : false,
  });

  const tq = useQuery({
    queryKey: ["leads", "thread", leadId, thread?.type, thread?.id],
    queryFn: () => api<LeadThreadPageDto>(
      `/leads/${leadId}/timeline/thread?anchorType=${encodeURIComponent(thread!.type)}&anchorId=${encodeURIComponent(thread!.id)}&limit=40`,
    ),
    enabled: enabled && !!thread,
    refetchInterval: enabled && thread ? 12_000 : false,
  });

  const items = useMemo(() => chronOrder(q.data?.pages ?? []), [q.data]);
  const threadReplies = tq.data?.replies ?? [];

  const scrollToBottom = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  const openThread = useCallback((item: LeadTimelineItemDto) => {
    const el = mainScrollRef.current;
    if (el) savedMainScroll.current = el.scrollTop;
    setThread(parseTarget(item.id));
    setThreadQuote(null);
    setEdit(null);
    stickBottomThread.current = true;
  }, []);

  const closeThread = useCallback(() => {
    setThread(null);
    setThreadQuote(null);
    setEdit(null);
    requestAnimationFrame(() => {
      const el = mainScrollRef.current;
      if (el) el.scrollTop = savedMainScroll.current;
    });
  }, []);

  useEffect(() => {
    stickBottomMain.current = true;
  }, [leadId, filter, enabled]);

  useEffect(() => {
    if (!enabled || q.isPending || thread) return;
    if (stickBottomMain.current) requestAnimationFrame(() => scrollToBottom(mainScrollRef.current));
  }, [enabled, q.isPending, items.length, q.dataUpdatedAt, scrollToBottom, thread]);

  useEffect(() => {
    if (!enabled || !thread || tq.isPending) return;
    if (stickBottomThread.current) requestAnimationFrame(() => scrollToBottom(threadScrollRef.current));
  }, [enabled, thread, tq.isPending, threadReplies.length, tq.dataUpdatedAt, scrollToBottom]);

  useEffect(() => {
    if (!highlightId) return;
    const t = window.setTimeout(() => setHighlightId(null), 2200);
    return () => clearTimeout(t);
  }, [highlightId]);

  useEffect(() => {
    const onBump = (e: Event) => {
      const id = (e as CustomEvent<{ leadId?: string }>).detail?.leadId;
      if (!id || id !== leadId) return;
      if (thread) stickBottomThread.current = true;
      else stickBottomMain.current = true;
      requestAnimationFrame(() => scrollToBottom(thread ? threadScrollRef.current : mainScrollRef.current));
    };
    window.addEventListener("triboon-timeline-bump", onBump);
    return () => window.removeEventListener("triboon-timeline-bump", onBump);
  }, [leadId, scrollToBottom, thread]);

  const jumpTo = useCallback(async (targetId: string, inThread = false) => {
  const scrollRef = inThread ? threadScrollRef : mainScrollRef;
  const refs = inThread ? threadItemRefs : itemRefs;
  await new Promise((r) => requestAnimationFrame(r));
  const node = refs.current.get(targetId);
    if (node && scrollRef.current) {
      node.scrollIntoView({ block: "center", behavior: "smooth" });
      setHighlightId(targetId);
      return;
    }
    if (!inThread) {
      const list = () => chronOrder(qc.getQueryData<{ pages: { items: LeadTimelineItemDto[] }[] }>(["leads", "timeline", leadId, filter])?.pages ?? []);
      let guard = 0;
      while (!list().some((x) => x.id === targetId) && q.hasNextPage && guard < 12) {
        guard++;
        const el = mainScrollRef.current;
        const prevH = el?.scrollHeight ?? 0;
        loadingOlder.current = true;
        await q.fetchNextPage();
        loadingOlder.current = false;
        await new Promise((r) => requestAnimationFrame(r));
        if (el) el.scrollTop += el.scrollHeight - prevH;
      }
      await new Promise((r) => requestAnimationFrame(r));
      const n2 = itemRefs.current.get(targetId);
      if (n2) {
        n2.scrollIntoView({ block: "center", behavior: "smooth" });
        setHighlightId(targetId);
        return;
      }
    }
    toast("پیام اصلی در دسترس نیست", "info");
  }, [qc, leadId, filter, q, toast]);

  const onMainScroll = () => {
    const el = mainScrollRef.current;
    if (!el) return;
    stickBottomMain.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
    if (el.scrollTop < 72 && q.hasNextPage && !q.isFetchingNextPage && !loadingOlder.current) {
      const prevH = el.scrollHeight;
      loadingOlder.current = true;
      void q.fetchNextPage().then(() => requestAnimationFrame(() => {
        el.scrollTop += el.scrollHeight - prevH;
        loadingOlder.current = false;
      }));
    }
  };

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId] });
    if (thread) await qc.invalidateQueries({ queryKey: ["leads", "thread", leadId, thread.type, thread.id] });
    await qc.invalidateQueries({ queryKey: ["leads", "detail", leadId] });
  };

  const sendComment = useMutation({
    mutationFn: (p: { body: string; threadAnchor?: ThreadKey; quote?: LeadTimelineItemDto | null }) => {
      const quote = p.quote ? parseTarget(p.quote.id) : null;
      return api<{ id: number }>(`/leads/${leadId}/comments`, {
        method: "POST",
        body: {
          body: p.body.trim(),
          ...(p.threadAnchor ? { threadAnchorType: p.threadAnchor.type, threadAnchorId: p.threadAnchor.id } : {}),
          ...(quote ? { replyToType: quote.type, replyToId: quote.id } : {}),
        },
      });
    },
    onSuccess: async () => {
      setBody("");
      setThreadQuote(null);
      if (thread) stickBottomThread.current = true;
      else stickBottomMain.current = true;
      await invalidate();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ارسال نشد", "danger"),
  });

  const saveEdit = useMutation({
    mutationFn: (p: { commentId: string; body: string }) =>
      api(`/leads/${leadId}/comments/${p.commentId}`, { method: "PATCH", body: { body: p.body.trim() } }),
    onSuccess: async () => {
      setEdit(null);
      setBody("");
      await invalidate();
      toast("ویرایش شد", "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });

  const react = useMutation({
    mutationFn: (p: { id: string; kind: "like" | "dislike" }) =>
      api(`/leads/${leadId}/reactions`, { method: "POST", body: { ...toReactionTarget(parseTarget(p.id)), kind: p.kind } }),
    onSuccess: () => invalidate(),
  });

  const submitComposer = useCallback(() => {
    const text = body.trim();
    if (!text || sending.current) return;
    sending.current = true;
    if (edit) {
      saveEdit.mutate({ commentId: edit.commentId, body: text }, { onSettled: () => { sending.current = false; } });
      return;
    }
    sendComment.mutate(
      { body: text, threadAnchor: thread ?? undefined, quote: thread ? threadQuote : null },
      { onSettled: () => { sending.current = false; } },
    );
  }, [body, edit, saveEdit, sendComment, thread, threadQuote]);

  const onComposerKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setThreadQuote(null);
      setEdit(null);
      setBody("");
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submitComposer();
    }
  };

  const startEdit = (item: LeadTimelineItemDto) => {
    const p = parseTarget(item.id);
    if (p.type !== "comment") return;
    setEdit({ commentId: p.id, body: item.detail ?? "" });
    setBody(item.detail ?? "");
    setThreadQuote(null);
  };

  const cancelComposerMode = () => {
    setThreadQuote(null);
    setEdit(null);
    setBody("");
  };

  const composerBusy = sendComment.isPending || saveEdit.isPending;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col border-s border-navy/10 bg-panel/40" dir="rtl">
      <style>{`@keyframes react-pop { 0% { transform: scale(1); } 45% { transform: scale(1.22); } 100% { transform: scale(1.1); } }`}</style>
      <div className="flex shrink-0 items-center gap-2 border-b border-navy/8 px-4 py-3">
        {thread ? (
          <button type="button" onClick={closeThread} className="inline-flex items-center gap-1 text-[11px] font-black text-vio hover:underline">
            <ArrowRight size={14} /> بازگشت به گفتگو
          </button>
        ) : (
          <>
            <MessageSquare size={16} className="text-vio" />
            <span className="text-[12px] font-black text-navy">گفتگو و فعالیت‌ها</span>
          </>
        )}
        {!thread && (
          <span className="ms-auto w-[140px]">
            <Select pill value={filter} onChange={(v) => setFilter(v as LeadTimelineFilter)} ariaLabel="فیلتر"
              options={FILTERS.map((f) => ({ value: f.value, label: f.label }))} />
          </span>
        )}
      </div>

      {thread ? (
        <div ref={threadScrollRef} className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
          onScroll={() => {
            const el = threadScrollRef.current;
            if (!el) return;
            stickBottomThread.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
          }}>
          {tq.isPending && <p className="text-center text-[11px] font-bold text-mist"><Loader2 className="mx-auto mb-1 animate-spin" size={18} />در حال بارگذاری ترد…</p>}
          {tq.data?.anchor && (
            <div className="rounded-2xl border border-dashed border-navy/15 bg-surface/50 p-2">
              <p className="px-1 pb-2 text-[10px] font-black text-mist">پیام اصلی</p>
              <TimelineCard
                item={tq.data.anchor}
                meId={me?.id}
                highlight={highlightId === tq.data.anchor.id}
                onReply={() => setThreadQuote(null)}
                onOpenThread={() => {}}
                onJump={(id) => jumpTo(id, true)}
                onReact={(kind) => react.mutate({ id: tq.data!.anchor.id, kind })}
                leadId={leadId}
                onEdit={startEdit}
                compact
                hideThreadBar
              />
            </div>
          )}
          {threadReplies.map((it) => (
            <TimelineCard
              key={`${it.id}-${it.at}`}
              ref={(el) => { if (el) threadItemRefs.current.set(it.id, el); else threadItemRefs.current.delete(it.id); }}
              item={it}
              meId={me?.id}
              highlight={highlightId === it.id}
              onReply={() => { setThreadQuote(it); stickBottomThread.current = false; }}
              onOpenThread={() => {}}
              onJump={(id) => jumpTo(id, true)}
              onReact={(kind) => react.mutate({ id: it.id, kind })}
              leadId={leadId}
              onEdit={startEdit}
              hideThreadBar
            />
          ))}
        </div>
      ) : (
        <div ref={mainScrollRef} className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto p-4" onScroll={onMainScroll}>
          {q.isFetchingNextPage && (
            <p className="sticky top-0 z-10 rounded-full bg-panel/90 py-1 text-center text-[10px] font-bold text-mist shadow-sm">
              <Loader2 className="mx-auto inline animate-spin" size={14} /> بارگذاری قدیمی‌تر…
            </p>
          )}
          {q.isPending && <p className="text-center text-[11px] font-bold text-mist"><Loader2 className="mx-auto mb-1 animate-spin" size={18} />در حال بارگذاری…</p>}
          {items.map((it) => (
            <TimelineCard
              key={`${it.id}-${it.at}`}
              ref={(el) => { if (el) itemRefs.current.set(it.id, el); else itemRefs.current.delete(it.id); }}
              item={it}
              meId={me?.id}
              highlight={highlightId === it.id}
              onReply={() => openThread(it)}
              onOpenThread={() => openThread(it)}
              onJump={jumpTo}
              onReact={(kind) => react.mutate({ id: it.id, kind })}
              leadId={leadId}
              onEdit={startEdit}
            />
          ))}
        </div>
      )}

      <Composer
        body={body}
        setBody={setBody}
        onKeyDown={onComposerKey}
        edit={edit}
        threadQuote={thread ? threadQuote : null}
        onCancelQuote={cancelComposerMode}
        onSubmit={submitComposer}
        busy={composerBusy}
        disabled={!body.trim()}
        placeholder={thread ? "پاسخ در ترد…" : "نظر یا پیام برای هم‌تیمی‌ها…"}
        showHint={!!thread || !thread}
      />
    </div>
  );
}

function Composer({
  body, setBody, onKeyDown, edit, threadQuote, onCancelQuote, onSubmit, busy, disabled, placeholder, showHint,
}: {
  body: string; setBody: (v: string) => void; onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  edit: { commentId: string; body: string } | null;
  threadQuote: LeadTimelineItemDto | null;
  onCancelQuote: () => void; onSubmit: () => void; busy: boolean; disabled: boolean; placeholder: string; showHint: boolean;
}) {
  return (
    <div className="shrink-0 space-y-2 border-t border-navy/8 bg-panel p-3">
      {edit && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-2.5 py-2 text-[10px] font-black text-navy">
          <span className="inline-flex items-center gap-1"><Pencil size={12} /> در حال ویرایش پیام</span>
          <button type="button" onClick={onCancelQuote} className="text-mist hover:text-rose-deep"><X size={14} /></button>
        </div>
      )}
      {threadQuote && !edit && (
        <div className="flex items-start gap-2 rounded-xl border-s-4 border-vio/50 bg-surface/90 px-2.5 py-2 text-[10px] font-bold text-navy">
          <Reply size={14} className="mt-0.5 shrink-0 text-vio" />
          <ReplyPreviewBar item={threadQuote} />
          <button type="button" onClick={onCancelQuote} aria-label="لغو نقل‌قول" className="ms-auto text-mist hover:text-rose-deep"><X size={14} /></button>
        </div>
      )}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={onKeyDown} rows={2} maxLength={3000}
        className="field w-full resize-none text-[12.5px]" placeholder={placeholder} />
      {showHint && (
        <p className="text-[9px] font-bold text-mist">Enter ارسال · Shift+Enter خط جدید · Esc لغو</p>
      )}
      <div className="flex gap-2">
        {edit && (
          <button type="button" onClick={onCancelQuote} className="btn-ghost flex-1 justify-center py-2 text-[12px]">لغو</button>
        )}
        <button type="button" disabled={disabled || busy} onClick={onSubmit}
          className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-50">
          {busy ? "در حال ذخیره…" : edit ? "ذخیره ویرایش" : "ارسال"}
        </button>
      </div>
    </div>
  );
}

function ReplyPreviewBar({ item }: { item: LeadTimelineItemDto }) {
  const snippet = item.callCard?.note ?? item.detail ?? item.replyTo?.preview ?? item.title;
  return (
    <div className="min-w-0 flex-1">
      <p className="text-[10px] font-black text-vio">{item.actorName ?? "سیستم"} · {item.title}</p>
      <p className="mt-0.5 line-clamp-2 text-[10.5px] font-bold leading-5 text-mist">{snippet ?? "—"}</p>
    </div>
  );
}

function ThreadBar({ item, onOpen }: { item: LeadTimelineItemDto; onOpen: () => void }) {
  const th = item.thread;
  if (!th?.count) return null;
  return (
    <button type="button" onClick={onOpen} className="mt-2 flex w-full items-center gap-2 rounded-xl border border-vio/20 bg-vio/[0.06] px-2.5 py-2 text-start transition hover:bg-vio/[0.1]">
      <div className="flex -space-x-1.5 space-x-reverse">
        {th.participants.map((p) => (
          <span key={p.id} className="ring-2 ring-panel"><Avatar name={p.name} color={colorFor(p.name)} size={22} /></span>
        ))}
      </div>
      <span className="text-[10.5px] font-extrabold text-vio">{th.count} پاسخ</span>
      {th.lastAt && <span className="ms-auto text-[9px] font-bold text-mist">آخرین: {fmtAgo(th.lastAt)}</span>}
    </button>
  );
}

const TimelineCard = forwardRef(function TimelineCard({
  item, meId, highlight, onReply, onOpenThread, onJump, onReact, leadId, onEdit, compact, hideThreadBar,
}: {
  item: LeadTimelineItemDto; meId?: string; highlight?: boolean; onReply: () => void; onOpenThread: () => void;
  onJump: (id: string) => void; onReact: (k: "like" | "dislike") => void; leadId: string;
  onEdit: (item: LeadTimelineItemDto) => void; compact?: boolean; hideThreadBar?: boolean;
}, ref: Ref<HTMLElement>) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [menu, setMenu] = useState(false);
  const isTeam = item.source === "comment";
  const parsed = parseTarget(item.id);
  const mine = item.actorId && meId === item.actorId;

  const del = useMutation({
    mutationFn: () => api(`/leads/${leadId}/comments/${parsed.id}`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId] }); setMenu(false); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });

  const st = (s: string | null) => { try { return s ? stageById(s).title : "—"; } catch { return s ?? "—"; } };
  const stageHint = !item.callCard && (item.fromStage || item.toStage) ? `${st(item.fromStage)} ← ${st(item.toStage)}` : null;

  return (
    <article
      ref={ref}
      data-tl={item.id}
      className={`rounded-2xl border p-3 transition-colors duration-300 ${highlight ? "ring-2 ring-amber-400/80" : ""} ${isTeam ? "border-vio/25 bg-vio/[0.06]" : "border-navy/8 bg-ink/80"} ${compact ? "shadow-none" : ""}`}
    >
      <div className="flex items-start gap-2.5">
        {item.actorName ? <Avatar name={item.actorName} color={colorFor(item.actorName)} size={28} /> : <span className="grid size-7 place-items-center rounded-full bg-surface text-[10px] font-black text-mist">•</span>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[11.5px] font-extrabold text-navy-deep">{item.actorName ?? "سیستم"}</span>
            <Chip tone={isTeam ? "vio" : "mist"}>{item.title}</Chip>
            {item.edited && <span className="text-[9px] font-bold text-mist">· ویرایش‌شده</span>}
            {isTeam && mine && (
              <div className="relative ms-auto">
                <button type="button" aria-label="منو" onClick={() => setMenu((v) => !v)} className="rounded p-1 text-mist hover:bg-navy/5 hover:text-navy">
                  <MoreHorizontal size={14} />
                </button>
                {menu && (
                  <div className="absolute end-0 top-full z-20 mt-1 min-w-[120px] rounded-xl border border-navy/10 bg-panel py-1 shadow-lg">
                    <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-[11px] font-bold hover:bg-surface" onClick={() => { onEdit(item); setMenu(false); }}>
                      <Pencil size={12} /> ویرایش
                    </button>
                    <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-[11px] font-bold text-rose-deep hover:bg-surface" onClick={() => del.mutate()}>
                      <Trash2 size={12} /> حذف
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          <p className="mt-0.5 text-[9.5px] font-bold text-mist">{fmtDate(new Date(item.at))} · {fmtTime(new Date(item.at))} · {fmtAgo(item.at)}</p>

          {item.replyTo && (
            <button
              type="button"
              onClick={() => !item.replyTo?.missing && onJump(`${item.replyTo!.type}:${item.replyTo!.id}`)}
              className="mt-2 w-full rounded-xl border-s-3 border-vio/40 bg-surface/70 px-2.5 py-2 text-start transition hover:bg-surface"
            >
              <p className="text-[9px] font-black text-vio">نقل‌قول</p>
              <p className="mt-0.5 line-clamp-2 text-[10px] font-bold text-mist">
                {item.replyTo.missing ? "پیام اصلی حذف شده یا در دسترس نیست" : (item.replyTo.preview ?? "…")}
              </p>
            </button>
          )}

          {item.callCard ? (
            <dl className="mt-2 space-y-1.5 rounded-xl border border-navy/10 bg-surface/60 p-2.5 text-[11px] font-bold text-navy-deep">
              <Row label="نتیجه تماس" value={item.callCard.outcomeLabel} />
              <Row label="پاسخگویی" value={item.callCard.answered ? "پاسخ داده شد" : "بدون پاسخ"} />
              {item.callCard.contactName && <Row label="مخاطب" value={item.callCard.contactName} />}
              {item.callCard.note && <Row label="یادداشت" value={item.callCard.note} />}
              {item.callCard.nextFollowUpAt && (
                <Row label="پیگیری بعدی" value={fmtFollowUp(new Date(item.callCard.nextFollowUpAt)) ?? fmtDate(new Date(item.callCard.nextFollowUpAt))} />
              )}
              {item.callCard.stageChange && <Row label="تغییر مرحله" value={item.callCard.stageChange} />}
            </dl>
          ) : stageHint ? (
            <p className="mt-1 text-[10.5px] font-bold text-mint-deep">{stageHint}</p>
          ) : null}

          {item.detail && !item.callCard ? (
            <p className="mt-2 whitespace-pre-wrap text-[12.5px] font-bold leading-6 text-navy-deep">{item.detail}</p>
          ) : null}

          {!hideThreadBar && <ThreadBar item={item} onOpen={onOpenThread} />}

          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-extrabold">
            <ReactionButton kind="like" count={item.reactions.like} active={item.reactions.mine === "like"} onClick={() => onReact("like")} />
            <ReactionButton kind="dislike" count={item.reactions.dislike} active={item.reactions.mine === "dislike"} onClick={() => onReact("dislike")} />
            <button type="button" onClick={onReply} className="text-vio hover:underline"><Reply size={11} className="inline" /> پاسخ</button>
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
});

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-24 shrink-0 text-mist">{label}</dt>
      <dd className="min-w-0 flex-1 font-extrabold">{value}</dd>
    </div>
  );
}