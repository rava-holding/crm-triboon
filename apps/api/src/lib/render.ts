import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateIp, parsePublicUrl } from "./safe-fetch";

/**
 * رندر صفحه با مرورگر بدون سر (Chromium) برای سایت‌هایی که محتوا را با JavaScript می‌سازند.
 * فقط پشتیبان است: مرحلهٔ اول (دریافت ساده HTML) کافی نبود سراغش می‌رویم.
 * - مرورگر اگر نصب نباشد یا بالا نیاید، بی‌صدا null برمی‌گرداند و بقیهٔ سیستم کار می‌کند.
 * - همهٔ درخواست‌های صفحه (از جمله ریدایرکت و منابع فرعی) با همان محافظ SSRF بررسی می‌شوند؛ عکس، فونت و ویدیو دانلود نمی‌شود.
 * - حداکثر دو رندر هم‌زمان و مهلت کوتاه؛ هر رندر زمینهٔ جدا دارد و بعدش بسته می‌شود.
 * مسیر Chromium سیستم با RENDER_CHROME (مثلاً /usr/bin/chromium در ایمیج) و خاموش‌کردن با RENDER_ENABLED=0.
 */
type Browser = import("playwright-core").Browser;

let browserPromise: Promise<Browser | null> | null = null;
let warned = false;
let active = 0;
const waiters: (() => void)[] = [];
const dnsVerdict = new Map<string, Promise<boolean>>();

export const renderEnabled = () => process.env.RENDER_ENABLED !== "0";

async function getBrowser(): Promise<Browser | null> {
  if (!renderEnabled()) return null;
  browserPromise ??= (async () => {
    try {
      const { chromium } = await import("playwright-core");
      const b = await chromium.launch({ headless: true, executablePath: process.env.RENDER_CHROME || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
      b.on("disconnected", () => { browserPromise = null; });
      return b;
    } catch (e) {
      if (!warned) { warned = true; console.warn("رندر با مرورگر در دسترس نیست (Chromium نصب نیست؟):", e instanceof Error ? e.message.split("\n")[0] : e); }
      browserPromise = null;
      return null;
    }
  })();
  return browserPromise;
}

/** میزبان عمومی است؟ (نتیجهٔ DNS برای هر میزبان کش می‌شود تا درخواست‌های فرعی کند نشوند) */
function hostIsPublic(host: string): Promise<boolean> {
  const h = host.replace(/^\[|\]$/g, "");
  if (isIP(h)) return Promise.resolve(!isPrivateIp(h));
  let v = dnsVerdict.get(h);
  if (!v) {
    v = lookup(h, { all: true }).then((a) => a.length > 0 && !a.some((x) => isPrivateIp(x.address))).catch(() => false);
    dnsVerdict.set(h, v);
    if (dnsVerdict.size > 500) dnsVerdict.delete(dnsVerdict.keys().next().value!);
  }
  return v;
}

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  while (active >= 2) await new Promise<void>((r) => waiters.push(r));
  active++;
  try { return await fn(); } finally { active--; waiters.shift()?.(); }
}

/** HTML نهایی یک صفحه پس از اجرای JavaScript؛ هر مشکلی (نصب‌نبودن، مهلت، آدرس ناامن) = null. */
export async function renderHtml(raw: string, opts: { timeoutMs?: number; maxChars?: number } = {}): Promise<{ url: string; html: string } | null> {
  let start: URL;
  try { start = parsePublicUrl(raw); } catch { return null; }
  const browser = await getBrowser();
  if (!browser) return null;
  return slot(async () => {
    const ctx = await browser.newContext({ userAgent: "Mozilla/5.0 (compatible; TriboonBarter/1.0)", locale: "fa-IR", javaScriptEnabled: true, serviceWorkers: "block" }).catch(() => null);
    if (!ctx) return null;
    try {
      await ctx.route("**/*", async (route) => {
        const req = route.request();
        if (["image", "media", "font"].includes(req.resourceType())) return route.abort();
        try {
          const u = new URL(req.url());
          if (!["http:", "https:"].includes(u.protocol)) return route.abort();
          parsePublicUrl(req.url());
          if (!(await hostIsPublic(u.hostname))) return route.abort();
        } catch { return route.abort(); }
        return route.continue();
      });
      const page = await ctx.newPage();
      const timeout = opts.timeoutMs ?? 15_000;
      await page.goto(start.toString(), { waitUntil: "domcontentloaded", timeout });
      // سایت‌های SPA بعد از بارگذاری اولیه محتوا را می‌سازند؛ چند ثانیه صبر برای آرام‌شدن شبکه
      await page.waitForLoadState("networkidle", { timeout: Math.min(6000, timeout) }).catch(() => undefined);
      const html = (await page.content()).slice(0, opts.maxChars ?? 1_500_000);
      return { url: page.url(), html };
    } catch { return null; } finally { await ctx.close().catch(() => undefined); }
  });
}

/** برای خاموش‌شدن تمیز سرور و تست‌ها. */
export async function closeRenderer() {
  const p = browserPromise; browserPromise = null;
  const b = p ? await p.catch(() => null) : null;
  await b?.close().catch(() => undefined);
}
