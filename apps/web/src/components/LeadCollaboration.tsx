import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ListFilter, Loader2, MessageSquare, Pencil, Reply, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";
import {
  type LeadThreadPageDto,
  type LeadTimelineFilter,
  type LeadTimelineItemDto,
  addDaysIso,
  faNum,
  fmtAgo,
  fmtDate,
  fmtFollowUp,
  fmtTime,
  stageById,
  tehranIsoDate,
  winProbabilityInfo,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useMe } from "../lib/auth";
import { useApp } from "../lib/store";
import { Avatar, Chip, HoverTip, colorFor } from "./ui";

const TYPE_FILTERS: { value: LeadTimelineFilter; label: string }[] = [
  { value: "all", label: "همه" },
  { value: "team", label: "گفتگو" },
  { value: "call", label: "تماس" },
  { value: "message", label: "پیام" },
  { value: "note", label: "یادداشت" },
  { value: "meeting", label: "جلسه" },
];

const CONTENT_TYPES = new Set(["call", "message", "note", "team_note", "meeting"]);
const isSystemActivity = (item: LeadTimelineItemDto) => item.source === "system" && !CONTENT_TYPES.has(item.type);

const activityPrefKey = (userId?: string) => `lead-collab.showActivity:${userId ?? "anon"}`;
function readShowActivity(userId?: string): boolean {
  try { return localStorage.getItem(activityPrefKey(userId)) === "1"; } catch { return false; }
}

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
  const [typeFilter, setTypeFilter] = useState<LeadTimelineFilter>("all");
  const [showActivity, setShowActivityState] = useState<boolean>(() => readShowActivity(me?.id));
  const [filterOpen, setFilterOpen] = useState(false);
  const filterWrapRef = useRef<HTMLDivElement>(null);

  const setShowActivity = (next: boolean) => {
    setShowActivityState(next);
    try { localStorage.setItem(activityPrefKey(me?.id), next ? "1" : "0"); } catch { /* ignore */ }
  };

  useEffect(() => { setShowActivityState(readShowActivity(me?.id)); }, [me?.id]);

  useEffect(() => {
    if (!filterOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && filterWrapRef.current?.contains(e.target)) return;
      setFilterOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") setFilterOpen(false); };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown as unknown as EventListener);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown as unknown as EventListener);
    };
  }, [filterOpen]);

  const filter: LeadTimelineFilter = typeFilter === "all" ? (showActivity ? "all" : "content") : typeFilter;
  const [body, setBody] = useState("");
  const [thread, setThread] = useState<ThreadKey | null>(null);
  const [threadQuote, setThreadQuote] = useState<LeadTimelineItemDto | null>(null);
  const [edit, setEdit] = useState<{ commentId: string; body: string } | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const threadScrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => {
      const el = composerRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }, []);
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
    focusComposer();
  }, [focusComposer]);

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
    focusComposer();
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
          <div ref={filterWrapRef} className="relative ms-auto flex items-center gap-1.5">
            {typeFilter !== "all" && (
              <button
                type="button"
                onClick={() => setTypeFilter("all")}
                className="inline-flex items-center gap-1 rounded-full bg-vio/10 px-2 py-0.5 text-[10px] font-extrabold text-vio transition hover:bg-vio/15"
              >
                {TYPE_FILTERS.find((f) => f.value === typeFilter)?.label}
                <X size={10} />
              </button>
            )}
            <HoverTip text="تنظیمات نمایش و فیلتر" align="end">
              <button
                type="button"
                onClick={() => setFilterOpen((v) => !v)}
                aria-label="تنظیمات نمایش و فیلتر"
                aria-expanded={filterOpen}
                className={`relative grid size-8 place-items-center rounded-lg border transition ${
                  filterOpen || showActivity || typeFilter !== "all"
                    ? "border-vio/30 bg-vio/10 text-vio"
                    : "border-navy/10 bg-panel/80 text-mist hover:bg-surface hover:text-navy"
                }`}
              >
                <ListFilter size={15} />
                {(showActivity || typeFilter !== "all") && (
                  <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-mint" />
                )}
              </button>
            </HoverTip>
            {filterOpen && (
              <div className="absolute left-0 top-full z-30 mt-1.5 w-64 rounded-2xl border border-navy/14 bg-panel p-3 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.45)]">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11.5px] font-extrabold text-navy-deep">نمایش فعالیت‌های سیستمی</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showActivity}
                    aria-label="نمایش فعالیت‌های سیستمی"
                    onClick={() => { setShowActivity(!showActivity); if (typeFilter !== "all") setTypeFilter("all"); }}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      showActivity ? "bg-vio" : "bg-navy/20"
                    }`}
                  >
                    <span
                      className={`inline-block size-3.5 rounded-full bg-white shadow-sm transition-transform ${
                        showActivity ? "-translate-x-4.5" : "-translate-x-1"
                      }`}
                    />
                  </button>
                </div>
                <p className="mt-1 text-[10px] font-bold leading-4 text-mist">
                  رویدادهایی مثل افزودن به پایپ‌لاین، تغییر مرحله و تغییر مسئول
                </p>
                <div className="my-2.5 border-t border-navy/10" />
                <p className="mb-1.5 text-[10px] font-black text-mist">فیلتر نوع</p>
                <div className="flex flex-wrap gap-1.5">
                  {TYPE_FILTERS.map((f) => {
                    const active = typeFilter === f.value;
                    return (
                      <button
                        key={f.value}
                        type="button"
                        onClick={() => { setTypeFilter(f.value); setFilterOpen(false); }}
                        className={`rounded-full px-2.5 py-1 text-[10.5px] font-extrabold transition ${
                          active ? "bg-vio text-ink" : "bg-surface/80 text-navy hover:bg-surface"
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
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
            <>
              <TimelineCard
                item={tq.data.anchor}
                meId={me?.id}
                highlight={highlightId === tq.data.anchor.id}
                onReply={() => { setThreadQuote(null); focusComposer(); }}
                onOpenThread={() => {}}
                onJump={(id) => jumpTo(id, true)}
                onReact={(kind) => react.mutate({ id: tq.data!.anchor.id, kind })}
                leadId={leadId}
                onEdit={startEdit}
                compact
                hideThreadBar
              />
              <div className="flex items-center gap-2 py-1 text-[10px] font-extrabold text-mist">
                <span>{threadReplies.length === 0 ? "هنوز پاسخی ثبت نشده" : `${threadReplies.length} پاسخ`}</span>
                <span className="h-px flex-1 bg-navy/10" />
              </div>
            </>
          )}
          {threadReplies.map((it) => (
            <TimelineCard
              key={`${it.id}-${it.at}`}
              ref={(el) => { if (el) threadItemRefs.current.set(it.id, el); else threadItemRefs.current.delete(it.id); }}
              item={it}
              meId={me?.id}
              highlight={highlightId === it.id}
              onReply={() => { setThreadQuote(it); stickBottomThread.current = false; focusComposer(); }}
              onOpenThread={() => {}}
              onJump={(id) => jumpTo(id, true)}
              onReact={(kind) => react.mutate({ id: it.id, kind })}
              leadId={leadId}
              onEdit={startEdit}
              hideThreadBar
            />
          ))}
          <Composer
            inputRef={composerRef}
            body={body}
            setBody={setBody}
            onKeyDown={onComposerKey}
            edit={edit}
            threadQuote={threadQuote}
            onCancelQuote={cancelComposerMode}
            onSubmit={submitComposer}
            busy={composerBusy}
            disabled={!body.trim()}
            placeholder="پاسخ در ترد…"
            showHint
            inline
          />
        </div>
      ) : (
        <div ref={mainScrollRef} className="scroll-thin min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-3" onScroll={onMainScroll}>
          {q.isFetchingNextPage && (
            <p className="sticky top-0 z-10 rounded-full bg-panel/90 py-1 text-center text-[10px] font-bold text-mist shadow-sm">
              <Loader2 className="mx-auto inline animate-spin" size={14} /> بارگذاری قدیمی‌تر…
            </p>
          )}
          {q.isPending && <p className="text-center text-[11px] font-bold text-mist"><Loader2 className="mx-auto mb-1 animate-spin" size={18} />در حال بارگذاری…</p>}
          {!q.isPending && items.length === 0 && (
            <div className="py-10 text-center">
              <p className="text-[11.5px] font-bold text-mist">
                {typeFilter === "all" && !showActivity ? "هنوز گفتگویی ثبت نشده — اولین پیام را بنویسید." : "موردی برای نمایش وجود ندارد."}
              </p>
            </div>
          )}
          {items.map((it, idx) => {
            const curDay = tehranIsoDate(new Date(it.at));
            const prevDay = idx > 0 ? tehranIsoDate(new Date(items[idx - 1]!.at)) : null;
            const showDateDivider = curDay !== prevDay;
            return (
              <div key={`${it.id}-${it.at}`}>
                {showDateDivider && <DateDivider iso={it.at} />}
                {isSystemActivity(it) ? (
                  <SystemActivityRow
                    ref={(el) => { if (el) itemRefs.current.set(it.id, el); else itemRefs.current.delete(it.id); }}
                    item={it}
                    meId={me?.id}
                    highlight={highlightId === it.id}
                  />
                ) : (
                  <TimelineCard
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
                )}
              </div>
            );
          })}
        </div>
      )}

      {!thread && (
        <Composer
          inputRef={composerRef}
          body={body}
          setBody={setBody}
          onKeyDown={onComposerKey}
          edit={edit}
          threadQuote={null}
          onCancelQuote={cancelComposerMode}
          onSubmit={submitComposer}
          busy={composerBusy}
          disabled={!body.trim()}
          placeholder="نظر یا پیام برای هم‌تیمی‌ها…"
          showHint
        />
      )}
    </div>
  );
}

