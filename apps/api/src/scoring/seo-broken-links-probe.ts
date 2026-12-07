import {
  BROKEN_LINK_BUDGET_MS,
  BROKEN_LINK_CONCURRENCY,
  BROKEN_LINK_MAX_BYTES,
  BROKEN_LINK_MAX_PER_DOMAIN,
  BROKEN_LINK_MAX_HTTP_OPS,
  buildBrokenLinkCheckField,
  classifyBrokenLinkHttp,
  pickBrokenLinkCandidates,
  sanitizeBrokenLinkProbeUrl,
  type BrokenLinkProbe,
  type SeoBrokenLinkCheckField,
  evaluateRobotsForCrawler,
} from "@triboon/shared";
import { safeFetch, UnsafeUrlError } from "../lib/safe-fetch";

type TriboonRobotsEvaluation = ReturnType<typeof evaluateRobotsForCrawler>;

type RobotsSlot = TriboonRobotsEvaluation | null | "failed";

export type RobotsHostLoader = (host: string) => Promise<RobotsSlot>;

export function createRedirectFollowGuard(loader: RobotsHostLoader): (nextUrl: URL, fromUrl: URL) => Promise<boolean> {
  const cache = new Map<string, RobotsSlot>();
  const load = async (host: string) => {
    const h = host.replace(/^www\./, "").toLowerCase();
    if (cache.has(h)) return cache.get(h)!;
    const v = await loader(h);
    cache.set(h, v);
    return v;
  };
  return async (nextUrl, _fromUrl) => {
    let host = "";
    try { host = nextUrl.hostname.replace(/^www\./, "").toLowerCase(); } catch { return false; }
    const eval_ = await load(host);
    if (eval_ === "failed") return false;
    if (!eval_) return true;
    try {
      return eval_.pathAllowed(nextUrl.pathname);
    } catch {
      return false;
    }
  };
}

function createHttpOpBudget(max = BROKEN_LINK_MAX_HTTP_OPS) {
  let used = 0;
  return {
    take: () => {
      if (used >= max) return false;
      used++;
      return true;
    },
  };
}

async function probeOneLink(
  url: string,
  guard: (nextUrl: URL, fromUrl: URL) => Promise<boolean>,
  signal?: AbortSignal,
  httpBudget?: ReturnType<typeof createHttpOpBudget>,
): Promise<BrokenLinkProbe> {
  const observedAt = new Date().toISOString();
  const base = { url: sanitizeBrokenLinkProbeUrl(url), observedAt };
  let followedRedirect = false;
  let redirectStopped = false;
  try {
    const res = await safeFetch(url, {
      timeoutMs: 4_000,
      maxBytes: BROKEN_LINK_MAX_BYTES,
      accept: "text/html,application/xhtml+xml;q=0.8,*/*;q=0.5",
      maxRedirects: 3,
      signal,
      beforeFollowRedirect: async (next, from) => {
        followedRedirect = true;
        const ok = await guard(next, from);
        if (!ok) redirectStopped = true;
        return ok;
      },
      beforeHttpAttempt: httpBudget ? () => httpBudget.take() : undefined,
    });
    const outcome = classifyBrokenLinkHttp({
      status: res.status,
      followedRedirect,
      redirectStopped,
      unsafeUrl: false,
      robotsBlocked: redirectStopped,
      timedOut: false,
      networkError: false,
    });
    return { ...base, outcome, httpStatus: res.status || null, note: outcome === "broken" ? "پاسخ قطعی ۴۰۴/۴۱۰" : undefined };
  } catch (e) {
    const unsafe = e instanceof UnsafeUrlError;
    const timedOut = e instanceof Error && /timeout|aborted|سقف درخواست/i.test(e.message);
    const outcome = classifyBrokenLinkHttp({
      status: 0,
      followedRedirect,
      redirectStopped,
      unsafeUrl: unsafe,
      robotsBlocked: redirectStopped,
      timedOut,
      networkError: !unsafe,
    });
    return { ...base, outcome, httpStatus: null, note: unsafe ? "آدرس ناامن/داخلی" : timedOut ? "timeout" : "خطای شبکه" };
  }
}

async function mapPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>, signal?: AbortSignal): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (i < items.length) {
      if (signal?.aborted) break;
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function runBrokenLinkCheck(input: {
  domain: string;
  pageUrl: string;
  html: string;
  robotsUnavailable: boolean;
  robotsEval: TriboonRobotsEvaluation | null;
  loadRobotsForHost: RobotsHostLoader;
  signal?: AbortSignal;
}): Promise<SeoBrokenLinkCheckField> {
  if (input.robotsUnavailable) {
    return { value: null, kind: "unavailable", note: "robots.txt در دسترس نبود؛ بررسی لینک انجام نشد" };
  }
  const budget = AbortSignal.timeout(BROKEN_LINK_BUDGET_MS);
  const sig = input.signal ? AbortSignal.any([input.signal, budget]) : budget;

  const guard = createRedirectFollowGuard(async (host) => {
    if (input.robotsEval && host === input.domain.replace(/^www\./, "").toLowerCase()) return input.robotsEval;
    return input.loadRobotsForHost(host);
  });

  const candidates = pickBrokenLinkCandidates(input.html, input.pageUrl, input.domain, BROKEN_LINK_MAX_PER_DOMAIN);
  const allowed: string[] = [];
  for (const u of candidates) {
    if (sig.aborted) break;
    try {
      const path = new URL(u).pathname;
      const host = new URL(u).hostname.replace(/^www\./, "").toLowerCase();
      const ev = host === input.domain.replace(/^www\./, "").toLowerCase()
        ? input.robotsEval
        : await input.loadRobotsForHost(host);
      if (ev === "failed") continue;
      if (ev && !ev.pathAllowed(path)) continue;
      allowed.push(u);
    } catch { /* رد */ }
  }

  if (!allowed.length) {
    return buildBrokenLinkCheckField([]);
  }

  const httpBudget = createHttpOpBudget();
  const probes = await mapPool(
    allowed,
    BROKEN_LINK_CONCURRENCY,
    (u) => probeOneLink(u, guard, sig, httpBudget),
    sig,
  );
  return buildBrokenLinkCheckField(probes.filter(Boolean));
}

/** مسیر مستقل آینده — dedupe + rate limit ساده per domain (بدون اتصال به کشف) */
export const BROKEN_LINK_STANDALONE_MIN_INTERVAL_MS = 60_000;
const standaloneLastAt = new Map<string, number>();
const standaloneInflight = new Map<string, Promise<SeoBrokenLinkCheckField>>();

export function resetBrokenLinkStandaloneGuards() {
  standaloneLastAt.clear();
  standaloneInflight.clear();
}

export async function runBrokenLinkCheckStandalone(
  domain: string,
  run: () => Promise<SeoBrokenLinkCheckField>,
): Promise<SeoBrokenLinkCheckField> {
  const key = domain.replace(/^www\./, "").toLowerCase();
  const now = Date.now();
  if (now - (standaloneLastAt.get(key) ?? 0) < BROKEN_LINK_STANDALONE_MIN_INTERVAL_MS) {
    return { value: null, kind: "unavailable", note: "حداکثر یک بار در دقیقه برای هر دامنه (مسیر دستی)" };
  }
  const existing = standaloneInflight.get(key);
  if (existing) return existing;
  const job = run().finally(() => {
    standaloneInflight.delete(key);
    standaloneLastAt.set(key, Date.now());
  });
  standaloneInflight.set(key, job);
  return job;
}