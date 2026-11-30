import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type Ref } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageSquare, Pencil, Reply, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";
import { type LeadTimelineFilter, type LeadTimelineItemDto, fmtAgo, fmtDate, fmtFollowUp, fmtTime, stageById } from "@triboon/shared";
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

function chronOrder(pages: { items: LeadTimelineItemDto[] }[]) {
  return pages.slice().reverse().flatMap((p) => [...p.items].reverse());
}

const reactBtn = (active: boolean) =>
  active
    ? "inline-flex items-center gap-1 rounded-full border border-amber-400/70 bg-amber-400/25 px-2 py-0.5 text-amber-950 dark:border-amber-300/50 dark:bg-amber-300/20 dark:text-amber-100"
    : "inline-flex items-center gap-1 rounded-full border border-navy/12 px-2 py-0.5 text-mist hover:border-navy/25";

export function LeadCollaborationPanel({ leadId, enabled }: { leadId: string; enabled: boolean }) {
  const me = useMe();
  const qc = useQueryClient();
  const { toast } = useApp();
  const [filter, setFilter] = useState<LeadTimelineFilter>("all");
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<LeadTimelineItemDto | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickBottom = useRef(true);
  const loadingOlder = useRef(false);
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());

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

  const items = useMemo(() => chronOrder(q.data?.pages ?? []), [q.data]);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    stickBottom.current = true;
  }, [leadId, filter, enabled]);

  useEffect(() => {
    const onBump = (e: Event) => {
      const id = (e as CustomEvent<{ leadId?: string }>).detail?.leadId;
      if (!id || id !== leadId) return;
      stickBottom.current = true;
      requestAnimationFrame(scrollToBottom);
    };
    window.addEventListener("triboon-timeline-bump", onBump);
    return () => window.removeEventListener("triboon-timeline-bump", onBump);
  }, [leadId, scrollToBottom]);

  useEffect(() => {
    if (!enabled || q.isPending) return;
    if (stickBottom.current) requestAnimationFrame(scrollToBottom);
  }, [enabled, q.isPending, items.length, q.dataUpdatedAt, scrollToBottom]);

  useEffect(() => {
    if (!highlightId) return;
    const t = window.setTimeout(() => setHighlightId(null), 2200);
    return () => clearTimeout(t);
  }, [highlightId]);

  const jumpTo = useCallback(async (targetId: string) => {
    const list = () => chronOrder(qc.getQueryData<{ pages: { items: LeadTimelineItemDto[] }[] }>(["leads", "timeline", leadId, filter])?.pages ?? []);
    let guard = 0;
    while (!list().some((x) => x.id === targetId) && q.hasNextPage && guard < 12) {
      guard++;
      const el = scrollRef.current;
      const prevH = el?.scrollHeight ?? 0;
      loadingOlder.current = true;
      await q.fetchNextPage();
      loadingOlder.current = false;
      await new Promise((r) => requestAnimationFrame(r));
      if (el) el.scrollTop += el.scrollHeight - prevH;
    }
    await new Promise((r) => requestAnimationFrame(r));
    const node = itemRefs.current.get(targetId);
    if (node) {
      node.scrollIntoView({ block: "center", behavior: "smooth" });
      setHighlightId(targetId);
      return;
    }
    toast("پیام اصلی در دسترس نیست؛ شاید خیلی قدیمی باشد", "info");
  }, [qc, leadId, filter, q, toast]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
    if (el.scrollTop < 72 && q.hasNextPage && !q.isFetchingNextPage && !loadingOlder.current) {
      const prevH = el.scrollHeight;
      loadingOlder.current = true;
      void q.fetchNextPage().then(() => requestAnimationFrame(() => {
        el.scrollTop += el.scrollHeight - prevH;
        loadingOlder.current = false;
      }));
    }
  };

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
    <div className="flex min-h-0 min-w-0 flex-1 flex-col border-s border-navy/10 bg-panel/40" dir="rtl">
      <div className="flex shrink-0 items-center gap-2 border-b border-navy/8 px-4 py-3">
        <MessageSquare size={16} className="text-vio" />
        <span className="text-[12px] font-black text-navy">گفتگو و فعالیت‌ها</span>
        <span className="ms-auto w-[140px]">
          <Select pill value={filter} onChange={(v) => setFilter(v as LeadTimelineFilter)} ariaLabel="فیلتر"
            options={FILTERS.map((f) => ({ value: f.value, label: f.label }))} />
        </span>
      </div>

      <div ref={scrollRef} className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto p-4" onScroll={onScroll}>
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
            onReply={() => { setReplyTo(it); stickBottom.current = false; }}
            onJump={jumpTo}
            onReact={(kind) => react.mutate({ id: it.id, kind })}
            leadId={leadId}
          />
        ))}
      </div>

      <div className="shrink-0 space-y-2 border-t border-navy/8 bg-panel p-3">
        {replyTo && (
          <div className="flex items-start gap-2 rounded-xl border-s-4 border-vio/50 bg-surface/90 px-2.5 py-2 text-[10px] font-bold text-navy">
            <Reply size={14} className="mt-0.5 shrink-0 text-vio" />
            <ReplyPreviewBar item={replyTo} />
            <button type="button" onClick={() => setReplyTo(null)} aria-label="لغو پاسخ" className="ms-auto text-mist hover:text-rose-deep"><X size={14} /></button>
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

function ReplyPreviewBar({ item }: { item: LeadTimelineItemDto }) {
  const snippet = item.callCard?.note ?? item.detail ?? item.replyTo?.preview ?? item.title;
  return (
    <div className="min-w-0 flex-1">
      <p className="text-[10px] font-black text-vio">{item.actorName ?? "سیستم"} · {item.title}</p>
      <p className="mt-0.5 line-clamp-2 text-[10.5px] font-bold leading-5 text-mist">{snippet ?? "—"}</p>
    </div>
  );
}

const TimelineCard = forwardRef(function TimelineCard({ item, meId, highlight, onReply, onJump, onReact, leadId }: {
  item: LeadTimelineItemDto; meId?: string; highlight?: boolean; onReply: () => void; onJump: (id: string) => void;
  onReact: (k: "like" | "dislike") => void; leadId: string;
}, ref: Ref<HTMLElement>) {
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
  const stageHint = !item.callCard && (item.fromStage || item.toStage) ? `${st(item.fromStage)} ← ${st(item.toStage)}` : null;
  return (
    <article
      ref={ref}
      data-tl={item.id}
      className={`rounded-2xl border p-3 transition-colors duration-300 ${highlight ? "ring-2 ring-amber-400/80" : ""} ${isTeam ? "border-vio/25 bg-vio/[0.06]" : "border-navy/8 bg-ink/80"}`}
    >
      <div className="flex items-start gap-2.5">
        {item.actorName ? <Avatar name={item.actorName} color={colorFor(item.actorName)} size={28} /> : <span className="grid size-7 place-items-center rounded-full bg-surface text-[10px] font-black text-mist">•</span>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[11.5px] font-extrabold text-navy-deep">{item.actorName ?? "سیستم"}</span>
            <Chip tone={isTeam ? "vio" : "mist"}>{item.title}</Chip>
            {item.edited && <span className="text-[9px] font-bold text-mist">· ویرایش‌شده</span>}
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

          {editing ? (
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="field mt-2 w-full text-[12px]" rows={3} />
          ) : !item.callCard && item.detail ? (
            <p className="mt-2 whitespace-pre-wrap text-[12.5px] font-bold leading-6 text-navy-deep">{item.detail}</p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-extrabold">
            <button type="button" onClick={() => onReact("like")} className={reactBtn(item.reactions.mine === "like")}>
              <ThumbsUp size={11} /> {item.reactions.like || ""}
            </button>
            <button type="button" onClick={() => onReact("dislike")} className={reactBtn(item.reactions.mine === "dislike")}>
              <ThumbsDown size={11} /> {item.reactions.dislike || ""}
            </button>
            <button type="button" onClick={onReply} className="text-vio hover:underline"><Reply size={11} className="inline" /> پاسخ</button>
            {isTeam && mine && !editing && (
              <>
                <button type="button" onClick={() => setEditing(true)} className="text-mist hover:text-navy"><Pencil size={11} className="inline" /></button>
                <button type="button" onClick={() => del.mutate()} className="text-rose-deep"><Trash2 size={11} className="inline" /></button>
              </>
            )}
            {editing && <button type="button" onClick={() => save.mutate()} className="text-mint-deep">ذخیره</button>}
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