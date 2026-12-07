import type {
  CrmCustomerSnapshot,
  CrmIntegrationStatus,
  CrmLookupQuery,
  CrmLookupResult,
  TribunePurchaseSnapshot,
} from "@triboon/shared";
import {
  CRM_PURCHASE_STALE_MS_DEFAULT,
  crmDomainKey,
  disabledLookup,
  httpStatusToIntegrationStatus,
  tribunePurchasesFromLookup,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { parsePublicUrl, UnsafeUrlError } from "../lib/safe-fetch";
import { readSecret, readSetting } from "../routes/settings";
import { CrmMemoryCache } from "./crm-cache";

/** مشتری در CRM تریبون؛ فقط فیلدهایی که برای امتیاز «سابقه» لازم است. */
export interface CrmCustomer { id: string; name: string; lastContactAt: string | null; dealsCount: number | null }

/** قرارداد اتصال به CRM تریبون. تا وقتی دسترسی API نیست، پیاده‌سازی «خاموش» استفاده می‌شود. */
export interface CrmAdapter {
  readonly enabled: boolean;
  /** نتیجهٔ تست اتصال برای صفحهٔ تنظیمات — بدون نمایش توکن */
  ping(): Promise<{ ok: boolean; message: string; status?: CrmIntegrationStatus }>;
  findCustomer(query: CrmLookupQuery): Promise<CrmCustomer | null>;
  lookup?(query: CrmLookupQuery): Promise<CrmLookupResult>;
  getTribunePurchases?(query: CrmLookupQuery): Promise<TribunePurchaseSnapshot>;
}

const purchasesUnknown = (status: CrmIntegrationStatus = "not_checked"): TribunePurchaseSnapshot =>
  tribunePurchasesFromLookup(disabledLookup(status));

let rateWindow: { start: number; count: number } = { start: 0, count: 0 };
const RATE_LIMIT_PER_MIN = 120;

function rateLimited(): boolean {
  const now = Date.now();
  if (now - rateWindow.start > 60_000) rateWindow = { start: now, count: 0 };
  rateWindow.count++;
  return rateWindow.count > RATE_LIMIT_PER_MIN;
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

function cacheKey(q: CrmLookupQuery): string {
  const d = crmDomainKey(q.domain) ?? "";
  return `${d}|${q.supplierExternalId?.trim() ?? ""}`;
}

export const offCrmAdapter: CrmAdapter = {
  enabled: false,
  ping: async () => ({
    ok: false,
    message: "اتصال CRM خاموش است (تنظیمات ← اتصال CRM تریبون)",
    status: "integration_disabled",
  }),
  findCustomer: async () => null,
  lookup: async () => disabledLookup("integration_disabled"),
  getTribunePurchases: async () => purchasesUnknown("integration_disabled"),
};

function notConfiguredAdapter(reason: CrmIntegrationStatus, message: string): CrmAdapter {
  return {
    enabled: false,
    ping: async () => ({ ok: false, message, status: reason }),
    findCustomer: async () => null,
    lookup: async () => disabledLookup(reason, message),
    getTribunePurchases: async () => purchasesUnknown(reason),
  };
}

function mapCustomerBody(j: Record<string, unknown> | null): CrmCustomerSnapshot | null {
  if (!j || j.id == null) return null;
  return {
    externalId: String(j.id),
    businessName: j.name != null ? String(j.name) : null,
    domain: j.domain != null ? String(j.domain) : null,
    customerStatus: j.customerStatus != null ? String(j.customerStatus) : null,
    lastActivityAt: j.lastContactAt != null ? String(j.lastContactAt) : null,
    purchaseHistory: [],
    purchaseCount: typeof j.dealsCount === "number" ? j.dealsCount : null,
    serviceTypes: [],
    lastPurchaseAt: null,
    totalAmount: null,
    currency: null,
    fetchedAt: new Date().toISOString(),
    source: "crm-http-stub",
    trust: "documented",
    cooperationHistory: null,
  };
}

function mapPurchasesBody(j: Record<string, unknown> | null, customer: CrmCustomerSnapshot | null): CrmIntegrationStatus {
  if (!customer) return "not_found";
  if (!j) return "purchase_history_unknown";
  const st = j.status;
  if (st === "none") return "no_purchases_confirmed";
  if (st === "known") return "purchases_found";
  return "purchase_history_unknown";
}

function enrichCustomerFromPurchases(
  customer: CrmCustomerSnapshot,
  j: Record<string, unknown> | null,
): CrmCustomerSnapshot {
  if (!j) return customer;
  const serviceTypes = Array.isArray(j.serviceTypes) ? j.serviceTypes.map(String) : customer.serviceTypes;
  return {
    ...customer,
    purchaseCount: typeof j.purchaseCount === "number" ? j.purchaseCount : customer.purchaseCount,
    totalAmount: typeof j.totalAmountRials === "number" ? j.totalAmountRials : customer.totalAmount,
    currency: j.totalAmountRials != null ? "IRR" : customer.currency,
    lastPurchaseAt: j.lastPurchaseAt != null ? String(j.lastPurchaseAt) : customer.lastPurchaseAt,
    serviceTypes,
    customerStatus: j.customerStatus != null ? String(j.customerStatus) : customer.customerStatus,
    cooperationHistory: j.cooperationHistory != null ? String(j.cooperationHistory) : null,
  };
}

/**
 * پیاده‌سازی HTTP آزمایشی — فقط وقتی `crm.liveHttpEnabled` روشن باشد.
 * مسیرها با مستندات واقعی شرکت هم‌تراز می‌شوند؛ فعلاً از قرارداد داخلی به TribunePurchaseSnapshot نگاشت می‌شود.
 */
class HttpCrmAdapter implements CrmAdapter {
  readonly enabled = true;
  private base: URL;
  private lookupCache: CrmMemoryCache<CrmLookupResult>;
  constructor(baseUrl: string, private token: string, cacheTtlMs: number) {
    this.base = parsePublicUrl(baseUrl);
    this.lookupCache = new CrmMemoryCache(cacheTtlMs);
  }
  private headers() {
    return { authorization: `Bearer ${this.token}`, accept: "application/json" };
  }
  private async fetchJson(path: string, signal: AbortSignal, attempt = 0): Promise<{ status: number; body: unknown }> {
    if (rateLimited()) throw new Error("crm_rate_limit");
    const url = new URL(path, this.base);
    parsePublicUrl(url.toString());
    let res: Response;
    try {
      res = await fetch(url, { headers: this.headers(), signal });
    } catch (e) {
      if (attempt < 1) {
        await sleep(300);
        return this.fetchJson(path, signal, attempt + 1);
      }
      throw e;
    }
    if ((res.status === 503 || res.status >= 500) && attempt < 1) {
      await sleep(400);
      return this.fetchJson(path, signal, attempt + 1);
    }
    const body = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, body };
  }

  async ping() {
    try {
      const { status } = await this.fetchJson("/health", AbortSignal.timeout(8000));
      if (status === 401 || status === 403) {
        return { ok: false, message: "احراز هویت CRM ناموفق بود", status: "authentication_failed" as const };
      }
      return status >= 200 && status < 300
        ? { ok: true, message: "اتصال برقرار است", status: "customer_found" as const }
        : { ok: false, message: `پاسخ ${status} از CRM`, status: httpStatusToIntegrationStatus(status) };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "خطا";
      return {
        ok: false,
        message: msg === "crm_rate_limit" ? "سقف درخواست CRM پر شد؛ بعداً دوباره تلاش کنید" : `اتصال برقرار نشد (${msg})`,
        status: "service_unavailable" as const,
      };
    }
  }

  async lookup(q: CrmLookupQuery): Promise<CrmLookupResult> {
    const key = cacheKey(q);
    const hit = this.lookupCache.get(key);
    if (hit) return hit;

    const domain = crmDomainKey(q.domain);
    if (!domain && !q.supplierExternalId?.trim()) {
      return disabledLookup("not_checked", "دامنه یا شناسهٔ خارجی لازم است");
    }
    const params = new URLSearchParams();
    if (domain) params.set("domain", domain);
    else params.set("name", q.businessName);
    if (q.supplierExternalId?.trim()) params.set("externalId", q.supplierExternalId.trim());

    try {
      const { status, body } = await this.fetchJson(`/customers?${params}`, AbortSignal.timeout(5000));
      if (status === 404) {
        const out: CrmLookupResult = {
          status: "not_found",
          customer: null,
          match: { kind: "none", note: "مشتری در CRM نیست" },
        };
        this.lookupCache.set(key, out);
        return out;
      }
      if (status === 401 || status === 403) {
        return disabledLookup("authentication_failed", "توکن نامعتبر");
      }
      if (status === 429 || status >= 500) {
        return disabledLookup(httpStatusToIntegrationStatus(status));
      }
      if (status < 200 || status >= 300) {
        return disabledLookup("service_unavailable");
      }
      const row = mapCustomerBody(body as Record<string, unknown> | null);
      if (!row) {
        return disabledLookup("service_unavailable", "پاسخ CRM نامعتبر است");
      }

      let purchaseStatus: CrmIntegrationStatus = "customer_found";
      let enriched = row;
      try {
        const pur = await this.fetchJson(`/customers/tribune-purchases?${params}`, AbortSignal.timeout(5000));
        if (pur.status === 404) purchaseStatus = "no_purchases_confirmed";
        else if (pur.status >= 200 && pur.status < 300) {
          purchaseStatus = mapPurchasesBody(pur.body as Record<string, unknown> | null, row);
          enriched = enrichCustomerFromPurchases(row, pur.body as Record<string, unknown> | null);
        } else if (pur.status === 401 || pur.status === 403) {
          return disabledLookup("authentication_failed");
        } else {
          purchaseStatus = "purchase_history_unknown";
        }
      } catch {
        purchaseStatus = "purchase_history_unknown";
      }

      const out: CrmLookupResult = {
        status: purchaseStatus,
        customer: enriched,
        match: { kind: domain ? "by_domain" : "by_external_id", note: "HTTP stub" },
      };
      this.lookupCache.set(key, out);
      return out;
    } catch {
      return disabledLookup("service_unavailable");
    }
  }

  async findCustomer(q: CrmLookupQuery) {
    const r = await this.lookup!(q);
    if (r.status === "ambiguous" || !r.customer?.externalId) return null;
    if (!integrationCustomerOk(r.status)) return null;
    return {
      id: r.customer.externalId,
      name: r.customer.businessName ?? "",
      lastContactAt: r.customer.lastActivityAt,
      dealsCount: r.customer.purchaseCount,
    };
  }

  async getTribunePurchases(q: CrmLookupQuery) {
    const r = await this.lookup!(q);
    return tribunePurchasesFromLookup(r, CRM_PURCHASE_STALE_MS_DEFAULT);
  }
}

function integrationCustomerOk(status: CrmIntegrationStatus): boolean {
  return status === "customer_found" || status === "purchases_found" || status === "no_purchases_confirmed"
    || status === "purchase_history_unknown" || status === "stale";
}

export async function getCrmAdapter(deps: AppDeps): Promise<CrmAdapter> {
  const enabled = (await readSetting(deps.db, "crm.enabled")) === true;
  if (!enabled) return offCrmAdapter;
  const liveHttp = (await readSetting(deps.db, "crm.liveHttpEnabled")) === true;
  if (!liveHttp) {
    return notConfiguredAdapter(
      "not_configured",
      "اتصال CRM روشن است ولی فراخوانی HTTP زنده تا تأیید قرارداد API غیرفعال است (crm.liveHttpEnabled).",
    );
  }
  const baseUrl = String(await readSetting(deps.db, "crm.baseUrl") ?? "").trim().replace(/\/+$/, "");
  const token = await readSecret(deps, "crm.apiToken");
  if (!baseUrl || !token) {
    return notConfiguredAdapter("not_configured", "آدرس API یا توکن ذخیره نشده است.");
  }
  try {
    const ttlMin = Number(await readSetting(deps.db, "crm.cacheTtlMinutes")) || 60;
    return new HttpCrmAdapter(baseUrl, token, Math.max(5, ttlMin) * 60_000);
  } catch (e) {
    const msg = e instanceof UnsafeUrlError ? "آدرس API مجاز نیست (SSRF)" : "تنظیمات CRM نامعتبر است";
    return notConfiguredAdapter("not_configured", msg);
  }
}

/** برای تست: پاک‌کردن کش و شمارندهٔ نرخ. */
export function resetCrmIntegrationCachesForTests(): void {
  rateWindow = { start: 0, count: 0 };
}