function Composer({
  inputRef, body, setBody, onKeyDown, edit, threadQuote, onCancelQuote, onSubmit, busy, disabled, placeholder, showHint, inline = false,
}: {
  inputRef: Ref<HTMLTextAreaElement>;
  body: string; setBody: (v: string) => void; onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  edit: { commentId: string; body: string } | null;
  threadQuote: LeadTimelineItemDto | null;
  onCancelQuote: () => void; onSubmit: () => void; busy: boolean; disabled: boolean; placeholder: string; showHint: boolean; inline?: boolean;
}) {
  return (
    <div className={inline ? "space-y-2 rounded-2xl border border-navy/12 bg-panel p-3 shadow-xs" : "shrink-0 space-y-2 border-t border-navy/8 bg-panel p-3"}>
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
      <textarea ref={inputRef} value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={onKeyDown} rows={2} maxLength={3000}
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
    <button type="button" onClick={onOpen} className="mt-2 inline-flex items-center gap-2 rounded-lg bg-vio/[0.07] px-2.5 py-1.5 text-start transition hover:bg-vio/[0.13]">
      <div className="flex -space-x-1.5 space-x-reverse">
        {th.participants.map((p) => (
          <span key={p.id} className="rounded-full ring-2 ring-panel"><Avatar name={p.name} color={colorFor(p.name)} size={20} /></span>
        ))}
      </div>
      <span className="text-[10.5px] font-extrabold text-vio">{th.count} پاسخ</span>
      {th.lastAt && <span className="text-[9.5px] font-bold text-mist">· {fmtAgo(th.lastAt)}</span>}
    </button>
  );
}

