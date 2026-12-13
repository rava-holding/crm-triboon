import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { lookup as dnsLookupAsync } from "node:dns/promises";
import { isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { TRIBOON_CRAWLER_UA } from "@triboon/shared";

/**
 * دریافت امن از اینترنت برای سایت‌های ناشناس (فروشگاه‌ها، ریدایرکت ترب/ایمالز، تحقیق شرکت):
 * - فقط http(s) عمومی؛ آدرس داخلی، loopback، شبکهٔ خصوصی، link-local و همهٔ شکل‌های IPv6 (از جمله IPv4-mapped) رد می‌شود.
 * - بررسی IP هنگام «اتصال» انجام می‌شود (lookup سفارشی) تا DNS rebinding بی‌اثر باشد.
 * - ریدایرکت دستی و با بررسی دوباره؛ بدنه به‌صورت جریانی و با سقف بایت خوانده می‌شود.
 */
export class UnsafeUrlError extends Error {}

function v6Bytes(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0];
  // IPv4 تعبیه‌شده در انتها (::ffff:1.2.3.4)
  const tail = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  let v4: number[] = [];
  if (tail) {
    v4 = tail[1].split(".").map(Number);
    if (v4.some((n) => !(n >= 0 && n <= 255))) return null;
    s = s.slice(0, -tail[1].length) + "0:0";
  }
  const [head, rest] = s.split("::");
  if (s.split("::").length > 2) return null;
  const h = head ? head.split(":") : [];
  const r = rest !== undefined ? (rest ? rest.split(":") : []) : null;
  const groups = r === null ? h : [...h, ...Array(8 - h.length - r.length).fill("0"), ...r];
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    bytes.push(n >> 8, n & 255);
  }
  if (tail) bytes.splice(12, 4, ...v4);
  return bytes;
}

function privateV4([a, b]: number[]): boolean {
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

/** آدرس IP داخلی/رزرو است؟ هر شکل نوشتاری IPv4 و IPv6 را می‌فهمد. */
export function isPrivateIp(ip: string): boolean {
  const kind = isIP(ip.replace(/^\[|\]$/g, ""));
  const clean = ip.replace(/^\[|\]$/g, "");
  if (kind === 4) return privateV4(clean.split(".").map(Number));
  if (kind !== 6) return true; // ناشناخته را امن فرض نمی‌کنیم
  const b = v6Bytes(clean);
  if (!b) return true;
  const zero = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);
  if (zero(0, 16)) return true; // ::
  if (zero(0, 15) && b[15] === 1) return true; // ::1
  // IPv4-mapped (::ffff:a.b.c.d)، IPv4-compatible (::a.b.c.d) و NAT64 (64:ff9b::/96)
  if (zero(0, 10) && b[10] === 0xff && b[11] === 0xff) return privateV4(b.slice(12));
  if (zero(0, 12)) return privateV4(b.slice(12));
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zero(4, 12)) return privateV4(b.slice(12));
  if ((b[0] & 0xfe) === 0xfc) return true; // fc00::/7
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true; // fe80::/10
  if (b[0] === 0xff) return true; // multicast
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // مستندات
  return false;
}

const INTERNAL_HOST = /(^|\.)(localhost|local|internal|lan|home|corp)$/i;

