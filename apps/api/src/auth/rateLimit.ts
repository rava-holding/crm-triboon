/**
 * محدودیت تلاش ناموفق ورود به ازای هر نام کاربری (درون‌حافظه‌ای؛ برای یک نمونهٔ API کافی است).
 */
export function createLoginLimiter({ maxFailures = 10, windowMs = 15 * 60_000 } = {}) {
  const failures = new Map<string, { count: number; resetAt: number }>();

  const entry = (key: string) => {
    const e = failures.get(key);
    if (e && e.resetAt <= Date.now()) {
      failures.delete(key);
      return undefined;
    }
    return e;
  };

  return {
    isBlocked: (key: string) => (entry(key)?.count ?? 0) >= maxFailures,
    recordFailure(key: string) {
      const e = entry(key);
      if (e) e.count++;
      else failures.set(key, { count: 1, resetAt: Date.now() + windowMs });
    },
    reset: (key: string) => void failures.delete(key),
  };
}

export type LoginLimiter = ReturnType<typeof createLoginLimiter>;
