import { faNum } from "./format";

/** نمایش دلار با ارقام فارسی و دقت کافی؛ بدون جایگزینی «کمتر از ۰٫۰۱». */
export function fmtUsdExact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "$۰";
  const digits = n >= 1 ? 2 : n >= 0.01 ? 4 : n >= 0.001 ? 5 : 6;
  return `$${faNum(n.toFixed(digits)).replace(".", "٫")}`;
}