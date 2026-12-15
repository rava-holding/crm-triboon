import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

export type ViewId = "dashboard" | "calls" | "suppliers" | "contacts" | "deals" | "accounts" | "request" | "discovery" | "pipeline" | "reports" | "settings";

/** مسیر هر نما */
export const VIEW_PATHS: Record<ViewId, string> = {
  dashboard: "/",
  calls: "/calls",
  suppliers: "/suppliers",
  contacts: "/contacts",
  deals: "/deals",
  accounts: "/accounts",
  request: "/request",
  discovery: "/discovery",
  pipeline: "/pipeline",
  reports: "/reports",
  settings: "/settings",
};

export const viewFromPath = (pathname: string): ViewId => {
  const seg = pathname.split("/")[1] ?? "";
  const hit = (Object.keys(VIEW_PATHS) as (keyof typeof VIEW_PATHS)[]).find((v) => VIEW_PATHS[v] === `/${seg}`);
  return hit ?? "dashboard";
};

export type ToastTone = "success" | "danger" | "warning" | "info" | "brand";
export interface Toast { id: string; text: string; tone: ToastTone }

interface AppState {
  view: ViewId;
  toasts: Toast[];
  /** سرنخی که کشوی جزئیاتش باز است (از هر صفحه‌ای قابل باز شدن). */
  openLeadId: string | null;
  go: (v: ViewId) => void;
  toast: (text: string, tone?: ToastTone) => void;
  dismissToast: (id: string) => void;
  setOpenLead: (id: string | null) => void;
}

const Ctx = createContext<AppState | null>(null);
const uid = () => Math.random().toString(36).slice(2, 10);

export function AppProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const view = viewFromPath(useLocation().pathname);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [openLeadId, setOpenLead] = useState<string | null>(null);

  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((text: string, tone: ToastTone = "info") => {
    const id = uid();
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
  }, []);

  const go = useCallback((v: ViewId) => {
    navigate(VIEW_PATHS[v]);
    window.scrollTo({ top: 0 });
    document.getElementById("app-scroll")?.scrollTo({ top: 0 });
  }, [navigate]);

  const value = useMemo<AppState>(
    () => ({ view, toasts, openLeadId, go, toast, dismissToast, setOpenLead }),
    [view, toasts, openLeadId, go, toast, dismissToast],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp outside provider");
  return ctx;
}

/* ---------- عنوان تب مرورگر: صفحه‌های جزئیات نام موجودیت را جای عنوان صفحه می‌گذارند ---------- */
let detailTitle: string | null = null;
const titleListeners = new Set<() => void>();
const emitTitle = () => titleListeners.forEach((l) => l());

export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    if (!title) return;
    detailTitle = title;
    emitTitle();
    return () => { if (detailTitle === title) { detailTitle = null; emitTitle(); } };
  }, [title]);
}

export const useDetailTitle = () =>
  useSyncExternalStore((l) => { titleListeners.add(l); return () => titleListeners.delete(l); }, () => detailTitle);
