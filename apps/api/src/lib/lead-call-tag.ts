/** پیوند رویدادهای lead_events به call_logs بدون ستون جدید: callLogId در note ذخیره می‌شود. */
const TAG = "callLogId=";

export function tagCallEvent(callLogId: number, extra?: { at?: string; loseReason?: string }): string {
  const core = `${TAG}${callLogId}`;
  if (extra?.loseReason) return `${extra.loseReason};${core}`;
  if (extra?.at) return `${core};at=${extra.at}`;
  return core;
}

export function parseCallEventTag(note: string | null | undefined): { callLogId: string | null; at: string | null } {
  if (!note) return { callLogId: null, at: null };
  const id = note.match(/callLogId=(\d+)/)?.[1] ?? null;
  const at = note.match(/;at=([^;]+)/)?.[1] ?? null;
  return { callLogId: id, at };
}

/** نمایش note رویداد بدون برچسب داخلی (برای سوابق قدیمی بدون تغییر). */
export function stripCallEventTag(note: string | null | undefined): string | null {
  if (!note) return null;
  const out = note.replace(new RegExp(`;?${TAG}\\d+(;at=[^;]+)?`, "g"), "").trim();
  return out || null;
}