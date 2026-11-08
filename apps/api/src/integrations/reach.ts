import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { htmlToPlainText, isPrivateIp, parsePublicUrl, safeFetch, UnsafeUrlError } from "../lib/safe-fetch";

/**
 * پوششی روی agent-reach (CLI پایتونی MIT): جست‌وجوی وب (Exa) و خواندن صفحه (Jina Reader)، خروجی JSON.
 * بدون shell اجرا می‌شود، با timeout و حداکثر دو اجرای هم‌زمان؛ فقط کانال web استفاده می‌شود.
 * آدرس‌ها و عبارت‌ها به Exa/Jina فرستاده می‌شود، پس پشت تنظیم `reach.enabled` است.
 */
const bin = () => process.env.AGENT_REACH_BIN ?? "agent-reach";
const home = () => process.env.AGENT_REACH_HOME ?? "/tmp/agent-reach-home";
const MAX_TEXT = 6000;

export class ReachError extends Error {}
export interface ReachItem { title: string | null; url: string | null; text: string }

let active = 0;
const waiters: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  while (active >= 2) await new Promise<void>((r) => waiters.push(r));
  active++;
  try { return await fn(); } finally { active--; waiters.shift()?.(); }
}

function run(args: string[], timeoutMs: number): Promise<{ ok: boolean; items?: any[]; error?: string; hint?: string }> {
  try { mkdirSync(home(), { recursive: true }); } catch { /* بدون پوشه، خود CLI خطا می‌دهد */ }
  return slot(() => new Promise((resolve, reject) => {
    execFile(bin(), args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, env: { PATH: process.env.PATH, HOME: home(), LANG: "C.UTF-8" } }, (err, stdout) => {
      if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return reject(new ReachError("agent-reach روی سرور نصب نیست"));
      // CLI حتی هنگام خطا یک JSON چاپ می‌کند؛ اول همان را می‌خوانیم
      try {
        const j = JSON.parse(stdout);
        return resolve({ ok: !!j.ok, items: j.items, error: j.error?.message ?? j.error, hint: j.error?.hint });
      } catch { /* خروجی JSON نبود */ }
      reject(new ReachError(err ? `اجرای agent-reach ناموفق بود: ${err.message.slice(0, 200)}` : "خروجی نامعتبر از agent-reach"));
    });
  }));
}

const shape = (items: any[] = []): ReachItem[] => items.map((i) => ({ title: i.title ?? null, url: i.url ?? null, text: String(i.text ?? "").slice(0, MAX_TEXT) }));

export async function reachAvailable(): Promise<boolean> {
  try { await run(["version"], 8000); return true; } catch (e) { return !(e instanceof ReachError && /نصب نیست/.test(e.message)); }
}

export async function reachSearch(query: string, limit = 5): Promise<ReachItem[]> {
  const r = await run(["web", "search", query, "--limit", String(Math.min(10, Math.max(1, limit)))], 60_000);
  if (!r.ok) throw new ReachError(r.error ?? "جست‌وجو ناموفق بود");
  return shape(r.items);
}

/** SSRF: پیاده‌سازی در lib/safe-fetch (همهٔ شکل‌های IPv6 و بررسی IP هنگام اتصال). */
export { isPrivateIp };

export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try { u = parsePublicUrl(raw); } catch (e) { throw new ReachError(e instanceof Error ? e.message : "آدرس نامعتبر است"); }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return u;
  const addrs = await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new ReachError("دامنه پیدا نشد");
  if (addrs.some((a) => isPrivateIp(a.address))) throw new ReachError("دامنه به آدرس داخلی اشاره می‌کند");
  return u;
}

/** خواندن صفحه: اول agent-reach (Jina)، و اگر نبود/شکست خورد، دریافت مستقیم با همان محافظ SSRF. */
export async function reachRead(raw: string): Promise<ReachItem> {
  const url = await assertPublicUrl(raw);
  try {
    const r = await run(["read", url.toString()], 60_000);
    if (r.ok && r.items?.length) return shape(r.items)[0];
  } catch (e) { if (!(e instanceof ReachError)) throw e; }
  try {
    const res = await safeFetch(url.toString(), { timeoutMs: 15_000, maxBytes: 2 * 1024 * 1024 });
    if (res.status < 200 || res.status >= 300) throw new ReachError(`پاسخ ${res.status} از سایت`);
    if (!/text|html|json|xml/.test(res.contentType)) throw new ReachError("نوع محتوا متنی نیست");
    const title = res.text.slice(0, 20_000).match(/<title[^>]*>([^<]{0,300})/i)?.[1]?.trim() ?? null;
    return { title, url: res.url, text: (res.contentType.includes("html") ? htmlToPlainText(res.text, { max: MAX_TEXT }) : res.text).slice(0, MAX_TEXT) };
  } catch (e) {
    if (e instanceof ReachError) throw e;
    throw new ReachError(e instanceof UnsafeUrlError ? e.message : "سایت در دسترس نیست");
  }
}
