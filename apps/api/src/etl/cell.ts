import type ExcelJS from "exceljs";
import { normalizeFa } from "@triboon/shared";

/** مقدار سلول به‌صورت متن نرمال؛ فرمول → نتیجه، لینک/rich text → متن. */
export function cellText(v: ExcelJS.CellValue): string | null {
  if (v === null || v === undefined) return null;
  let raw: unknown = v;
  if (typeof v === "object" && !(v instanceof Date)) {
    if ("result" in v) raw = v.result;
    else if ("richText" in v) raw = v.richText.map((t) => t.text).join("");
    else if ("text" in v) raw = v.text;
    else return null;
  }
  if (raw === null || raw === undefined || raw === "") return null;
  const t = normalizeFa(raw instanceof Date ? raw.toISOString() : String(raw));
  return t === "" ? null : t;
}
