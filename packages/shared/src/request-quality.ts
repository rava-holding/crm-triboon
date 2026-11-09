import { squashKey } from "./normalize";

export interface RequestInfoInput {
  title: string;
  products: readonly unknown[];
  description: string | null | undefined;
  searchQueries?: readonly string[];
  status?: string;
}
export interface RequestInfoGap { low: boolean; text: string }

const MIN_TITLE = 4;
const OK: RequestInfoGap = { low: false, text: "" };

/**
 * آیا نیاز آن‌قدر کم‌اطلاعات است که کشف نتیجهٔ ضعیفی بدهد؟ قاعدهٔ ساده بدون AI برای هشدار زودهنگام
 * (کشف را قفل نمی‌کند؛ بررسی «مبهم» سرور هنگام شروع کشف جداست).
 */
export function requestInfoGap(r: RequestInfoInput): RequestInfoGap {
  if (r.status === "done" || r.status === "cancelled") return OK;
  const hasProduct = r.products.length > 0;
  const hasDescription = !!r.description?.trim();
  const hasQueries = (r.searchQueries ?? []).some((q) => q.trim());
  if (hasQueries) return OK;
  if (!hasProduct && !hasDescription) {
    return { low: true, text: "نیاز کم‌اطلاعات است؛ برای نتیجهٔ بهتر محصول یا توضیحات را کامل کنید." };
  }
  if (squashKey(r.title).length < MIN_TITLE && !hasDescription) {
    return { low: true, text: "عنوان خیلی کوتاه است؛ توضیحات یا عبارت جست‌وجو را کامل کنید." };
  }
  return OK;
}
