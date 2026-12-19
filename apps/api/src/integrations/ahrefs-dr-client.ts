const AHREFS_DR_FREE_URL = "https://api.ahrefs.com/v3/public/domain-rating-free";

export type AhrefsDrBatchResult =
  | { ok: true; ratings: Map<string, number | null>; licenseUrl?: string }
  | { ok: false; httpStatus: number | null; reason: string; transient: boolean };

export async function fetchAhrefsDomainRatings(
  apiKey: string,
  targets: string[],
  version: "dr3" | "dr4" = "dr3",
  signal?: AbortSignal,
): Promise<AhrefsDrBatchResult> {
  const list = [...new Set(targets.map((t) => t.toLowerCase().replace(/^www\./, "")))].filter(Boolean).slice(0, 1000);
  if (!list.length) return { ok: true, ratings: new Map() };
  try {
    const res = await fetch(AHREFS_DR_FREE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ targets: list, version }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25_000)]) : AbortSignal.timeout(25_000),
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, httpStatus: res.status, reason: "کلید Ahrefs پذیرفته نشد", transient: false };
    }
    if (res.status === 429) return { ok: false, httpStatus: 429, reason: "محدودیت نرخ Ahrefs", transient: true };
    if (!res.ok) return { ok: false, httpStatus: res.status, reason: `Ahrefs HTTP ${res.status}`, transient: res.status >= 500 };
    const json = (await res.json()) as {
      domain_rating?: { license?: string; targets?: { target: string; domain_rating: number }[] };
    };
    const ratings = new Map<string, number | null>();
    for (const row of json.domain_rating?.targets ?? []) {
      const key = row.target.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
      if (!list.includes(key)) continue;
      ratings.set(key, Number.isFinite(row.domain_rating) && row.domain_rating >= 0 && row.domain_rating <= 100 ? row.domain_rating : null);
    }
    return { ok: true, ratings, licenseUrl: json.domain_rating?.license };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, httpStatus: null, reason: msg, transient: /timeout|abort|network|fetch failed|econnreset/i.test(msg) };
  }
}

export async function testAhrefsConnection(apiKey: string, signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
  const r = await fetchAhrefsDomainRatings(apiKey, ["example.com"], "dr3", signal);
  if (r.ok) return r.ratings.get("example.com") != null
    ? { ok: true, message: "اتصال Ahrefs DR برقرار است" }
    : { ok: false, message: "امتیاز دامنه در پاسخ Ahrefs موجود نیست" };
  return { ok: false, message: r.reason };
}