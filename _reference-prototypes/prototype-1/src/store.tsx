import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DISCOVERY_STEPS,
  LEADS,
  REQUESTS,
  SUPPLIERS,
  type Activity,
  type BarterRequest,
  type Lead,
  type Stage,
  type Supplier,
} from "@/lib/data";
import { uid } from "@/lib/format";

export interface Toast {
  id: string;
  title: string;
  detail?: string;
  tone: "mint" | "growth" | "gold" | "rose" | "sky";
  celebrate?: boolean;
}

export interface DiscoveryRun {
  requestId: string;
  active: boolean;
  step: number;
}

interface Ctx {
  requests: BarterRequest[];
  suppliers: Supplier[];
  leads: Lead[];
  activeRequestId: string;
  discovery: DiscoveryRun | null;
  toasts: Toast[];
  openLeadId: string | null;
  setOpenLeadId: (id: string | null) => void;
  request: BarterRequest | undefined;
  supplier: (id: string) => Supplier | undefined;
  leadsOf: (requestId: string) => Lead[];
  setActiveRequest: (id: string) => void;
  createRequest: (r: Partial<BarterRequest>) => string;
  startDiscovery: (requestId: string) => void;
  addLead: (supplierId: string, requestId: string, owner?: string) => string;
  moveLead: (id: string, stage: Stage) => void;
  assignLead: (id: string, owner: string) => void;
  logActivity: (id: string, a: Omit<Activity, "id" | "at"> & { at?: string }) => void;
  setNextAction: (id: string, action: string, inDays: number) => void;
  closeLead: (
    id: string,
    kind: "won" | "lost",
    payload: { value?: number; reasons?: string[]; note?: string }
  ) => void;
  toast: (t: Omit<Toast, "id">) => void;
  dismissToast: (id: string) => void;
}

const AppCtx = createContext<Ctx | null>(null);

