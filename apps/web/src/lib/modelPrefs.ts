/**
 * مدل‌هایی که کاربر در کارت هزینهٔ کشف برای خودش انتخاب کرده؛ از دفعهٔ بعد پیش‌فرض خودش می‌شود.
 * به‌ازای هر کاربر در مرورگر نگه داشته می‌شود (در دسترس‌نبودن ذخیره‌سازی بی‌صدا نادیده گرفته می‌شود).
 */
export interface ModelPrefs { query?: string; scoring?: string; profile?: string; search?: string[]; /** تعداد نتایج وب برای هر جست‌وجو (۵ تا ۳۰) */ webResults?: number }

const key = (userId: string | number) => `discovery.modelPrefs.${userId}`;
const OLD_QUERY_KEY = "discovery.queryModel";

export function readModelPrefs(userId: string | number): ModelPrefs {
  try {
    const raw = localStorage.getItem(key(userId));
    const p: ModelPrefs = raw ? JSON.parse(raw) : {};
    // انتخاب قدیمی «مدل ساخت عبارت‌ها» (پیش از این قابلیت) به تنظیمات کاربر منتقل می‌شود
    const ok = (m: unknown): m is string => typeof m === "string" && !!m && !m.endsWith(":batch");
    const old = localStorage.getItem(OLD_QUERY_KEY);
    if (old && !p.query) p.query = old;
    return {
      ...(ok(p.query) ? { query: p.query } : {}),
      ...(ok(p.scoring) ? { scoring: p.scoring } : {}),
      ...(ok(p.profile) ? { profile: p.profile } : {}),
      ...(typeof p.webResults === "number" && Number.isFinite(p.webResults) ? { webResults: Math.min(30, Math.max(5, Math.round(p.webResults))) } : {}),
      ...(Array.isArray(p.search) && p.search.filter(ok).length ? { search: p.search.filter(ok).slice(0, 5) } : {}),
    };
  } catch { return {}; }
}

export function writeModelPrefs(userId: string | number, p: ModelPrefs) {
  try {
    if (Object.keys(p).length) localStorage.setItem(key(userId), JSON.stringify(p)); else localStorage.removeItem(key(userId));
    localStorage.removeItem(OLD_QUERY_KEY);
  } catch { /* ذخیره‌سازی در دسترس نیست */ }
}
