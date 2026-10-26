import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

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

/** SSRF: فقط http(s) عمومی؛ localhost، شبکهٔ خصوصی و آدرس‌های رزرو رد می‌شوند (هم literal هم بعد از resolve DNS). */
export function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 6) {
    const l = ip.toLowerCase();
    return l === "::1" || l === "::" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || (l.startsWith("::ffff:") && isPrivateIp(l.slice(7)));
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new ReachError("آدرس نامعتبر است"); }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) throw new ReachError("فقط آدرس http/https بدون نام‌کاربری مجاز است");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new ReachError("آدرس داخلی مجاز نیست");
  if (isIP(host)) { if (isPrivateIp(host)) throw new ReachError("آدرس داخلی مجاز نیست"); return u; }
  const addrs = await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new ReachError("دامنه پیدا نشد");
  if (addrs.some((a) => isPrivateIp(a.address))) throw new ReachError("دامنه به آدرس داخلی اشاره می‌کند");
  return u;
}

const stripHtml = (html: string) => html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** خواندن صفحه: اول agent-reach (Jina)، و اگر نبود/شکست خورد، دریافت مستقیم با همان محافظ SSRF. */
export async function reachRead(raw: string): Promise<ReachItem> {
  const url = await assertPublicUrl(raw);
  try {
    const r = await run(["read", url.toString()], 60_000);
    if (r.ok && r.items?.length) return shape(r.items)[0];
  } catch (e) { if (!(e instanceof ReachError)) throw e; }
  let cur = url;
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(cur, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "user-agent": "Mozilla/5.0 (compatible; TriboonBarter/1.0)" } });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { cur = await assertPublicUrl(new URL(res.headers.get("location")!, cur).toString()); continue; }
    if (!res.ok) throw new ReachError(`پاسخ ${res.status} از سایت`);
    const ct = res.headers.get("content-type") ?? "";
    if (!/text|html|json|xml/.test(ct)) throw new ReachError("نوع محتوا متنی نیست");
    const buf = Buffer.from(await res.arrayBuffer()).subarray(0, 2 * 1024 * 1024).toString("utf8");
    const title = buf.match(/<title[^>]*>([^<]*)/i)?.[1]?.trim() ?? null;
    return { title, url: cur.toString(), text: (ct.includes("html") ? stripHtml(buf) : buf).slice(0, MAX_TEXT) };
  }
  throw new ReachError("تعداد ریدایرکت‌ها زیاد است");
}