/** نگاشت دستهٔ نیاز → گروه تأمین‌کننده‌های مرتبط (شبیه‌سازی موتور کشف) */
const SUPPLIER_GROUPS: Record<string, string[]> = {
  mic: ["s1", "s2", "s3", "s4", "s5", "s14"],
  plane: ["s6", "s7", "s8"],
  travel: ["s6", "s7", "s8"],
  beef: ["s9", "s10", "s11"],
  food: ["s9", "s10", "s11"],
  booth: ["s12", "s13", "s14"],
  print: ["s14", "s12"],
  tech: ["s1", "s3", "s4"],
  office: ["s12", "s13", "s14"],
  logistics: ["s9", "s10", "s11"],
  package: ["s14", "s13", "s12"],
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [requests, setRequests] = useState<BarterRequest[]>(REQUESTS);
  const [leads, setLeads] = useState<Lead[]>(LEADS);
  const [suppliers, setSuppliers] = useState<Supplier[]>(SUPPLIERS);
  const [activeRequestId, setActiveRequestId] = useState<string>("r1");
  const [discovery, setDiscovery] = useState<DiscoveryRun | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [openLeadId, setOpenLeadId] = useState<string | null>(null);

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = uid("t");
    setToasts((prev) => [...prev, { ...t, id }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const supplier = useCallback((id: string) => suppliers.find((s) => s.id === id), [suppliers]);

  const leadsOf = useCallback(
    (requestId: string) => leads.filter((l) => l.requestId === requestId),
    [leads]
  );

  const startDiscovery = useCallback((requestId: string) => {
    setDiscovery({ requestId, active: true, step: 0 });
    let i = 0;
    const tick = () => {
      i += 1;
      if (i >= DISCOVERY_STEPS.length) {
        setDiscovery({ requestId, active: false, step: DISCOVERY_STEPS.length });
        return;
      }
      setDiscovery({ requestId, active: true, step: i });
      window.setTimeout(tick, 620);
    };
    window.setTimeout(tick, 520);
  }, []);

  const createRequest = useCallback(
    (r: Partial<BarterRequest>) => {
      const id = uid("r");
      const code = `BR-1405-0${24 + requests.length - 4}`;
      const iconKey = r.icon ?? "package";
      const picked = (SUPPLIER_GROUPS[iconKey] ?? []).slice(0, 6);
      setSuppliers((prev) =>
        prev.map((s) =>
          picked.includes(s.id) && !s.forRequests.includes(id)
            ? { ...s, forRequests: [...s.forRequests, id] }
            : s
        )
      );
      const req: BarterRequest = {
        id,
        code,
        title: r.title ?? "نیاز بدون عنوان",
        category: r.category ?? "سایر",
        icon: iconKey,
        quantity: r.quantity ?? "۱",
        unit: r.unit ?? "عدد",
        city: r.city ?? "تهران",
        valueEstimate: r.valueEstimate ?? 0,
        neededBy: r.neededBy ?? "—",
        offer: r.offer ?? "تبلیغات در رسانه‌های تریبون",
        offerDetail: r.offerDetail ?? "—",
        status: "discovering",
        owner: r.owner ?? "ا. شجاعی",
        createdAt: new Date().toISOString(),
        matched: picked.length,
        converted: 0,
        description: r.description ?? "",
        mustHave: r.mustHave ?? [],
      };
      setRequests((prev) => [req, ...prev]);
      setActiveRequestId(id);
      return id;
    },
    [requests.length]
  );

  const addLead = useCallback(
    (supplierId: string, requestId: string, owner = "—") => {
      const sup = suppliers.find((s) => s.id === supplierId);
      const req = requests.find((r) => r.id === requestId);
      const id = uid("l");
      const now = new Date().toISOString();
      const lead: Lead = {
        id,
        requestId,
        supplierId,
        stage: "discovered",
        owner,
        priority: sup && sup.score >= 88 ? "high" : sup && sup.score >= 72 ? "medium" : "low",
        value: req?.valueEstimate ?? 0,
        createdAt: now,
        stageSince: now,
        attempts: 0,
        activities: [
          {
            id: uid("a"),
            kind: "system",
            title: "افزودن دستی به پایپ‌لاین",
            detail: `امتیاز ${sup?.score ?? "-"} · ${sup?.category ?? ""}`,
            at: now,
            by: owner,
          },
        ],
      };
      setLeads((prev) => [lead, ...prev]);
      setRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, matched: r.matched + 1 } : r))
      );
      return id;
    },
    [suppliers, requests]
  );

  const patchLead = (id: string, fn: (l: Lead) => Lead) =>
    setLeads((prev) => prev.map((l) => (l.id === id ? fn(l) : l)));

  const moveLead = useCallback(
    (id: string, stage: Stage) => {
      const now = new Date().toISOString();
      const target = leads.find((l) => l.id === id);
      if (!target || target.stage === stage) return;
      setLeads((prev) =>
        prev.map((l) =>
          l.id !== id
            ? l
            : {
                ...l,
                stage,
                stageSince: now,
                owner: l.owner === "—" ? "مهدی رضایی" : l.owner,
                activities: [
                  ...l.activities,
                  {
                    id: uid("a"),
                    kind: "stage" as const,
                    title: `انتقال به «${stageLabel(stage)}»`,
                    at: now,
                    by: "شما",
                  },
                ],
              }
        )
      );
      if (stage === "won") {
        setRequests((rs) =>
          rs.map((r) => (r.id === target.requestId ? { ...r, converted: r.converted + 1 } : r))
        );
      }
    },
    [leads]
  );

  const assignLead = useCallback((id: string, owner: string) => {
    const now = new Date().toISOString();
    patchLead(id, (l) => ({
      ...l,
      owner,
      stage: l.stage === "discovered" ? "assigned" : l.stage,
      stageSince: l.stage === "discovered" ? now : l.stageSince,
      activities: [
        ...l.activities,
        {
          id: uid("a"),
          kind: "stage" as const,
          title: l.stage === "discovered" ? "تخصیص به کارشناس و ورود به صف تماس" : "تغییر مالک",
          detail: owner,
          at: now,
          by: "شما",
        },
      ],
    }));
  }, []);

  const logActivity = useCallback((id: string, a: Omit<Activity, "id" | "at"> & { at?: string }) => {
    patchLead(id, (l) => ({
      ...l,
      attempts: a.kind === "call" ? l.attempts + 1 : l.attempts,
      stage: l.stage === "contacted" && a.kind === "call" ? l.stage : l.stage,
      activities: [...l.activities, { ...a, id: uid("a"), at: a.at ?? new Date().toISOString() }],
    }));
  }, []);

  const setNextAction = useCallback((id: string, action: string, inDays: number) => {
    const d = new Date();
    d.setDate(d.getDate() + inDays);
    patchLead(id, (l) => ({
      ...l,
      nextAction: action,
      nextActionAt: d.toISOString(),
      activities: [
        ...l.activities,
        {
          id: uid("a"),
          kind: "task" as const,
          title: "قرار بعدی ثبت شد",
          detail: `${action} · ${inDays === 0 ? "امروز" : `تا ${inDays} روز آینده`}`,
          at: new Date().toISOString(),
          by: "شما",
        },
      ],
    }));
  }, []);

  const closeLead = useCallback(
    (
      id: string,
      kind: "won" | "lost",
      payload: { value?: number; reasons?: string[]; note?: string }
    ) => {
      const now = new Date().toISOString();
      setLeads((prev) =>
        prev.map((l) => {
          if (l.id !== id) return l;
          const lead: Lead = {
            ...l,
            stage: kind,
            stageSince: now,
            value: payload.value ?? l.value,
            outcome: { kind, ...payload, at: now },
            activities: [
              ...l.activities,
              {
                id: uid("a"),
                kind: "stage" as const,
                title: kind === "won" ? "توافق نهایی ثبت شد" : "بسته‌شدن با دلیل ثبت‌شده",
                detail:
                  kind === "won"
                    ? `مبلغ نهایی · کمیسیون در لیست تهاتر ثبت شد`
                    : payload.reasons?.join(" · "),
                at: now,
                by: "شما",
                outcome: kind === "won" ? "positive" : "negative",
              },
            ],
          };
          return lead;
        })
      );
      if (kind === "won") {
        const lead = leads.find((l) => l.id === id);
        if (lead) {
          setRequests((rs) =>
            rs.map((r) =>
              r.id === lead.requestId ? { ...r, converted: r.converted + 1 } : r
            )
          );
        }
      }
    },
    [leads]
  );

  const value = useMemo<Ctx>(
    () => ({
      requests,
      suppliers,
      leads,
      activeRequestId,
      discovery,
      toasts,
      openLeadId,
      setOpenLeadId,
      request: requests.find((r) => r.id === activeRequestId),
      supplier,
      leadsOf,
      setActiveRequest: (id: string) => setActiveRequestId(id),
      createRequest,
      startDiscovery,
      addLead,
      moveLead,
      assignLead,
      logActivity,
      setNextAction,
      closeLead,
      toast,
      dismissToast,
    }),
    [
      requests,
      suppliers,
      leads,
      activeRequestId,
      discovery,
      toasts,
      openLeadId,
      supplier,
      leadsOf,
      createRequest,
      startDiscovery,
      addLead,
      moveLead,
      assignLead,
      logActivity,
      setNextAction,
      closeLead,
      toast,
      dismissToast,
    ]
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp(): Ctx {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

export function stageLabel(s: Stage): string {
  const map: Record<Stage, string> = {
    discovered: "کشف‌شده",
    assigned: "تخصیص‌یافته",
    contacted: "تماس اول",
    negotiating: "مذاکره",
    verbal: "توافق شفاهی",
    won: "توافق نهایی",
    lost: "ناموفق",
  };
  return map[s];
}