function fmtMsgTime(iso: string): string {
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  if (diffMs < 60 * 60 * 1000) return fmtAgo(iso) ?? fmtTime(d);
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? fmtTime(d) : fmtDate(d);
}

function DateDivider({ iso }: { iso: string }) {
  const d = new Date(iso);
  const day = tehranIsoDate(d);
  const today = tehranIsoDate(new Date());
  const yesterday = addDaysIso(today, -1);
  const label = day === today ? "امروز" : day === yesterday ? "دیروز" : fmtDate(d);
  return (
    <div className="my-2.5 flex items-center gap-2.5" role="separator">
      <span className="h-px flex-1 bg-navy/10" />
      <span className="rounded-full border border-navy/10 bg-panel px-3 py-0.5 text-[10px] font-extrabold text-mist shadow-2xs">
        {label}
      </span>
      <span className="h-px flex-1 bg-navy/10" />
    </div>
  );
}

function StageInline({ id }: { id: string | null }) {
  if (!id) return <span className="font-extrabold text-navy">—</span>;
  try {
    const st = stageById(id);
    return (
      <span className="inline-flex items-center gap-1 font-extrabold text-navy-deep">
        <span className="inline-block size-2 rounded-full" style={{ background: st.color }} />
        {st.title}
      </span>
    );
  } catch {
    return <span className="font-extrabold text-navy">{id}</span>;
  }
}

