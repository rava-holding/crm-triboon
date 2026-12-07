import { normalizeDomain } from "./normalize";
import type { TribunePurchaseSnapshot } from "./seo-discovery-scores";

/** وضعیت یکپارچه‌سازی CRM — جدا از وضعیت خرید؛ قطع بودن سرویس ≠ بدون خرید. */
export type CrmIntegrationStatus =
  | "integration_disabled"
  | "not_configured"
  | "not_checked"
  | "not_found"
  | "customer_found"
  | "purchase_history_unknown"
  | "no_purchases_confirmed"
  | "purchases_found"
  | "stale"
  | "authentication_failed"
  | "service_unavailable"
  | "ambiguous";

export type CrmEvidenceTrust = "documented" | "inferred" | "unknown";

export interface CrmPurchaseRecord {
  serviceType: string | null;
  purchasedAt: string | null;
  amount: number | null;
  currency: string | null;
}

/** قرارداد داخلی مشتری و خرید — مستقل از شکل API واقعی شرکت. */
export interface CrmCustomerSnapshot {
  externalId: string | null;
  businessName: string | null;
  domain: string | null;
  customerStatus: string | null;
  lastActivityAt: string | null;
  purchaseHistory: CrmPurchaseRecord[];
  purchaseCount: number | null;
  serviceTypes: string[];
  lastPurchaseAt: string | null;
  totalAmount: number | null;
  currency: string | null;
  fetchedAt: string | null;
  source: string | null;
  trust: CrmEvidenceTrust | null;
  cooperationHistory: string | null;
}

export interface CrmLookupQuery {
  domain: string | null;
  businessName: string;
  /** شناسهٔ ذخیره‌شده روی تأمین‌کنندهٔ داخلی؛ در تطبیق اولویت دارد. */
  supplierExternalId?: string | null;
}

export type CrmMatchKind = "by_external_id" | "by_domain" | "none" | "ambiguous";

export interface CrmMatchResult {
  kind: CrmMatchKind;
  /** فقط وقتی kind=ambiguous */
  candidateExternalIds?: string[];
  note: string;
}

export interface CrmLookupResult {
  status: CrmIntegrationStatus;
  customer: CrmCustomerSnapshot | null;
  match: CrmMatchResult;
  message?: string;
}

export const CRM_PURCHASE_STALE_MS_DEFAULT = 7 * 24 * 60 * 60_000;

export function crmNormalizeDomain(raw: string | null | undefined): string | null {
  return normalizeDomain(raw);
}

/** کلید پایدار برای کش و مقایسهٔ دامنه. */
export function crmDomainKey(raw: string | null | undefined): string | null {
  return crmNormalizeDomain(raw);
}

export interface CrmMatchCandidate {
  externalId: string;
  domain: string | null;
}

/**
 * تطبیق مشتری: شناسهٔ خارجی قطعی، سپس دامنهٔ نرمال؛ نام فقط برای یادداشت، نه تأیید هویت.
 */
export function matchCrmCustomer(
  query: CrmLookupQuery,
  candidates: CrmMatchCandidate[],
): CrmMatchResult {
  const qDomain = crmDomainKey(query.domain);
  const ext = query.supplierExternalId?.trim();
  if (ext) {
    const byId = candidates.filter((c) => c.externalId === ext);
    if (byId.length === 1) {
      if (qDomain) {
        const cDom = crmDomainKey(byId[0]!.domain);
        if (cDom && cDom !== qDomain) {
          return { kind: "none", note: "شناسهٔ CRM با دامنهٔ تأمین‌کننده هم‌خوان نیست" };
        }
      }
      return { kind: "by_external_id", note: "تطابق شناسهٔ خارجی" };
    }
    if (byId.length > 1) {
      return {
        kind: "ambiguous",
        candidateExternalIds: byId.map((c) => c.externalId),
        note: "چند رکورد با یک شناسهٔ خارجی",
      };
    }
  }
  if (!qDomain) {
    return { kind: "none", note: "بدون دامنهٔ معتبر؛ تطبیق نام به‌تنهایی انجام نمی‌شود" };
  }
  const byDomain = candidates.filter((c) => crmDomainKey(c.domain) === qDomain);
  if (byDomain.length === 1) return { kind: "by_domain", note: "تطابق دامنه" };
  if (byDomain.length > 1) {
    return {
      kind: "ambiguous",
      candidateExternalIds: byDomain.map((c) => c.externalId),
      note: "چند مشتری با یک دامنه",
    };
  }
  return { kind: "none", note: "مشتری منطبق یافت نشد" };
}

export function integrationStatusImpliesCustomer(status: CrmIntegrationStatus): boolean {
  return status === "customer_found" || status === "purchases_found" || status === "no_purchases_confirmed"
    || status === "purchase_history_unknown" || status === "stale";
}

