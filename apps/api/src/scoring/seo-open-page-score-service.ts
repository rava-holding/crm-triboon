import { eq, inArray } from "drizzle-orm";
import type { AppDeps } from "../context";
import { seoOpenPageScore } from "../db/schema";
import { fetchOpsHistory, fetchOpsLinks, fetchOpsRank, type OpsFetchLike } from "../integrations/open-page-score-client";
import {
  openPageScoreRateLimitCheck,
  recordOpenPageScore429,
  recordOpenPageScoreRequest,
} from "../integrations/open-page-score-rate-limit";
import { readSetting } from "../routes/settings";
import { loadSeoToolRegistry } from "../seo-tools/load-registry";
import { isToolEnabled } from "@triboon/shared";
import {
  buildOpsNotFoundPayload,
  buildOpsPayloadFromApi,
  normalizeOpsQueryDomain,
  opsCacheFresh,
  payloadToOpenPageScoreField,
  shouldRunStandaloneOpsRefresh,
  type SeoOpenPageScoreField,
  type SeoOpenPageScorePayload,
  OPS_MANUAL_MIN_INTERVAL_MS,
} from "@triboon/shared";

const inflight = new Map<string, Promise<SeoOpenPageScoreField>>();
const lastManualAt = new Map<string, number>();

export function resetOpenPageScoreServiceState() {
  inflight.clear();
  lastManualAt.clear();
}

async function loadStored(deps: AppDeps, domain: string): Promise<SeoOpenPageScorePayload | null> {
  const [row] = await deps.db.select().from(seoOpenPageScore).where(eq(seoOpenPageScore.domain, domain)).limit(1);
  return (row?.payload as SeoOpenPageScorePayload | undefined) ?? null;
}

async function saveStored(deps: AppDeps, domain: string, payload: SeoOpenPageScorePayload) {
  await deps.db
    .insert(seoOpenPageScore)
    .values({ domain, payload, checkedAt: new Date() })
    .onConflictDoUpdate({
      target: seoOpenPageScore.domain,
      set: { payload, checkedAt: new Date() },
    });
}

/** ذخیرهٔ payload از مسیر bulk — یک منبع با opsProfileScore */
export async function persistOpsPayload(deps: AppDeps, domain: string, payload: SeoOpenPageScorePayload) {
  const key = normalizeOpsQueryDomain(domain);
  if (!key) return;
  await saveStored(deps, key, payload);
}

export async function opsEnabled(deps: AppDeps): Promise<boolean> {
  const reg = await loadSeoToolRegistry(deps);
  if (reg.customized) return isToolEnabled(reg, "openpagescore");
  return (await readSetting(deps.db, "seo.openPageScoreEnabled")) === true;
}

export async function loadOpenPageScoreFields(deps: AppDeps, domains: string[]): Promise<Map<string, SeoOpenPageScoreField>> {
  const enabled = await opsEnabled(deps);
  const out = new Map<string, SeoOpenPageScoreField>();
  if (!enabled || !domains.length) return out;
  const keys = [...new Set(domains.map((d) => normalizeOpsQueryDomain(d)).filter((d): d is string => !!d))];
  if (!keys.length) return out;
  const rows = await deps.db.select().from(seoOpenPageScore).where(inArray(seoOpenPageScore.domain, keys));
  for (const row of rows) {
    const payload = row.payload as SeoOpenPageScorePayload;
    const fresh = opsCacheFresh(payload.fetchedAt, payload.status);
    out.set(row.domain, payloadToOpenPageScoreField(payload, { fromCache: fresh, note: fresh ? "از کش (۳۰ روزه برای دادهٔ معتبر)" : "کش منقضی — برای به‌روزرسانی دکمهٔ تحلیل تکمیلی" }));
  }
  return out;
}

