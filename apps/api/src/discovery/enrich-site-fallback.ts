import { and, desc, eq, inArray } from "drizzle-orm";
import type { AppDeps } from "../context";
import { discoveryCandidates, siteTexts } from "../db/schema";
const MIN_FALLBACK_LEN = 50;

/** آدرس‌های صفحهٔ اصلی برای دور زدن اختلاف www/http و خطای موقت TLS. */
export function buildHomeFetchUrls(domain: string): string[] {
  const raw = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const bare = raw.replace(/^www\./, "");
  const hosts = raw.startsWith("www.") ? [raw, bare] : [bare, `www.${bare}`];
  const out: string[] = [];
  for (const h of [...new Set(hosts)]) {
    out.push(`https://${h}/`);
    out.push(`http://${h}/`);
  }
  return out;
}

export async function loadSiteTextFallback(deps: AppDeps, domain: string, requestId?: number): Promise<string | null> {
  const map = await loadSiteTextFallbacks(deps, [domain], requestId);
  const t = map.get(domain);
  return t && t.length >= MIN_FALLBACK_LEN ? t : null;
}

/** یک بار برای چند دامنه — site_texts سپس facts کاندید (اولویت با requestId). */
export async function loadSiteTextFallbacks(deps: AppDeps, domains: string[], requestId?: number): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const uniq = [...new Set(domains.map((d) => d.trim().toLowerCase()).filter(Boolean))];
  if (!uniq.length) return out;

  const dbRows = await deps.db.select({ domain: siteTexts.domain, text: siteTexts.text }).from(siteTexts).where(inArray(siteTexts.domain, uniq));
  for (const r of dbRows) {
    const t = r.text?.trim();
    if (t && t.length >= MIN_FALLBACK_LEN) out.set(r.domain, t);
  }

  const missing = uniq.filter((d) => !out.has(d));
  if (!missing.length) return out;

  const loadFromCandidates = async (reqId?: number) => {
    const where = reqId
      ? and(inArray(discoveryCandidates.domain, missing), eq(discoveryCandidates.requestId, reqId))
      : inArray(discoveryCandidates.domain, missing);
    const rows = await deps.db
      .select({ domain: discoveryCandidates.domain, facts: discoveryCandidates.facts })
      .from(discoveryCandidates)
      .where(where)
      .orderBy(desc(discoveryCandidates.id));
    for (const r of rows) {
      if (out.has(r.domain)) continue;
      const t = (r.facts as { siteText?: string } | null)?.siteText?.trim();
      if (t && t.length >= MIN_FALLBACK_LEN) out.set(r.domain, t);
    }
  };

  if (requestId) await loadFromCandidates(requestId);
  const still = missing.filter((d) => !out.has(d));
  if (still.length) {
    const rows = await deps.db
      .select({ domain: discoveryCandidates.domain, facts: discoveryCandidates.facts })
      .from(discoveryCandidates)
      .where(inArray(discoveryCandidates.domain, still))
      .orderBy(desc(discoveryCandidates.id));
    for (const r of rows) {
      if (out.has(r.domain)) continue;
      const t = (r.facts as { siteText?: string } | null)?.siteText?.trim();
      if (t && t.length >= MIN_FALLBACK_LEN) out.set(r.domain, t);
    }
  }
  return out;
}