function formatIsoInTehran(raw: string | null): string | null {
  if (!raw) return null;
  const isoMatch = raw.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})/);
  if (!isoMatch) return raw;
  const d = new Date(isoMatch[0]);
  if (Number.isNaN(d.getTime())) return raw;
  const day = tehranIsoDate(d);
  const today = tehranIsoDate(new Date());
  const tomorrow = addDaysIso(today, 1);
  const dayPart = day === today ? "امروز" : day === tomorrow ? "فردا" : fmtDate(d);
  return `${dayPart}، ساعت ${fmtTime(d)}`;
}

const SystemActivityRow = forwardRef(function SystemActivityRow(
  { item, meId, highlight }: { item: LeadTimelineItemDto; meId?: string; highlight?: boolean },
  ref: Ref<HTMLElement>,
) {
  const isMe = !!meId && item.actorId === meId;
  const actor = isMe ? "شما" : (item.actorName ?? "سیستم");
  const v = (meVerb: string, otherVerb: string) => (isMe ? meVerb : otherVerb);
  const d = new Date(item.at);

  const renderSentence = () => {
    switch (item.type) {
      case "created": {
        const owner = item.detail?.replace(/^مسئول:\s*/, "").trim() || null;
        const assignedOther = owner && owner !== item.actorName;
        return (
          <>
            این سرنخ را به مرحله <StageInline id={item.toStage ?? "queued"} />{" "}
            {assignedOther ? (
              <>اضافه {v("کردید", "کرد")} و به <span className="font-extrabold text-navy-deep">{owner}</span> {v("سپردید", "سپرد")}</>
            ) : (
              <>اضافه {v("کردید", "کرد")}</>
            )}
          </>
        );
      }
      case "snooze": {
        const when = formatIsoInTehran(item.detail);
        return when ? (
          <>موعد پیگیری را به <span className="font-extrabold text-navy-deep">{when}</span> موکول {v("کردید", "کرد")}</>
        ) : (
          <>موعد پیگیری را به تعویق {v("انداختید", "انداخت")}</>
        );
      }
      case "follow_up": {
        const when = formatIsoInTehran(item.detail);
        return when ? (
          <>موعد پیگیری را روی <span className="font-extrabold text-navy-deep">{when}</span> تنظیم {v("کردید", "کرد")}</>
        ) : (
          <>موعد پیگیری را به‌روزرسانی {v("کردید", "کرد")}</>
        );
      }
      case "stage": {
        const extraNote = item.detail?.includes(" — ") ? item.detail.split(" — ").slice(1).join(" — ").trim() : null;
        return (
          <>
            مرحله را از <StageInline id={item.fromStage} /> به <StageInline id={item.toStage} /> تغییر {v("دادید", "داد")}
            {extraNote ? <span className="text-mist"> ({extraNote})</span> : null}
          </>
        );
      }
      case "owner": {
        const parts = item.detail?.split("←").map((s) => s.trim()) ?? [];
        const fromOwner = parts[0] && parts[0] !== "—" ? parts[0] : null;
        const toOwner = parts[1] && parts[1] !== "—" ? parts[1] : null;
        if (!fromOwner && toOwner) {
          return <>این سرنخ را به <span className="font-extrabold text-navy-deep">{toOwner}</span> {v("سپردید", "سپرد")}</>;
        }
        if (fromOwner && toOwner) {
          return <>مسئول را از <span className="font-extrabold text-navy">{fromOwner}</span> به <span className="font-extrabold text-navy-deep">{toOwner}</span> تغییر {v("دادید", "داد")}</>;
        }
        return <>مسئول سرنخ را تغییر {v("دادید", "داد")}</>;
      }
      case "archived": {
        const reason = item.detail && !item.detail.startsWith("آخرین مرحله:") ? item.detail : null;
        return (
          <>
            این سرنخ را آرشیو {v("کردید", "کرد")}
            {reason ? <span className="text-mist"> — {reason}</span> : null}
          </>
        );
      }
      case "unarchived":
        return <>این سرنخ را به مرحله <StageInline id={item.toStage ?? "queued"} /> {v("برگرداندید", "برگرداند")}</>;
      case "deal":
        return <>توافق را ثبت {v("کردید", "کرد")} (<StageInline id="won" />)</>;
      case "contact":
        return item.detail ? (
          <>مخاطب <span className="font-extrabold text-navy-deep">{item.detail}</span> را اضافه {v("کردید", "کرد")}</>
        ) : (
          <>مخاطب جدید اضافه {v("کردید", "کرد")}</>
        );
      case "probability": {
        if (!item.detail || item.detail === "cleared") {
          return <>احتمال موفقیت را حذف {v("کردید", "کرد")}</>;
        }
        const info = winProbabilityInfo(Number(item.detail));
        if (!info) return <>احتمال موفقیت را تغییر {v("دادید", "داد")}</>;
        return (
          <>
            احتمال موفقیت را به{" "}
            <span className="inline-flex items-center gap-1 font-extrabold text-navy-deep">
              <span className="inline-block size-2 rounded-full" style={{ background: info.color }} />
              {info.label} ({faNum(info.value)}٪)
            </span>{" "}
            تغییر {v("دادید", "داد")}
          </>
        );
      }
      default:
        return <>{[item.title, formatIsoInTehran(item.detail)].filter(Boolean).join(" · ")}</>;
    }
  };

  return (
    <div
      ref={ref as Ref<HTMLDivElement>}
      data-tl={item.id}
      className={`flex items-baseline justify-between gap-3 rounded-lg px-2 py-1 text-[11px] leading-5 text-mist transition-colors ${highlight ? "bg-amber-400/15" : ""}`}
    >
      <p className="min-w-0 flex-1 font-medium">
        <span className="font-extrabold text-navy-deep">{actor}</span>{" "}
        {renderSentence()}
      </p>
      <time dateTime={item.at} className="shrink-0 text-[9.5px] font-bold text-mist/80 tabular-nums" title={`${fmtDate(d)} · ${fmtTime(d)}`}>
        {fmtTime(d)}
      </time>
    </div>
  );
});