/** بررسی سریع آدرس پیش از اتصال؛ بررسی قطعی IP هنگام اتصال در safeLookup انجام می‌شود. */
export function parsePublicUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new UnsafeUrlError("آدرس نامعتبر است"); }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) throw new UnsafeUrlError("فقط آدرس http/https بدون نام‌کاربری مجاز است");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (INTERNAL_HOST.test(host)) throw new UnsafeUrlError("آدرس داخلی مجاز نیست");
  if (isIP(host) && isPrivateIp(host)) throw new UnsafeUrlError("آدرس داخلی مجاز نیست");
  if (u.port && !["80", "443", "8080", "8443"].includes(u.port)) throw new UnsafeUrlError("پورت غیرمعمول مجاز نیست");
  return u;
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;
/** lookup هنگام اتصال: اگر هر آدرس داخلی بود، اتصال برقرار نمی‌شود. */
function safeLookup(hostname: string, options: object, cb: LookupCb) {
  dnsLookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err, "");
    const list = addrs as LookupAddress[];
    if (!list.length || list.some((a) => isPrivateIp(a.address))) {
      const e = new UnsafeUrlError("دامنه به آدرس داخلی اشاره می‌کند") as NodeJS.ErrnoException;
      e.code = "EUNSAFE";
      return cb(e, "");
    }
    if ((options as { all?: boolean }).all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

export interface RedirectHopRecord { url: string; status: number }

export interface SafeFetchRedirectTrace {
  startedUrl: string;
  hops: RedirectHopRecord[];
  loopDetected: boolean;
  tooManyRedirects: boolean;
}

export interface SafeResponse {
  status: number;
  url: string;
  contentType: string;
  text: string;
  /** وقتی asBuffer=true باشد پر می‌شود (متن خالی) */
  body?: Buffer;
  location: string | null;
  /** فقط وقتی captureRedirects=true در درخواست باشد */
  redirectTrace?: SafeFetchRedirectTrace;
}

function once(u: URL, opts: { timeoutMs: number; maxBytes: number; accept: string; signal?: AbortSignal; asBuffer?: boolean }): Promise<SafeResponse> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(opts.signal.reason ?? new Error("aborted"));
    const req = (u.protocol === "https:" ? httpsRequest : httpRequest)(u, {
      method: "GET", lookup: safeLookup as never, timeout: opts.timeoutMs,
      headers: { "user-agent": TRIBOON_CRAWLER_UA, accept: opts.accept, "accept-encoding": "gzip, deflate, br" },
    }, (res: IncomingMessage) => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location ?? null;
      const contentType = String(res.headers["content-type"] ?? "");
      if (status >= 300 && status < 400) { res.resume(); return resolve({ status, url: u.toString(), contentType, text: "", location }); }
      const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
      const stream = enc === "gzip" ? res.pipe(createGunzip()) : enc === "deflate" ? res.pipe(createInflate()) : enc === "br" ? res.pipe(createBrotliDecompress()) : res;
      const chunks: Buffer[] = [];
      let size = 0, done = false;
      const finish = () => {
        if (done) return;
        done = true;
        req.destroy();
        const buf = Buffer.concat(chunks);
        resolve({
          status, url: u.toString(), contentType, location,
          text: opts.asBuffer ? "" : buf.toString("utf8"),
          body: opts.asBuffer ? buf : undefined,
        });
      };
      stream.on("data", (c: Buffer) => { if (done) return; chunks.push(c); size += c.length; if (size >= opts.maxBytes) finish(); });
      stream.on("end", finish);
      stream.on("error", (e) => { if (!done) { done = true; reject(e); } });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    // لغو کشف: اتصال واقعاً قطع می‌شود، نه فقط منتظر پایان می‌ماند
    opts.signal?.addEventListener("abort", () => req.destroy(opts.signal?.reason instanceof Error ? opts.signal.reason : new Error("aborted")), { once: true });
    req.end();
  });
}

type Transport = (u: URL, o: { timeoutMs: number; maxBytes: number; accept: string; signal?: AbortSignal }) => Promise<SafeResponse>;
let transport: Transport = once;

/** فقط برای تست: به‌جای اتصال مستقیم، از fetch سراسری (که تست جایگزینش می‌کند) و بررسی DNS پیش از درخواست استفاده می‌شود. */
export function useFetchTransportForTests(opts: { trustHost?: (host: string) => boolean } = {}) {
  transport = async (u, o) => {
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (!isIP(host) && !opts.trustHost?.(host)) {
      const addrs = await dnsLookupAsync(host, { all: true }).catch(() => []);
      if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new UnsafeUrlError("دامنه به آدرس داخلی اشاره می‌کند");
    }
    const res = await fetch(u, { redirect: "manual", signal: o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(o.timeoutMs)]) : AbortSignal.timeout(o.timeoutMs), headers: { accept: o.accept } });
    const text = res.status >= 300 && res.status < 400 ? "" : (await res.text()).slice(0, o.maxBytes);
    return { status: res.status, url: u.toString(), contentType: res.headers.get("content-type") ?? "", text, location: res.headers.get("location") };
  };
}

function normTraceUrl(u: string): string {
  return u.replace(/\/$/, "").toLowerCase();
}

function pushHop(hops: RedirectHopRecord[], url: string, status: number, seen: Set<string>): boolean {
  hops.push({ url, status });
  const key = normTraceUrl(url);
  if (seen.has(key)) return true;
  seen.add(key);
  return false;
}

