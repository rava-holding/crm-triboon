import { eq, inArray } from "drizzle-orm";
import {
  BROKEN_LINK_MANUAL_MIN_INTERVAL_MS,
  brokenLinkCacheFresh,
  brokenLinkResultPersistable,
  evaluateRobotsForCrawler,
  normalizeBrokenLinkDomain,
  parseRobotsTxt,
  payloadToBrokenLinkCheckField,
  type SeoBrokenLinkCheckField,
  type SeoBrokenLinkCheckPayload,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { seoBrokenLinkChecks } from "../db/schema";
import { safeFetch } from "../lib/safe-fetch";
import { readSetting } from "../routes/settings";
import { getCachedHomeHtml } from "./site";
import { runBrokenLinkCheck, runBrokenLinkCheckStandalone } from "./seo-broken-links-probe";

const lastManualAt = new Map<string, number>();

export function resetBrokenLinkCheckServiceState() {
  lastManualAt.clear();
}

type RobotsFetchStatus = "available" | "missing" | "fetch_failed";

async function loadRobots(domain: string, signal?: AbortSignal) {
  try {
    const res = await safeFetch(`https://${domain}/robots.txt`, { timeoutMs: 4000, maxBytes: 100_000, accept: "text/plain", maxRedirects: 2, signal });
    if (res.status === 404) return { text: "", classic: parseRobotsTxt(""), status: "missing" as RobotsFetchStatus };
    if (res.status < 200 || res.status >= 300) return { text: "", classic: parseRobotsTxt(""), status: "fetch_failed" as RobotsFetchStatus };
    return { text: res.text, classic: parseRobotsTxt(res.text), status: "available" as RobotsFetchStatus };
  } catch {
    return { text: "", classic: parseRobotsTxt(""), status: "fetch_failed" as RobotsFetchStatus };
  }
}

async function robotsEvalForHost(host: string, signal?: AbortSignal) {
  const bundle = await loadRobots(host, signal);
  if (bundle.status === "fetch_failed") return "failed" as const;
  return evaluateRobotsForCrawler(bundle.status === "available" ? bundle.text : "");
}

async function loadHomeHtml(domain: string, signal?: AbortSignal) {
  const cached = getCachedHomeHtml(domain);
  if (cached) return { ...cached, fromCache: true as const };
  const requestedUrl = `https://${domain}/`;
  try {
    const res = await safeFetch(requestedUrl, {
      timeoutMs: 8000,
      maxBytes: 1_500_000,
      accept: "text/html",
      maxRedirects: 3,
      signal,
    });
    return {
      url: res.url,
      html: res.text,
      status: res.status,
      fetchMs: 0,
      fromCache: false as const,
    };
  } catch {
    return null;
  }
}

async function loadStored(deps: AppDeps, domain: string): Promise<SeoBrokenLinkCheckPayload | null> {
  const [row] = await deps.db.select().from(seoBrokenLinkChecks).where(eq(seoBrokenLinkChecks.domain, domain)).limit(1);
  return (row?.payload as SeoBrokenLinkCheckPayload | undefined) ?? null;
}

async function saveStored(deps: AppDeps, domain: string, payload: SeoBrokenLinkCheckPayload) {
  await deps.db
    .insert(seoBrokenLinkChecks)
    .values({ domain, payload, checkedAt: new Date() })
    .onConflictDoUpdate({
      target: seoBrokenLinkChecks.domain,
      set: { payload, checkedAt: new Date() },
    });
}

export async function loadBrokenLinkCheckFields(deps: AppDeps, domains: string[]): Promise<Map<string, SeoBrokenLinkCheckField>> {
  const enabled = (await readSetting(deps.db, "seo.brokenLinkCheck")) === true;
  const out = new Map<string, SeoBrokenLinkCheckField>();
  if (!enabled || !domains.length) return out;
  const keys = [...new Set(domains.map((d) => normalizeBrokenLinkDomain(d)).filter((d): d is string => !!d))];
  if (!keys.length) return out;
  const rows = await deps.db.select().from(seoBrokenLinkChecks).where(inArray(seoBrokenLinkChecks.domain, keys));
  for (const row of rows) {
    const payload = row.payload as SeoBrokenLinkCheckPayload;
    const fresh = brokenLinkCacheFresh(payload.sampledAt);
    out.set(
      row.domain,
      payloadToBrokenLinkCheckField(payload, {
        fromCache: fresh,
        note: fresh ? "از کش (۷ روزه)" : "کش منقضی — برای به‌روزرسانی دکمهٔ بررسی را بزنید",
      }),
    );
  }
  return out;
}

export async function refreshBrokenLinkCheckForDomain(
  deps: AppDeps,
  rawDomain: string,
  opts: { refresh?: boolean } = {},
): Promise<SeoBrokenLinkCheckField> {
  const enabled = (await readSetting(deps.db, "seo.brokenLinkCheck")) === true;
  if (!enabled) return payloadToBrokenLinkCheckField(null, { note: "بررسی لینک خراب در تنظیمات خاموش است" });

  const domain = normalizeBrokenLinkDomain(rawDomain);
  if (!domain) return payloadToBrokenLinkCheckField(null, { note: "دامنهٔ نامعتبر" });

  const existing = await loadStored(deps, domain);
  if (!opts.refresh && existing && brokenLinkCacheFresh(existing.sampledAt)) {
    return payloadToBrokenLinkCheckField(existing, { fromCache: true, note: "از کش معتبر — درخواست خارجی انجام نشد" });
  }

  const now = Date.now();
  if (now - (lastManualAt.get(domain) ?? 0) < BROKEN_LINK_MANUAL_MIN_INTERVAL_MS) {
    if (existing) return payloadToBrokenLinkCheckField(existing, { fromCache: brokenLinkCacheFresh(existing.sampledAt), note: "حداکثر یک بار در دقیقه؛ دادهٔ قبلی حفظ شد" });
    return payloadToBrokenLinkCheckField(null, { note: "حداکثر یک بار در دقیقه برای هر دامنه" });
  }

  return runBrokenLinkCheckStandalone(domain, async () => {
    const prior = await loadStored(deps, domain);
    const robotsBundle = await loadRobots(domain);
    const robotsUnavailable = robotsBundle.status === "fetch_failed";
    const robotsEval = robotsBundle.status !== "fetch_failed"
      ? evaluateRobotsForCrawler(robotsBundle.status === "available" ? robotsBundle.text : "")
      : null;

    const signal = AbortSignal.timeout(12_000);
    const home = await loadHomeHtml(domain, signal);
    if (!home || home.status >= 400 || !home.html.trim()) {
      if (prior) return payloadToBrokenLinkCheckField(prior, { fromCache: true, note: "دریافت صفحهٔ اصلی ناموفق — گزارش قبلی حفظ شد" });
      return payloadToBrokenLinkCheckField(null, { note: "دریافت HTML صفحهٔ اصلی ناموفق بود" });
    }

    if (robotsEval && !robotsEval.pathAllowed(new URL(home.url).pathname || "/")) {
      return payloadToBrokenLinkCheckField(null, { note: "مسیر صفحهٔ اصلی در robots برای خزندهٔ تریبون مسدود است" });
    }

    const field = await runBrokenLinkCheck({
      domain,
      pageUrl: home.url,
      html: home.html,
      robotsUnavailable,
      robotsEval,
      loadRobotsForHost: (h) => robotsEvalForHost(h, signal),
      signal,
    });

    const payload = field.value;
    if (payload && brokenLinkResultPersistable(payload.probes)) {
      await saveStored(deps, domain, payload);
      lastManualAt.set(domain, Date.now());
      return payloadToBrokenLinkCheckField(payload, { note: field.note });
    }
    if (prior) {
      return payloadToBrokenLinkCheckField(prior, {
        fromCache: brokenLinkCacheFresh(prior.sampledAt),
        note: "فقط پاسخ موقت/نامشخص — گزارش قبلی حفظ شد",
      });
    }
    return field;
  });
}