const TimelineCard = forwardRef(function TimelineCard({
  item, meId, highlight, onReply, onOpenThread, onJump, onReact, leadId, onEdit, compact, hideThreadBar,
}: {
  item: LeadTimelineItemDto; meId?: string; highlight?: boolean; onReply: () => void; onOpenThread: () => void;
  onJump: (id: string) => void; onReact: (k: "like" | "dislike") => void; leadId: string;
  onEdit: (item: LeadTimelineItemDto) => void; compact?: boolean; hideThreadBar?: boolean;
}, ref: Ref<HTMLElement>) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const isTeam = item.source === "comment";
  const parsed = parseTarget(item.id);
  const mine = item.actorId && meId === item.actorId;

  const del = useMutation({
    mutationFn: () => api(`/leads/${leadId}/comments/${parsed.id}`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId] }); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });

  const st = (s: string | null) => { try { return s ? stageById(s).title : "—"; } catch { return s ?? "—"; } };
  const stageHint = !item.callCard && (item.fromStage || item.toStage) ? `${st(item.fromStage)} ← ${st(item.toStage)}` : null;

  return (
    <article
      ref={ref}
      data-tl={item.id}
      className={`group relative rounded-xl px-2.5 py-2 transition-colors duration-200 ${highlight ? "bg-amber-400/15 ring-1 ring-amber-400/60" : isTeam ? "hover:bg-navy/[0.03]" : "bg-surface/40"} ${compact ? "px-1" : ""}`}
    >
      {/* نوار اکشن شناور روی هاور پیام به سبک ClickUp */}
      <div
        className="absolute left-2 -top-3 z-20 flex items-center gap-0.5 rounded-full border border-navy/12 bg-panel px-1.5 py-0.5 shadow-[0_6px_20px_-6px_rgba(0,0,0,0.28)] transition-opacity opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
      >
        <HoverTip text="پسند">
          <span className="inline-flex">
            <ReactionButton kind="like" count={0} active={item.reactions.mine === "like"} onClick={() => onReact("like")} />
          </span>
        </HoverTip>
        <HoverTip text="نپسند">
          <span className="inline-flex">
            <ReactionButton kind="dislike" count={0} active={item.reactions.mine === "dislike"} onClick={() => onReact("dislike")} />
          </span>
        </HoverTip>
        <span className="mx-0.5 h-3.5 w-px bg-navy/12" />
        <HoverTip text="پاسخ">
          <button type="button" onClick={onReply} aria-label="پاسخ" className="grid size-6 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-vio">
            <Reply size={13} />
          </button>
        </HoverTip>
        {isTeam && mine && (
          <>
            <HoverTip text="ویرایش">
              <button type="button" aria-label="ویرایش" onClick={() => onEdit(item)} className="grid size-6 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy">
                <Pencil size={12} />
              </button>
            </HoverTip>
            <HoverTip text="حذف">
              <button type="button" aria-label="حذف" disabled={del.isPending} onClick={() => del.mutate()} className="grid size-6 place-items-center rounded-full text-mist transition hover:bg-rose-soft/12 hover:text-rose-deep disabled:opacity-50">
                <Trash2 size={12} />
              </button>
            </HoverTip>
          </>
        )}
      </div>

      <div className="flex items-start gap-2.5">
        {item.actorName ? <Avatar name={item.actorName} color={colorFor(item.actorName)} size={28} /> : <span className="grid size-7 place-items-center rounded-full bg-surface text-[10px] font-black text-mist">•</span>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[12px] font-extrabold text-navy-deep">{item.actorName ?? "سیستم"}</span>
            {!isTeam && <Chip tone="mist">{item.title}</Chip>}
            <time dateTime={item.at} className="text-[10px] font-bold text-mist" title={`${fmtDate(new Date(item.at))} · ${fmtTime(new Date(item.at))}`}>
              {fmtMsgTime(item.at)}
            </time>
            {item.edited && <span className="text-[9.5px] font-bold text-mist">· ویرایش‌شده</span>}
          </div>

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

          {(item.reactions.like > 0 || item.reactions.dislike > 0) && (
            <div
              className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold"
              title={item.reactions.users.map((u) => `${u.name} (${u.kind === "like" ? "پسند" : "نپسند"})`).join("، ")}
            >
              {item.reactions.like > 0 && (
                <span className="inline-flex rounded-full border border-navy/10 bg-panel px-1.5 py-0.5">
                  <ReactionButton kind="like" count={item.reactions.like} active={item.reactions.mine === "like"} onClick={() => onReact("like")} />
                </span>
              )}
              {item.reactions.dislike > 0 && (
                <span className="inline-flex rounded-full border border-navy/10 bg-panel px-1.5 py-0.5">
                  <ReactionButton kind="dislike" count={item.reactions.dislike} active={item.reactions.mine === "dislike"} onClick={() => onReact("dislike")} />
                </span>
              )}
            </div>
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