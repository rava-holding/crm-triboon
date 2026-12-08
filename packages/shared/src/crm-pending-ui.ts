import type { TribunePurchaseSnapshot } from "./seo-discovery-scores";

export const CRM_TRIBOON_PENDING_TITLE = "در انتظار اتصال به CRM تریبون";

export const CRM_TRIBOON_PENDING_BODY =
  "زیرساخت دریافت سوابق مشتریان و خرید خدمات تریبون آماده است. نمایش این اطلاعات پس از برقراری اتصال به سامانه CRM شرکت امکان‌پذیر خواهد بود. عدم نمایش اطلاعات به معنای نداشتن سابقه خرید یا همکاری نیست.";

/** بخش‌های وابسته به CRM شرکت (خرید خدمات، نه پروفایل/تماس مستقل). */
export function shouldShowCrmTriboonPending(
  purchases: TribunePurchaseSnapshot | null | undefined,
): boolean {
  if (!purchases) return true;
  const st = purchases.integrationStatus;
  if (
    st === "integration_disabled" ||
    st === "not_configured" ||
    st === "not_checked" ||
    st === "authentication_failed" ||
    st === "service_unavailable" ||
    st === "ambiguous"
  ) {
    return true;
  }
  return purchases.status === "unknown";
}