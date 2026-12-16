import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, CalendarClock, ChevronDown, Search } from "lucide-react";
import { STAGES, faNum, fmtDate, fmtShort, followUpTone, fmtFollowUp, stageById, type BoardDto, type LeadCardDto, type StageId } from "@triboon/shared";
import { Avatar, colorFor, EmptyHint } from "./ui";

type SortKey = "supplierName" | "requestTitle" | "owner" | "nextFollowUpAt" | "calls" | "lastCallAt" | "estimatedValue";
type Group = "stage" | "owner" | "none";

const dateOf = (v: string | null) => (v ? new Date(v) : null);

/** نمای لیستی/جدولی پایپ‌لاین (شبیه لیست ClickUp): گروه‌بندی تاشو، ستون‌های قابل‌مرتب‌سازی، تغییر مرحله با یک کلیک. */
export function PipelineList({ cols, onOpen, onMove, search, onSearch }: {
  cols: BoardDto["columns"]; onOpen: (id: string) => void; onMove: (lead: LeadCardDto, stage: StageId) => void;
  search?: string; onSearch?: (q: string) => void;
}) {
  const [group, setGroup] = useState<Group>("stage");
  const [qLocal, setQLocal] = useState("");
  const q = search ?? qLocal;
  const setQ = onSearch ?? setQLocal;
  const toolbarSearch = onSearch !== undefined;
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set(["won", "lost"]));
  const [menu, setMenu] = useState<string | null>(null);

  const all = useMemo(() => STAGES.flatMap((s) => cols[s.id].cards), [cols]);
  const rows = useMemo(() => {
    const k = q.trim().toLowerCase();
    const list = k ? all.filter((l) => `${l.supplierName} ${l.requestTitle} ${l.requestCode} ${l.owner ?? ""} ${l.organization ?? ""}`.toLowerCase().includes(k)) : all;
    if (!sort) return list;
    const val = (l: LeadCardDto) => {
      const v = l[sort.key];
      return v === null || v === undefined ? null : typeof v === "string" ? (sort.key === "nextFollowUpAt" || sort.key === "lastCallAt" ? new Date(v).getTime() : v) : v;
    };
    return [...list].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1; // خالی‌ها همیشه آخر
      if (y === null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [all, q, sort]);

  const groups = useMemo(() => {
    if (group === "none") return [{ id: "all", title: "همه", color: "#64748b", items: rows }];
    if (group === "owner") {
      const m = new Map<string, LeadCardDto[]>();
      for (const l of rows) { const k = l.owner ?? "بدون کارشناس"; m.set(k, [...(m.get(k) ?? []), l]); }
      return [...m.entries()].map(([k, items]) => ({ id: `o:${k}`, title: k, color: colorFor(k), items }));
    }
    return STAGES.map((s) => ({ id: s.id as string, title: s.title, color: s.color, items: rows.filter((l) => l.stage === s.id) })).filter((g) => g.items.length > 0);
  }, [rows, group, q]);

  const head = (key: SortKey, label: string, cls = "") => (
    <th
      aria-sort={sort?.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
      className={`px-3 py-2.5 text-start text-[10.5px] font-black text-mist ${cls}`}
    >
      <button
        type="button"
        onClick={() => setSort((s) => (!s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null))}
        className={`inline-flex items-center gap-1 hover:text-navy ${sort?.key === key ? "text-navy-deep" : ""}`}
      >
        {label}{sort?.key === key && (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </button>
    </th>
  );
  const truncated = STAGES.reduce((n, s) => n + Math.max(0, cols[s.id].total - cols[s.id].cards.length), 0);

  return (
    <section className="glass overflow-hidden rounded-3xl">
      <div className="flex flex-wrap items-center gap-3 border-b border-navy/8 px-4 py-3">
        {!toolbarSearch && (
          <div className="relative w-full sm:w-64">
            <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در سرنخ‌ها…" className="field rounded-full! py-2! pr-10! text-[12px]" />
          </div>
        )}
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-mist">
          گروه‌بندی:
          {([["stage", "مرحله"], ["owner", "کارشناس"], ["none", "بدون گروه"]] as const).map(([id, label]) => (
            <button key={id} onClick={() => setGroup(id)} className={`rounded-full px-3 py-1.5 transition ${group === id ? "bg-mint/10 text-mint-deep" : "hover:bg-surface/70"}`}>{label}</button>
          ))}
        </div>
        <span className="ms-auto text-[11px] font-bold text-mist">{faNum(rows.length)} سرنخ</span>
      </div>

      <div className="scroll-thin max-h-[calc(100dvh-250px)] min-h-[320px] sm:max-h-[calc(100dvh-218px)] overflow-auto">
        <table className="w-full min-w-[980px] border-separate border-spacing-0 text-[12px]">
          <thead className="sticky top-0 z-10 bg-panel">
            <tr className="border-b border-navy/8">
              {head("supplierName", "تأمین‌کننده", "ps-5")}
              {head("requestTitle", "نیاز")}
              {head("owner", "کارشناس")}
              <th className="px-3 py-2.5 text-start text-[10.5px] font-black text-mist">مرحله</th>
              {head("nextFollowUpAt", "پیگیری بعدی")}
              {head("calls", "تماس")}
              {head("lastCallAt", "آخرین تماس")}
              {head("estimatedValue", "ارزش")}
            </tr>
          </thead>
          {groups.map((g) => {
            const shut = closed.has(g.id);
            const sum = g.items.reduce((n, l) => n + (l.estimatedValue ?? 0), 0);
            return (
              <tbody key={g.id}>
                <tr>
                  <td colSpan={8} className="border-b border-navy/6 bg-surface/50 px-3 py-1.5">
                    <button onClick={() => setClosed((c) => { const n = new Set(c); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })} className="flex items-center gap-2 text-[12px] font-black text-navy-deep">
                      <ChevronDown size={14} className={`text-mist transition-transform ${shut ? "rotate-90" : ""}`} />
                      <span className="rounded-md px-2 py-0.5 text-[11px] text-white" style={{ background: g.color }}>{g.title}</span>
                      <span className="tabular-nums text-mist">{faNum(g.items.length)}</span>
                      {sum > 0 && <span className="text-[10.5px] font-bold text-mist">{fmtShort(sum)}</span>}
                    </button>
                  </td>
                </tr>
                {!shut && g.items.map((l) => <Row key={l.id} l={l} menuOpen={menu === l.id} onMenu={(o) => setMenu(o ? l.id : null)} onOpen={() => onOpen(l.id)} onMove={(s) => { setMenu(null); onMove(l, s); }} />)}
              </tbody>
            );
          })}
        </table>
        {rows.length === 0 && <EmptyHint icon={<Search size={20} />} text="سرنخی با این فیلتر پیدا نشد" />}
      </div>
      {truncated > 0 && <p className="border-t border-navy/8 px-4 py-2 text-center text-[10.5px] font-bold text-mist">{faNum(truncated)} سرنخ دیگر نمایش داده نشد — با فیلتر کارشناس یا جست‌وجو محدودتر کنید</p>}
    </section>
  );
}

function Row({ l, menuOpen, onMenu, onOpen, onMove }: { l: LeadCardDto; menuOpen: boolean; onMenu: (o: boolean) => void; onOpen: () => void; onMove: (s: StageId) => void }) {
  const follow = dateOf(l.nextFollowUpAt);
  const tone = followUpTone(follow);
  const closedLead = l.stage === "won" || l.stage === "lost";
  const st = stageById(l.stage);
  const overdue = !closedLead && tone === "overdue";
  const menuWrap = useRef<HTMLTableCellElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => { if (e.target instanceof Node && menuWrap.current?.contains(e.target)) return; onMenu(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onMenu(false); };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("keydown", onKey); };
  }, [menuOpen, onMenu]);
  return (
    <tr onClick={onOpen} className={`group cursor-pointer transition-colors hover:bg-mint/[0.05] ${closedLead ? "opacity-75" : ""}`}>
      <td className={`border-b border-navy/6 py-2.5 ps-5 pe-3 ${overdue ? "border-s-[3px] border-s-rose-soft/70" : ""}`}>
        <div className="flex items-center gap-2">
          <span className="size-2 shrink-0 rounded-full" style={{ background: st.color }} />
          <span className="max-w-[210px] truncate text-[12.5px] font-black text-navy-deep" dir="auto">{l.supplierName}</span>
        </div>
      </td>
      <td className="border-b border-navy/6 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="max-w-[170px] truncate text-[11.5px] font-bold text-navy">{l.requestTitle}</span>
        </div>
      </td>
      <td className="border-b border-navy/6 px-3 py-2.5">
        {l.owner ? <span className="flex items-center gap-2 text-[11.5px] font-bold text-navy"><Avatar name={l.owner} color={colorFor(l.owner)} size={22} />{l.owner}</span> : <span className="text-[11px] font-bold text-mist">—</span>}
      </td>
      <td ref={menuWrap} className="relative border-b border-navy/6 px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
        <button onClick={() => onMenu(!menuOpen)} className="rounded-md px-2.5 py-1 text-[10.5px] font-black transition hover:brightness-95" style={{ background: st.soft, color: st.color }}>{st.title}</button>
        {menuOpen && (
          <div className="absolute right-3 top-full z-30 mt-1 w-44 rounded-xl border border-navy/14 bg-panel p-1.5 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.45)]">
            <p className="px-2.5 pb-1 pt-1.5 text-[9px] font-black text-mist">انتقال به…</p>
            {STAGES.filter((s) => s.id !== l.stage).map((s) => (
              <button key={s.id} onClick={() => onMove(s.id)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold text-navy transition hover:bg-surface/80">
                <span className="size-2 rounded-full" style={{ background: s.color }} /> {s.title}
              </button>
            ))}
          </div>
        )}
      </td>
      <td className="border-b border-navy/6 px-3 py-2.5">
        {!closedLead ? (
          follow ? (
            <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-black ${
              overdue ? "bg-rose-soft text-white" : tone === "today" ? "bg-growth text-white" : "bg-surface text-mist"}`}>
              <CalendarClock size={10} /> {fmtFollowUp(follow)}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-rose-soft/14 px-2 py-0.5 text-[10px] font-black text-rose-deep">
              <AlertTriangle size={10} className="text-amber-500" /> بدون پیگیری
            </span>
          )
        ) : <span className="text-mist">—</span>}
      </td>
      <td className="border-b border-navy/6 px-3 py-2.5 text-[11.5px] font-bold tabular-nums text-navy">{faNum(l.calls)}</td>
      <td className="border-b border-navy/6 px-3 py-2.5 text-[11px] font-bold text-mist">{l.lastCallAt ? fmtDate(new Date(l.lastCallAt)) : "—"}</td>
      <td className="border-b border-navy/6 px-3 py-2.5 text-[11.5px] font-black tabular-nums text-navy">{l.estimatedValue ? fmtShort(l.estimatedValue) : <span className="font-bold text-mist">—</span>}</td>
    </tr>
  );
}