export function httpStatusToIntegrationStatus(httpStatus: number): CrmIntegrationStatus {
  if (httpStatus === 401 || httpStatus === 403) return "authentication_failed";
  if (httpStatus === 404) return "not_found";
  if (httpStatus === 429) return "service_unavailable";
  if (httpStatus >= 500) return "service_unavailable";
  return "service_unavailable";
}

export function purchasesFromCustomer(
  customer: CrmCustomerSnapshot | null,
  integrationStatus: CrmIntegrationStatus,
  staleAfterMs = CRM_PURCHASE_STALE_MS_DEFAULT,
): TribunePurchaseSnapshot {
  const base: TribunePurchaseSnapshot = {
    status: "unknown",
    purchaseCount: null,
    totalAmountRials: null,
    lastPurchaseAt: null,
    serviceTypes: [],
    purchaseContinuity: null,
    customerStatus: customer?.customerStatus ?? null,
    cooperationHistory: null,
    integrationStatus,
    fetchedAt: customer?.fetchedAt ?? null,
    source: customer?.source ?? null,
    trust: customer?.trust ?? null,
  };
  if (!customer) return base;
  if (integrationStatus === "purchase_history_unknown") return base;
  const count = customer.purchaseCount;
  const hasPurchases = (count ?? 0) > 0 || (customer.purchaseHistory?.length ?? 0) > 0;
  if (!hasPurchases && integrationStatus === "no_purchases_confirmed") {
    return {
      ...base,
      status: "none",
      purchaseCount: 0,
      totalAmountRials: 0,
      lastPurchaseAt: null,
      serviceTypes: [],
    };
  }
  if (!hasPurchases) return base;
  const stale = isCrmEvidenceStale(customer.fetchedAt, staleAfterMs);
  const metaStatus: CrmIntegrationStatus = stale
    ? "stale"
    : (integrationStatus === "stale" ? "stale" : "purchases_found");
  return {
    ...base,
    status: "known",
    purchaseCount: count ?? customer.purchaseHistory.length,
    totalAmountRials: customer.totalAmount != null && (customer.currency == null || customer.currency === "IRR")
      ? customer.totalAmount
      : null,
    lastPurchaseAt: customer.lastPurchaseAt,
    serviceTypes: customer.serviceTypes.length
      ? customer.serviceTypes
      : customer.purchaseHistory.map((p) => p.serviceType).filter((s): s is string => !!s),
    purchaseContinuity: null,
    cooperationHistory: customer.cooperationHistory ?? null,
    integrationStatus: metaStatus,
  };
}

export function isCrmEvidenceStale(fetchedAt: string | null | undefined, maxAgeMs: number): boolean {
  if (!fetchedAt) return false;
  const t = Date.parse(fetchedAt);
  if (!Number.isFinite(t)) return false;
  return Date.now() - t > maxAgeMs;
}

/** از نتیجهٔ lookup به snapshot امتیازدهی — بدون تفسیل خطای سرویس به «بدون خرید». */
export function tribunePurchasesFromLookup(
  lookup: CrmLookupResult,
  staleAfterMs = CRM_PURCHASE_STALE_MS_DEFAULT,
): TribunePurchaseSnapshot {
  const disabled = lookup.status === "integration_disabled" || lookup.status === "not_configured";
  if (disabled || lookup.status === "not_checked") {
    return purchasesFromCustomer(null, lookup.status, staleAfterMs);
  }
  if (lookup.status === "ambiguous") {
    return purchasesFromCustomer(null, "ambiguous", staleAfterMs);
  }
  if (lookup.status === "authentication_failed" || lookup.status === "service_unavailable") {
    return purchasesFromCustomer(null, lookup.status, staleAfterMs);
  }
  if (lookup.status === "not_found") {
    return purchasesFromCustomer(null, "not_found", staleAfterMs);
  }
  if (!lookup.customer) {
    return purchasesFromCustomer(null, lookup.status, staleAfterMs);
  }
  let status = lookup.status;
  if (isCrmEvidenceStale(lookup.customer.fetchedAt, staleAfterMs) && status !== "purchase_history_unknown") {
    status = "stale";
  }
  if (status === "customer_found" || status === "purchase_history_unknown") {
    return purchasesFromCustomer(lookup.customer, status, staleAfterMs);
  }
  if (status === "no_purchases_confirmed") {
    return purchasesFromCustomer(lookup.customer, "no_purchases_confirmed", staleAfterMs);
  }
  return purchasesFromCustomer(lookup.customer, status, staleAfterMs);
}

export function disabledLookup(reason: CrmIntegrationStatus, message?: string): CrmLookupResult {
  return {
    status: reason,
    customer: null,
    match: { kind: "none", note: message ?? "" },
    message,
  };
}