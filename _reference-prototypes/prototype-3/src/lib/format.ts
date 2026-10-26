/* ابزار قالب‌بندی فارسی — ارقام فارسی، جداکننده هزارگان، واحدهای پول */

const FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
const EN_DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export const faNum = (value: number | string): string =>
  String(value)
    .replace(/\d/g, (d) => FA_DIGITS[Number(d)])
    .replace(/,/g, "٬")
    .replace(/\./g, "٫");

export const enNum = (value: string): string =>
  value
    .replace(/[۰-۹]/g, (d) => EN_DIGITS[FA_DIGITS.indexOf(d)])
    .replace(/٬/g, ",")
    .replace(/٫/g, ".");

/** نمایش عدد با جداکنندهٔ هزارگان فارسی */
export const faGroup = (n: number): string => faNum(n.toLocaleString("en-US"));

/** فقط رقم نگه می‌دارد و عدد برمی‌گرداند */
export const parseAmount = (raw: string): number => {
  const digits = enNum(raw).replace(/[^\d]/g, "");
  return digits ? Number(digits) : 0;
};

/** ورودی کاربر را به نمایش گروه‌بندی‌شده تبدیل می‌کند */
export const formatAmountInput = (raw: string): string => {
  const n = parseAmount(raw);
  return n === 0 && parseAmount(raw) === 0 && !/[0-9۰-۹]/.test(raw) ? "" : faGroup(n);
};

/** نمایش فشردهٔ پول: ۱۲۸۱۰۰۰۰۰ → «۱۲۸٫۱ م ت» یا «۱٫۲ میلیارد ت» */
export const tomanShort = (n: number): string => {
  if (n >= 1_000_000_000) {
    const v = n / 1_000_000_000;
    return `${faNum(v.toFixed(v >= 100 ? 0 : 1).replace(/\.0$/, ""))} میلیارد تومان`;
  }
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${faNum(v.toFixed(v >= 100 ? 0 : 1).replace(/\.0$/, ""))} میلیون تومان`;
  }
  return `${faGroup(n)} تومان`;
};

/** فقط بخش عددی فشرده برای چیپ‌ها: «۲۸۵ م» */
export const tomanChip = (n: number): string => {
  if (n >= 1_000_000_000) return `${faNum((n / 1_000_000_000).toFixed(1).replace(/\.0$/, ""))} میلیارد`;
  if (n >= 1_000_000) return `${faNum(Math.round(n / 1_000_000))} م`;
  return faGroup(n);
};

export const pad2 = (n: number) => faNum(String(n).padStart(2, "0"));
