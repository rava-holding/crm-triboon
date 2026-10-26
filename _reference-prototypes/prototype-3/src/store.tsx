import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Activity,
  ActivityKind,
  BarterRequest,
  Lead,
  nextStageOf,
  RequestStatus,
  seedLeads,
  seedRequests,
  stageById,
  StageId,
  Supplier,
  ViewId,
} from "./lib/data";

export type ToastTone = "growth" | "mint" | "gold" | "rose" | "vio";
export interface Toast {
  id: number;
  text: string;
  sub?: string;
  tone: ToastTone;
}

interface AppState {
  view: ViewId;
  go: (v: ViewId, opts?: { requestId?: string; scan?: boolean }) => void;

  requests: BarterRequest[];
  addRequest: (r: Omit<BarterRequest, "id" | "status" | "created">) => BarterRequest;
  setRequestStatus: (id: string, s: RequestStatus) => void;

  activeRequestId: string;
  setActiveRequestId: (id: string) => void;
  scanPending: boolean;
  clearScanPending: () => void;
  scannedIds: Set<string>;
  markScanned: (id: string) => void;

  leads: Lead[];
  addedKeys: string[];
  addSuppliersToPipeline: (suppliers: Supplier[], request: BarterRequest) => number;
  moveLead: (id: string, stage: StageId, opts?: { silent?: boolean }) => void;
  logActivity: (leadId: string, kind: ActivityKind, text: string) => void;
  closeDeal: (leadId: string, amount: number, pct: number) => void;
  loseDeal: (leadId: string, reason: string, note?: string) => void;

  openLeadId: string | null;
  setOpenLeadId: (id: string | null) => void;
  dragLeadId: string | null;
  setDragLeadId: (id: string | null) => void;

  toasts: Toast[];
  toast: (text: string, tone?: ToastTone, sub?: string) => void;
  dismissToast: (id: number) => void;
}

const Ctx = createContext<AppState | null>(null);

export const useApp = (): AppState => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp خارج از Provider");
  return ctx;
};

