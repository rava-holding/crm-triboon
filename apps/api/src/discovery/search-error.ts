/** دسته‌بندی خطای جست‌وجوی وب برای ثبت در search_usage (بدون متن حساس). */
export type SearchErrorKind =
  | "timeout"
  | "rate_limit"
  | "quota"
  | "authentication"
  | "http_error"
  | "parsing_error"
  | "cancelled"
  | "network_error"
  | "budget_skipped"
  | "unknown";

export interface ClassifiedSearchError {
  kind: SearchErrorKind;
  httpStatus: number | null;
  /** پیام کوتاه بدون کلید API */
  message: string;
}

export function classifySearchFailure(e: unknown, httpStatus: number | null = null): ClassifiedSearchError {
  if (e instanceof Error && (e.name === "AbortError" || /aborted|لغو/i.test(e.message))) {
    return { kind: "cancelled", httpStatus, message: "لغو یا توقف" };
  }
  const msg = e instanceof Error ? e.message : String(e);
  if (/سقف اعتبار جست‌وجوی وب/.test(msg)) return { kind: "quota", httpStatus, message: "سقف اعتبار داخلی" };
  if (/سقف بودجهٔ تأییدشده|سقف دلاری روزانهٔ جست‌وجو/.test(msg)) {
    return { kind: "budget_skipped", httpStatus, message: "سقف بودجهٔ کشف" };
  }
  if (/بودجهٔ زمانی/.test(msg)) return { kind: "budget_skipped", httpStatus, message: "بودجهٔ زمانی" };
  if (httpStatus === 401 || httpStatus === 403 || /401|403|unauthorized|invalid.*key/i.test(msg)) {
    return { kind: "authentication", httpStatus, message: `خطای احراز هویت${httpStatus ? ` (${httpStatus})` : ""}` };
  }
  if (httpStatus === 429 || /\b429\b|too many requests|rate limit/i.test(msg)) {
    return { kind: "rate_limit", httpStatus: httpStatus ?? 429, message: "محدودیت نرخ" };
  }
  if (/timeout|timed?\s*out|مهلت/i.test(msg)) return { kind: "timeout", httpStatus, message: "مهلت زمانی" };
  if (/fetch failed|econnreset|socket|network|enotfound/i.test(msg)) return { kind: "network_error", httpStatus, message: "خطای شبکه" };
  if (/json|parse|parsing/i.test(msg)) return { kind: "parsing_error", httpStatus, message: "پاسخ نامعتبر" };
  if (httpStatus != null && httpStatus >= 400) return { kind: "http_error", httpStatus, message: `HTTP ${httpStatus}` };
  if (/Serper \d+|SerpAPI \d+|گوگل \d+/.test(msg)) {
    const st = Number(msg.match(/\d{3}/)?.[0]);
    return classifySearchFailure(e, Number.isFinite(st) ? st : httpStatus);
  }
  return { kind: "unknown", httpStatus, message: msg.slice(0, 120) };
}