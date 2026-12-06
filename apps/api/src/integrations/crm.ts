import type { TribunePurchaseSnapshot } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSecret, readSetting } from "../routes/settings";

/** مشتری در CRM تریبون؛ فقط فیلدهایی که برای امتیاز «سابقه» لازم است. */
export interface CrmCustomer { id: string; name: string; lastContactAt: string | null; dealsCount: number | null }

/** قرارداد اتصال به CRM تریبون. تا وقتی دسترسی API نیست، پیاده‌سازی «خاموش» استفاده می‌شود. */
export interface CrmAdapter {
  readonly enabled: boolean;
  /** نتیجهٔ تست اتصال برای صفحهٔ تنظیمات */
  ping(): Promise<{ ok: boolean; message: string }>;
  findCustomer(query: { domain: string | null; name: string }): Promise<CrmCustomer | null>;
  /** خرید محصول/خدمت تریبون (نه توافق تهاتر داخلی). اختیاری تا API واقعی تأیید شود. */
  getTribunePurchases?(query: { domain: string | null; name: string }): Promise<TribunePurchaseSnapshot>;
}

const purchasesUnknown = (): TribunePurchaseSnapshot => ({
  status: "unknown",
  purchaseCount: null,
  totalAmountRials: null,
  lastPurchaseAt: null,
  serviceTypes: [],
  purchaseContinuity: null,
  customerStatus: null,
  cooperationHistory: null,
});

export const offCrmAdapter: CrmAdapter = {
  enabled: false,
  ping: async () => ({ ok: false, message: "اتصال CRM خاموش است (تنظیمات ← اتصال CRM تریبون)" }),
  findCustomer: async () => null,
  getTribunePurchases: async () => purchasesUnknown(),
};

/**
 * پیاده‌سازی HTTP: `GET {baseUrl}/customers?domain=…&name=…` با Bearer token و پاسخ JSON `{ id, name, lastContactAt?, dealsCount? }` (یا null/۴۰۴ = پیدا نشد).
 * هنگام گرفتن دسترسی واقعی، فقط همین کلاس با قرارداد API واقعی هماهنگ می‌شود.
 */
class HttpCrmAdapter implements CrmAdapter {
  readonly enabled = true;
  constructor(private baseUrl: string, private token: string) {}
  private headers() { return { authorization: `Bearer ${this.token}`, accept: "application/json" }; }
  async ping() {
    try {
      const res = await fetch(`${this.baseUrl}/health`, { headers: this.headers(), signal: AbortSignal.timeout(8000) });
      return res.ok ? { ok: true, message: "اتصال برقرار است" } : { ok: false, message: `پاسخ ${res.status} از CRM` };
    } catch (e) {
      return { ok: false, message: `اتصال برقرار نشد (${e instanceof Error ? e.message : "خطا"})` };
    }
  }
  async findCustomer(q: { domain: string | null; name: string }) {
    const url = new URL(`${this.baseUrl}/customers`);
    if (q.domain) url.searchParams.set("domain", q.domain); else url.searchParams.set("name", q.name);
    const res = await fetch(url, { headers: this.headers(), signal: AbortSignal.timeout(4000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`CRM ${res.status}`);
    const j = (await res.json()) as Partial<CrmCustomer> | null;
    return j?.id ? { id: String(j.id), name: String(j.name ?? ""), lastContactAt: j.lastContactAt ?? null, dealsCount: j.dealsCount ?? null } : null;
  }
  async getTribunePurchases(q: { domain: string | null; name: string }) {
    const url = new URL(`${this.baseUrl}/customers/tribune-purchases`);
    if (q.domain) url.searchParams.set("domain", q.domain); else url.searchParams.set("name", q.name);
    const res = await fetch(url, { headers: this.headers(), signal: AbortSignal.timeout(5000) });
    if (res.status === 404) {
      return {
        status: "none" as const,
        purchaseCount: 0,
        totalAmountRials: 0,
        lastPurchaseAt: null,
        serviceTypes: [],
        purchaseContinuity: null,
        customerStatus: null,
        cooperationHistory: null,
      };
    }
    if (!res.ok) return purchasesUnknown();
    const j = (await res.json()) as Partial<TribunePurchaseSnapshot>;
    return j?.status === "known" ? j as TribunePurchaseSnapshot : purchasesUnknown();
  }
}

export async function getCrmAdapter(deps: AppDeps): Promise<CrmAdapter> {
  if (!(await readSetting(deps.db, "crm.enabled"))) return offCrmAdapter;
  const baseUrl = String(await readSetting(deps.db, "crm.baseUrl") ?? "").trim().replace(/\/+$/, "");
  const token = await readSecret(deps, "crm.apiToken");
  return baseUrl && token ? new HttpCrmAdapter(baseUrl, token) : offCrmAdapter;
}