/** دریافت با محافظ SSRF، ریدایرکت دستی (هر مرحله دوباره بررسی می‌شود) و سقف حجم. */
export async function safeFetch(
  raw: string,
  opts: {
    timeoutMs?: number;
    maxBytes?: number;
    accept?: string;
    maxRedirects?: number;
    signal?: AbortSignal;
    /** ثبت زنجیرهٔ ریدایرکت بدون درخواست اضافه */
    captureRedirects?: boolean;
    /** قبل از دنبال کردن Location — false یعنی توقف روی پاسخ ریدایرکت فعلی */
    beforeFollowRedirect?: (nextUrl: URL, fromUrl: URL) => boolean | Promise<boolean>;
    /** قبل از هر hop (شامل ریدایرکت) — false یعنی توقف */
    beforeHttpAttempt?: () => boolean;
    /** برای تصویر/آیکون — بدنه به‌صورت باینری */
    asBuffer?: boolean;
  } = {},
): Promise<SafeResponse> {
  let cur = parsePublicUrl(raw);
  const startedUrl = cur.toString();
  const o = { timeoutMs: opts.timeoutMs ?? 10_000, maxBytes: opts.maxBytes ?? 1_500_000, accept: opts.accept ?? "text/html,application/json;q=0.9,*/*;q=0.5", signal: opts.signal, asBuffer: opts.asBuffer === true };
  const capture = opts.captureRedirects === true;
  const hops: RedirectHopRecord[] = [];
  const seen = new Set<string>();
  const maxHops = opts.maxRedirects ?? 4;
  let loopDetected = false;

  for (let hop = 0; hop <= maxHops; hop++) {
    if (opts.beforeHttpAttempt && !opts.beforeHttpAttempt()) {
      throw new UnsafeUrlError("سقف درخواست HTTP پر شد");
    }
    const res = await transport(cur, o);
    if (res.status >= 300 && res.status < 400 && res.location) {
      if (capture && pushHop(hops, cur.toString(), res.status, seen)) loopDetected = true;
      let next: URL;
      try {
        next = parsePublicUrl(new URL(res.location, cur).toString());
      } catch (e) {
        if (capture) {
          return {
            ...res,
            redirectTrace: { startedUrl, hops, loopDetected: true, tooManyRedirects: false },
          };
        }
        throw e;
      }
      if (opts.beforeFollowRedirect) {
        const ok = await opts.beforeFollowRedirect(next, cur);
        if (!ok) {
          if (capture) {
            return {
              status: res.status,
              url: cur.toString(),
              contentType: res.contentType,
              text: "",
              location: res.location,
              redirectTrace: { startedUrl, hops, loopDetected, tooManyRedirects: false },
            };
          }
          return { status: res.status, url: cur.toString(), contentType: res.contentType, text: "", location: res.location };
        }
      }
      cur = next;
      if (loopDetected) {
        if (capture) {
          return {
            status: res.status,
            url: cur.toString(),
            contentType: res.contentType,
            text: "",
            location: res.location,
            redirectTrace: { startedUrl, hops, loopDetected: true, tooManyRedirects: false },
          };
        }
        throw new UnsafeUrlError("حلقهٔ ریدایرکت");
      }
      continue;
    }
    if (capture) {
      pushHop(hops, res.url, res.status, seen);
      return {
        ...res,
        redirectTrace: { startedUrl, hops, loopDetected, tooManyRedirects: false },
      };
    }
    return res;
  }
  if (capture) {
    return {
      status: 0,
      url: cur.toString(),
      contentType: "",
      text: "",
      location: null,
      redirectTrace: { startedUrl, hops, loopDetected, tooManyRedirects: true },
    };
  }
  throw new UnsafeUrlError("تعداد ریدایرکت‌ها زیاد است");
}

/** HTML → متن ساده با هزینهٔ خطی (بدون regex با backtracking روی ورودی بزرگ). */
export function htmlToPlainText(html: string, opts: { keepLinks?: boolean; max?: number } = {}): string {
  const src = html.length > 2_000_000 ? html.slice(0, 2_000_000) : html;
  const lower = src.toLowerCase();
  const out: string[] = [];
  let i = 0;
  const skipTags = ["script", "style", "noscript", "svg"];
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt === -1) { out.push(src.slice(i)); break; }
    out.push(src.slice(i, lt));
    const gt = src.indexOf(">", lt + 1);
    if (gt === -1) break;
    const tag = lower.slice(lt + 1, Math.min(gt, lt + 12));
    const name = tag.match(/^[a-z0-9]+/)?.[0] ?? "";
    if (skipTags.includes(name)) {
      const end = lower.indexOf(`</${name}`, gt + 1);
      i = end === -1 ? src.length : (lower.indexOf(">", end) + 1 || src.length);
      out.push(" ");
      continue;
    }
    if (opts.keepLinks && name === "a") {
      const href = src.slice(lt, gt).match(/href\s*=\s*["']([^"'\s>]{1,500})["']/i)?.[1];
      if (href) out.push(` ${href} `);
    }
    out.push(" ");
    i = gt + 1;
  }
  const text = out.join("").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  return opts.max ? text.slice(0, opts.max) : text;
}

