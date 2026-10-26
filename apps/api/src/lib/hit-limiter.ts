/** محدودیت تعداد درخواست در بازه (درون‌حافظه‌ای)؛ برای پورتال عمومی که ورود ندارد. */
export function createHitLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return {
    /** true = اجازه دارد */
    hit(key: string): boolean {
      const now = Date.now();
      const e = hits.get(key);
      if (!e || e.resetAt <= now) {
        if (hits.size > 5000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
        hits.set(key, { count: 1, resetAt: now + windowMs });
        return true;
      }
      e.count++;
      return e.count <= max;
    },
  };
}
