import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { ROLE_LABELS } from "@triboon/shared";
import {
  MOCK_OWNERS, SEED_DEALS, SEED_REQUESTS, companyById, scoreBreakdown, uid, stageById,
  type BarterRequest, type CatId, type Deal, type Owner, type StageId, type ViewId,
} from "./data";
import { useMe } from "./auth";

/** مسیر هر نما؛ `reports` تا فاز ۳ قفل است. */
export const VIEW_PATHS: Record<Exclude<ViewId, "reports">, string> = {
  dashboard: "/",
  calls: "/calls",
  suppliers: "/suppliers",
  deals: "/deals",
  request: "/request",
  discovery: "/discovery",
  pipeline: "/pipeline",
  settings: "/settings",
};

export const viewFromPath = (pathname: string): ViewId => {
  const seg = pathname.split("/")[1] ?? "";
  const hit = (Object.keys(VIEW_PATHS) as (keyof typeof VIEW_PATHS)[]).find((v) => VIEW_PATHS[v] === `/${seg}`);
  return hit ?? "dashboard";
};

export type ToastTone = "success" | "danger" | "info" | "brand";
export interface Toast { id: string; text: string; tone: ToastTone }

export interface NewRequestInput {
  title: string; cat: CatId; qty: string; neededValue: number; offeredValue: number;
  deadlineDays: number; priority: "normal" | "urgent"; crmMatch: boolean; note?: string;
}

interface ModalState { type: "win" | "lose"; dealId: string }

interface AppState {
  view: ViewId;
  requests: BarterRequest[];
  deals: Deal[];
  discovered: Record<string, string[]>;
  activeRequestId: string | null;
  toasts: Toast[];
  modal: ModalState | null;
  openDealId: string | null;
  ownerFilter: string;
  owners: Owner[];
  ownerById: (id: string) => Owner;

  go: (v: ViewId) => void;
  toast: (text: string, tone?: ToastTone) => void;
  dismissToast: (id: string) => void;
  submitRequest: (input: NewRequestInput) => string;
  finishDiscovery: (requestId: string, companyIds: string[]) => void;
  addToPipeline: (requestId: string, companyIds: string[]) => number;
  requestStageChange: (dealId: string, stage: StageId) => void;
  closeModal: () => void;
  confirmWin: (dealId: string, info: { value: number; commissionPct: number; note?: string }) => void;
  confirmLose: (dealId: string, info: { reason: string; note?: string }) => void;
  setOpenDeal: (id: string | null) => void;
  addActivity: (dealId: string, a: { type: "call" | "note" | "followup"; text: string; outcome?: string; followUp?: Date | null }) => void;
  setActiveRequest: (id: string) => void;
  setOwnerFilter: (id: string) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  const navigate = useNavigate();
  const view = viewFromPath(useLocation().pathname);
  const [requests, setRequests] = useState<BarterRequest[]>(SEED_REQUESTS);
  const [deals, setDeals] = useState<Deal[]>(SEED_DEALS);
  const [discovered, setDiscovered] = useState<Record<string, string[]>>({});
  const [activeRequestId, setActiveRequestId] = useState<string | null>(SEED_REQUESTS[0].id);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [openDealId, setOpenDealId] = useState<string | null>(null);
  const [ownerFilter, setOwnerFilter] = useState("all");

  // کاربر جاری + هم‌تیمی‌های نمونه، تا پایپ‌لاین به API وصل شود
  const owners = useMemo<Owner[]>(() => [
    { id: me.id, name: me.name, role: ROLE_LABELS[me.role], color: "var(--color-mint)", me: true },
    ...MOCK_OWNERS,
  ], [me]);
  const ownerById = useCallback(
    (id: string): Owner => owners.find((o) => o.id === id) ?? { id, name: "نامشخص", role: "", color: "var(--color-mist)" },
    [owners],
  );

  const toast = useCallback((text: string, tone: ToastTone = "info") => {
    const id = uid();
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
  }, []);
  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const go = useCallback((v: ViewId) => {
    if (v === "reports") {
      toast("گزارش و کمیسیون در فاز ۳ فعال می‌شود", "info");
      return;
    }
    navigate(VIEW_PATHS[v]);
    window.scrollTo({ top: 0 });
  }, [toast, navigate]);

  const submitRequest = useCallback((input: NewRequestInput) => {
    const id = uid();
    const code = `BTR-${1043 + Math.floor(Math.random() * 40)}`;
    const req: BarterRequest = { id, code, createdAt: new Date(), ...input };
    setRequests((r) => [req, ...r]);
    setActiveRequestId(id);
    navigate(VIEW_PATHS.discovery);
    window.scrollTo({ top: 0 });
    toast(`درخواست ${code} ثبت شد — کشف هوشمند آغاز شد`, "brand");
    return id;
  }, [toast, navigate]);