let uid = 100;
const nid = (p: string) => `${p}-${++uid}`;

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [view, setView] = useState<ViewId>("dashboard");
  const [requests, setRequests] = useState<BarterRequest[]>(seedRequests);
  const [leads, setLeads] = useState<Lead[]>(seedLeads);
  const [activeRequestId, setActiveRequestId] = useState<string>(seedRequests[0].id);
  const [scanPending, setScanPending] = useState(false);
  const [scannedIds, setScannedIds] = useState<Set<string>>(new Set());
  const [addedKeys, setAddedKeys] = useState<string[]>([]);
  const [openLeadId, setOpenLeadId] = useState<string | null>(null);
  const [dragLeadId, setDragLeadId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastTimer = useRef<number>(0);

  /* ── روتینگ ── */
  const go = useCallback((v: ViewId, opts?: { requestId?: string; scan?: boolean }) => {
    if (opts?.requestId) setActiveRequestId(opts.requestId);
    if (opts?.scan) setScanPending(true);
    setView(v);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, []);

  /* ── توست ── */
  const dismissToast = useCallback((id: number) => {
    setToasts((ts) => ts.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (text: string, tone: ToastTone = "vio", sub?: string) => {
      const id = ++toastTimer.current;
      setToasts((ts) => [...ts.slice(-3), { id, text, tone, sub }]);
      window.setTimeout(() => dismissToast(id), 4200);
    },
    [dismissToast]
  );

  /* ── درخواست‌ها ── */
  const addRequest = useCallback(
    (r: Omit<BarterRequest, "id" | "status" | "created">) => {
      const req: BarterRequest = {
        ...r,
        id: `BR-1405-0${85 + (requests.length - seedRequests.length)}`,
        status: "discovery",
        created: "همین حالا",
      };
      setRequests((rs) => [req, ...rs]);
      return req;
    },
    [requests.length]
  );

  const setRequestStatus = useCallback((id: string, s: RequestStatus) => {
    setRequests((rs) => rs.map((r) => (r.id === id ? { ...r, status: s } : r)));
  }, []);

  /* ── کشف ── */
  const clearScanPending = useCallback(() => setScanPending(false), []);
  const markScanned = useCallback((id: string) => {
    setScannedIds((s) => new Set(s).add(id));
  }, []);

  /* ── لیدها ── */
  const addSuppliersToPipeline = useCallback(
    (list: Supplier[], request: BarterRequest): number => {
      const fresh = list.filter((s) => !addedKeys.includes(`${request.id}:${s.id}`));
      if (!fresh.length) return 0;
      const now = "همین حالا";
      const newLeads: Lead[] = fresh.map((s) => ({
        id: nid("lead"),
        supplierId: s.id,
        company: s.name,
        field: s.field,
        contact: s.contact,
        phone: s.phone,
        requestId: request.id,
        requestTitle: request.title,
        stage: "new",
        score: s.score,
        addedAt: now,
        activities: [
          {
            id: nid("act"),
            at: now,
            kind: "enrich",
            text: `اعتبارسنجی انجام شد — ${s.verifiedAt}. ${s.crm === "in-crm" ? "تطبیق با CRM تأیید شد." : "رکورد جدید در CRM ساخته شد."}`,
          },
          {
            id: nid("act"),
            at: now,
            kind: "move",
            text: "از کشف هوشمند به پایپ‌لاین اضافه شد و به کارشناس تخصیص یافت.",
          },
        ],
      }));
      setLeads((ls) => [...newLeads, ...ls]);
      setAddedKeys((ks) => [...ks, ...fresh.map((s) => `${request.id}:${s.id}`)]);
      setRequests((rs) => rs.map((r) => (r.id === request.id && r.status === "discovery" ? { ...r, status: "pipeline" } : r)));
      return fresh.length;
    },
    [addedKeys]
  );

  const appendActivity = useCallback((leadId: string, a: Activity) => {
    setLeads((ls) =>
      ls.map((l) => (l.id === leadId ? { ...l, activities: [a, ...l.activities] } : l))
    );
  }, []);

  const moveLead = useCallback(
    (id: string, stage: StageId, opts?: { silent?: boolean }) => {
      setLeads((ls) =>
        ls.map((l) => {
          if (l.id !== id || l.stage === stage) return l;
          return { ...l, stage, reason: stage === "lost" ? l.reason : undefined };
        })
      );
      const lead = leads.find((l) => l.id === id);
      if (!lead || lead.stage === stage) return;
      appendActivity(id, {
        id: nid("act"),
        at: "همین حالا",
        kind: "move",
        text: `از «${stageById(lead.stage).title}» به «${stageById(stage).title}» منتقل شد.`,
      });
      if (!opts?.silent) {
        const next = nextStageOf(stage);
        toast(
          `«${lead.company}» به «${stageById(stage).title}» رفت`,
          stage === "won" ? "growth" : stage === "lost" ? "rose" : "vio",
          next ? `مرحلهٔ بعد: «${stageById(next).title}»` : undefined
        );
      }
    },
    [leads, appendActivity, toast]
  );

  const logActivity = useCallback(
    (leadId: string, kind: ActivityKind, text: string) => {
      appendActivity(leadId, { id: nid("act"), at: "همین حالا", kind, text });
      toast("گزارش در تایم‌لاین ثبت شد", "vio");
    },
    [appendActivity, toast]
  );

  const closeDeal = useCallback(
    (leadId: string, amount: number, pct: number) => {
      const lead = leads.find((l) => l.id === leadId);
      if (!lead) return;
      setLeads((ls) =>
        ls.map((l) =>
          l.id === leadId
            ? { ...l, stage: "won", value: amount, commissionPct: pct, reason: undefined }
            : l
        )
      );
      appendActivity(leadId, {
        id: nid("act"),
        at: "همین حالا",
        kind: "deal",
        text: `توافق نهایی ثبت شد — ارزش ${amount.toLocaleString("fa-IR")} تومان با کمیسیون ${pct}٪.`,
      });
      setRequests((rs) =>
        rs.map((r) => (r.id === lead.requestId ? { ...r, status: "deal" } : r))
      );
      toast("توافق ثبت شد و به لیست تهاتر افزوده شد", "growth", `کمیسیون ${pct}٪ برای فروشگاه`);
    },
    [leads, appendActivity, toast]
  );

  const loseDeal = useCallback(
    (leadId: string, reason: string, note?: string) => {
      const lead = leads.find((l) => l.id === leadId);
      if (!lead) return;
      setLeads((ls) =>
        ls.map((l) => (l.id === leadId ? { ...l, stage: "lost", reason } : l))
      );
      appendActivity(leadId, {
        id: nid("act"),
        at: "همین حالا",
        kind: "lost",
        text: `ناموفق اعلام و بایگانی شد — دلیل: ${reason}${note ? ` (${note})` : ""}.`,
      });
      toast("لید بایگانی شد", "rose", `دلیل: ${reason}`);
    },
    [leads, appendActivity, toast]
  );

  const value = useMemo<AppState>(
    () => ({
      view,
      go,
      requests,
      addRequest,
      setRequestStatus,
      activeRequestId,
      setActiveRequestId,
      scanPending,
      clearScanPending,
      scannedIds,
      markScanned,
      leads,
      addedKeys,
      addSuppliersToPipeline,
      moveLead,
      logActivity,
      closeDeal,
      loseDeal,
      openLeadId,
      setOpenLeadId,
      dragLeadId,
      setDragLeadId,
      toasts,
      toast,
      dismissToast,
    }),
    [
      view, go, requests, addRequest, setRequestStatus, activeRequestId, scanPending,
      clearScanPending, scannedIds, markScanned, leads, addedKeys,
      addSuppliersToPipeline, moveLead, logActivity, closeDeal, loseDeal,
      openLeadId, dragLeadId, toasts, toast, dismissToast,
    ]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};
