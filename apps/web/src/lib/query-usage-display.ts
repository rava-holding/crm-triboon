/** نمایش تعداد منابع جست‌وجو هم‌تراز با طول واقعی فهرست عبارت (پیش از replan). */
export function syncQueryUsageToPhraseList(
  phrases: string[],
  usage: { total: number; torob: number; emalls: number; google: number; reach: number; ai: number } | null | undefined,
): { total: number; torob: number; emalls: number; google: number; reach: number; ai: number } | null {
  if (!usage) return null;
  const n = phrases.filter((q) => q.trim()).length;
  if (n === usage.total) return usage;
  const aiCap = 8;
  return {
    total: n,
    torob: usage.torob > 0 ? Math.min(2, n) : 0,
    emalls: usage.emalls > 0 ? Math.min(2, n) : 0,
    google: usage.google > 0 ? n : 0,
    reach: usage.reach > 0 ? n : 0,
    ai: usage.ai > 0 ? Math.min(aiCap, n) : 0,
  };
}