  const finishDiscovery = useCallback((requestId: string, companyIds: string[]) => {
    setDiscovered((d) => ({ ...d, [requestId]: companyIds }));
  }, []);

  const addToPipeline = useCallback((requestId: string, companyIds: string[]) => {
    let added = 0;
    setDeals((prev) => {
      const existing = new Set(prev.map((d) => `${d.companyId}:${d.requestId}`));
      const fresh: Deal[] = [];
      for (const cid of companyIds) {
        if (existing.has(`${cid}:${requestId}`)) continue;
        added++;
        const req = requests.find((r) => r.id === requestId);
        const company = companyById(cid);
        fresh.push({
          id: uid(),
          companyId: cid,
          requestId,
          stage: "new",
          value: company.estValue,
          score: req ? scoreBreakdown(req.id, company, req.cat).total : 0,
          owner: me.id,
          callCount: 0,
          nextFollowUp: null,
          createdAt: new Date(),
          activities: [{ id: uid(), type: "stage", text: "از کشف هوشمند به پایپ‌لاین افزوده شد", by: me.id, date: new Date() }],
        });
      }
      return fresh.length ? [...prev, ...fresh] : prev;
    });
    return added;
  }, [requests, me.id]);

  const moveDeal = useCallback((dealId: string, stage: StageId, silent = false) => {
    const st = stageById(stage);
    setDeals((prev) => prev.map((d) =>
      d.id === dealId
        ? {
            ...d, stage,
            activities: [{ id: uid(), type: "stage" as const, text: `انتقال به «${st.title}»`, by: me.id, date: new Date() }, ...d.activities],
          }
        : d
    ));
    if (!silent) toast(`کارت به «${st.title}» منتقل شد`, stage === "lost" ? "danger" : stage === "won" ? "success" : "info");
  }, [toast, me.id]);

  const requestStageChange = useCallback((dealId: string, stage: StageId) => {
    if (stage === "won") { setModal({ type: "win", dealId }); return; }
    if (stage === "lost") { setModal({ type: "lose", dealId }); return; }
    moveDeal(dealId, stage);
  }, [moveDeal]);

  const confirmWin = useCallback((dealId: string, info: { value: number; commissionPct: number; note?: string }) => {
    setDeals((prev) => prev.map((d) =>
      d.id === dealId
        ? {
            ...d, stage: "won" as StageId, value: info.value, winInfo: info, nextFollowUp: null,
            activities: [{ id: uid(), type: "win" as const, text: `توافق ثبت شد — کمیسیون ${info.commissionPct}٪`, by: me.id, date: new Date() }, ...d.activities],
          }
        : d
    ));
    setModal(null);
    toast("توافق با موفقیت ثبت شد — به داشبورد اضافه شد", "success");
  }, [toast, me.id]);

  const confirmLose = useCallback((dealId: string, info: { reason: string; note?: string }) => {
    setDeals((prev) => prev.map((d) =>
      d.id === dealId
        ? {
            ...d, stage: "lost" as StageId, loseInfo: info, nextFollowUp: null,
            activities: [{ id: uid(), type: "lose" as const, text: `شکست — دلیل: ${info.reason}`, by: me.id, date: new Date() }, ...d.activities],
          }
        : d
    ));
    setModal(null);
    toast("شکست با ثبت دلیل بسته شد", "danger");
  }, [toast, me.id]);

  const addActivity = useCallback((dealId: string, a: { type: "call" | "note" | "followup"; text: string; outcome?: string; followUp?: Date | null }) => {
    setDeals((prev) => prev.map((d) => {
      if (d.id !== dealId) return d;
      const label = a.outcome ? `تماس (${a.outcome}) — ` : a.type === "note" ? "یادداشت — " : "پیگیری — ";
      return {
        ...d,
        callCount: a.type === "call" ? d.callCount + 1 : d.callCount,
        nextFollowUp: a.followUp !== undefined ? a.followUp : d.nextFollowUp,
        activities: [{ id: uid(), type: a.type, text: label + a.text, by: me.id, date: new Date() }, ...d.activities],
      };
    }));
    toast(a.type === "call" ? "تماس ثبت شد" : "یادداشت افزوده شد", "success");
  }, [toast, me.id]);

  const value = useMemo<AppState>(() => ({
    view, requests, deals, discovered, activeRequestId, toasts, modal, openDealId, ownerFilter, owners, ownerById,
    go, toast, dismissToast, submitRequest, finishDiscovery, addToPipeline,
    requestStageChange, closeModal: () => setModal(null), confirmWin, confirmLose,
    setOpenDeal: setOpenDealId, addActivity, setActiveRequest: setActiveRequestId, setOwnerFilter,
  }), [view, requests, deals, discovered, activeRequestId, toasts, modal, openDealId, ownerFilter, owners, ownerById,
    go, toast, dismissToast, submitRequest, finishDiscovery, addToPipeline,
    requestStageChange, confirmWin, confirmLose, addActivity]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp outside provider");
  return ctx;
}