/** لینک‌های <a> با پیمایش خطی (بدون regex پرهزینه روی HTML بزرگ و ناشناس)؛ حداکثر ۲۰۰۰ لینک. */
export function* htmlAnchors(html: string): Generator<[string, string]> {
  const lower = html.toLowerCase();
  let i = 0, n = 0;
  while (n < 2000) {
    const at = lower.indexOf("<a", i);
    if (at === -1) return;
    const gt = lower.indexOf(">", at);
    if (gt === -1 || gt - at > 2000) { i = at + 2; continue; }
    const ch = lower[at + 2];
    if (ch !== " " && ch !== "\n" && ch !== "\t") { i = at + 2; continue; }
    const href = html.slice(at, gt).match(/href\s*=\s*["']([^"']{1,1000})["']/i)?.[1];
    const close = lower.indexOf("</a", gt);
    const label = close === -1 ? "" : html.slice(gt + 1, Math.min(close, gt + 201));
    i = gt + 1; n++;
    if (href) yield [href, label];
  }
}

/** همهٔ بلاک‌های `<tag …>…</tag>` حذف می‌شوند (پیمایش خطی، بدون regex پرهزینه روی HTML بزرگ). بلاک بی‌پایان تا انتها بریده می‌شود. */
function removeBlocks(html: string, tags: string[]): string {
  let out = html;
  for (const tag of tags) {
    let lower = out.toLowerCase();
    let from = 0;
    const open = `<${tag}`, close = `</${tag}`;
    const pieces: string[] = [];
    for (let guard = 0; guard < 500; guard++) {
      const at = lower.indexOf(open, from);
      const next = at === -1 ? "" : lower[at + open.length];
      if (at === -1) { pieces.push(out.slice(from)); break; }
      if (next && !/[\s>/]/.test(next)) { pieces.push(out.slice(from, at + open.length)); from = at + open.length; continue; }
      pieces.push(out.slice(from, at));
      const end = lower.indexOf(close, at);
      if (end === -1) break;
      const gt = lower.indexOf(">", end);
      from = gt === -1 ? out.length : gt + 1;
    }
    out = pieces.join("");
    lower = "";
  }
  return out;
}

/** فقط محتوای اصلی صفحه: منو، سربرگ، فوتر، سایدبار و اسکریپت/استایل حذف می‌شوند تا لینک‌های فوتر و بلاگ‌رول شمرده نشوند. */
export function mainContentHtml(html: string): string {
  return removeBlocks(html, ["script", "style", "noscript", "nav", "footer", "header", "aside"]);
}

export interface HtmlLink { href: string; label: string; rel: string | null }
/** مثل htmlAnchors ولی با rel هر لینک. */
export function* htmlLinks(html: string): Generator<HtmlLink> {
  const lower = html.toLowerCase();
  let i = 0, n = 0;
  while (n < 2000) {
    const at = lower.indexOf("<a", i);
    if (at === -1) return;
    const gt = lower.indexOf(">", at);
    if (gt === -1 || gt - at > 2000) { i = at + 2; continue; }
    const ch = lower[at + 2];
    if (ch !== " " && ch !== "\n" && ch !== "\t") { i = at + 2; continue; }
    const tag = html.slice(at, gt);
    const href = tag.match(/href\s*=\s*["']([^"']{1,1000})["']/i)?.[1];
    const rel = tag.match(/rel\s*=\s*["']([^"']{0,100})["']/i)?.[1] ?? null;
    const close = lower.indexOf("</a", gt);
    const label = close === -1 ? "" : html.slice(gt + 1, Math.min(close, gt + 201));
    i = gt + 1; n++;
    if (href) yield { href, label, rel };
  }
}

/** عنوان صفحه و اولین تیتر (h1) برای تشخیص رپورتاژ. */
export function pageHeadings(html: string): { title: string | null; heading: string | null } {
  const grab = (re: RegExp) => html.slice(0, 200_000).match(re)?.[1]?.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300) || null;
  return { title: grab(/<title[^>]*>([\s\S]{0,400}?)<\/title>/i), heading: grab(/<h1[^>]*>([\s\S]{0,600}?)<\/h1>/i) };
}