export async function refreshOpenPageScoreForDomain(
  deps: AppDeps,
  rawDomain: string,
  opts: { refresh?: boolean; fetchImpl?: OpsFetchLike } = {},
): Promise<SeoOpenPageScoreField> {
  const enabled = await opsEnabled(deps);
  if (!enabled) return payloadToOpenPageScoreField(null, { note: "ابزار OpenPageScore در مرکز سئو خاموش است" });

  const domain = normalizeOpsQueryDomain(rawDomain);
  if (!domain) return payloadToOpenPageScoreField(null, { note: "دامنهٔ نامعتبر" });

  const existing = await loadStored(deps, domain);
  if (!opts.refresh && existing && opsCacheFresh(existing.fetchedAt, existing.status)) {
    return payloadToOpenPageScoreField(existing, { fromCache: true, note: "از کش معتبر — درخواست خارجی انجام نشد" });
  }

  const now = Date.now();
  if (now - (lastManualAt.get(domain) ?? 0) < OPS_MANUAL_MIN_INTERVAL_MS) {
    if (existing) return payloadToOpenPageScoreField(existing, { fromCache: true, note: "حداکثر یک بار در دقیقه برای هر دامنه؛ دادهٔ قبلی حفظ شد" });
    return payloadToOpenPageScoreField(null, { note: "حداکثر یک بار در دقیقه برای هر دامنه" });
  }

  const running = inflight.get(domain);
  if (running) return running;

  const job = (async () => {
    const prior = await loadStored(deps, domain);
    const fetchImpl = opts.fetchImpl ?? fetch;
    const fetchedAt = new Date().toISOString();
    const takeSlot = () => {
      const slot = openPageScoreRateLimitCheck();
      if (!slot.allowed) return slot;
      recordOpenPageScoreRequest();
      return slot;
    };
    const first = takeSlot();
    if (!first.allowed) {
      if (prior) return payloadToOpenPageScoreField(prior, { fromCache: true, note: `محدودیت نرخ provider — ${first.retryAfterSec} ثانیه صبر کنید` });
      return payloadToOpenPageScoreField(null, { note: `محدودیت نرخ provider — ${first.retryAfterSec} ثانیه` });
    }

    const rankRes = await fetchOpsRank(domain, fetchImpl);
    if (!rankRes.ok) {
      if (rankRes.retryAfterSec) recordOpenPageScore429(rankRes.retryAfterSec);
      if (rankRes.transient && prior) return payloadToOpenPageScoreField(prior, { note: `${rankRes.reason} — دادهٔ قبلی حفظ شد` });
      return payloadToOpenPageScoreField(null, { note: rankRes.reason });
    }
    if (rankRes.kind === "not_found") {
      const nf = buildOpsNotFoundPayload(domain, fetchedAt);
      await saveStored(deps, domain, nf);
      lastManualAt.set(domain, Date.now());
      return payloadToOpenPageScoreField(nf);
    }

    const linksSlot = takeSlot();
    if (!linksSlot.allowed) {
      if (prior) return payloadToOpenPageScoreField(prior, { fromCache: true, note: `محدودیت نرخ provider — ${linksSlot.retryAfterSec} ثانیه صبر کنید` });
      return payloadToOpenPageScoreField(null, { note: `محدودیت نرخ provider قبل از links — ${linksSlot.retryAfterSec} ثانیه` });
    }
    const linksRes = await fetchOpsLinks(domain, fetchImpl);
    if (!linksRes.ok) {
      if (linksRes.retryAfterSec) recordOpenPageScore429(linksRes.retryAfterSec);
      if (linksRes.transient && prior) return payloadToOpenPageScoreField(prior, { note: `${linksRes.reason} — دادهٔ قبلی حفظ شد` });
      return payloadToOpenPageScoreField(null, { note: linksRes.reason });
    }

    const histSlot = takeSlot();
    if (!histSlot.allowed) {
      if (prior) return payloadToOpenPageScoreField(prior, { fromCache: true, note: `محدودیت نرخ provider — ${histSlot.retryAfterSec} ثانیه صبر کنید` });
      return payloadToOpenPageScoreField(null, { note: `محدودیت نرخ provider قبل از history — ${histSlot.retryAfterSec} ثانیه` });
    }
    const histRes = await fetchOpsHistory(domain, fetchImpl);
    if (!histRes.ok) {
      if (histRes.retryAfterSec) recordOpenPageScore429(histRes.retryAfterSec);
      if (histRes.transient && prior) return payloadToOpenPageScoreField(prior, { note: `${histRes.reason} — دادهٔ قبلی حفظ شد` });
      return payloadToOpenPageScoreField(null, { note: histRes.reason });
    }

    const payload = buildOpsPayloadFromApi({
      queryDomain: domain,
      fetchedAt,
      rank: rankRes.data,
      links: linksRes.data,
      history: histRes.data,
    });
    await saveStored(deps, domain, payload);
    lastManualAt.set(domain, Date.now());
    return payloadToOpenPageScoreField(payload);
  })().finally(() => inflight.delete(domain));

  inflight.set(domain, job);
  return job;
}

export { shouldRunStandaloneOpsRefresh };