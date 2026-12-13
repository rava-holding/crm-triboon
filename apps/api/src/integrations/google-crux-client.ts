const CRUX_RECORD_URL = "https://chromeuxreport.googleapis.com/v1/records:queryRecord";

export type CruxFieldMetrics = {
  largestContentfulPaint?: number | null;
  cumulativeLayoutShift?: number | null;
  interactionToNextPaint?: number | null;
};

export async function fetchCruxRecord(
  apiKey: string,
  origin: string,
  signal?: AbortSignal,
): Promise<
  | { ok: true; metrics: CruxFieldMetrics; hasData: true }
  | { ok: true; hasData: false }
  | { ok: false; httpStatus: number | null; reason: string; transient: boolean }
> {
  try {
    const res = await fetch(`${CRUX_RECORD_URL}?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        origin: origin.startsWith("http") ? origin : `https://${origin}`,
        formFactor: "PHONE",
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25_000)]) : AbortSignal.timeout(25_000),
    });
    if (res.status === 404) return { ok: true, hasData: false };
    if (res.status === 403 || res.status === 401) {
      return { ok: false, httpStatus: res.status, reason: "کلید CrUX پذیرفته نشد", transient: false };
    }
    if (res.status === 429) return { ok: false, httpStatus: 429, reason: "محدودیت نرخ CrUX", transient: true };
    if (!res.ok) return { ok: false, httpStatus: res.status, reason: `CrUX HTTP ${res.status}`, transient: res.status >= 500 };
    const json = (await res.json()) as { record?: { metrics?: Record<string, { percentiles?: { p75?: unknown } }> } };
    const m = json.record?.metrics;
    if (!m) return { ok: true, hasData: false };
    const p75 = (k: string) => {
      const v = m[k]?.percentiles?.p75;
      return typeof v === "number" ? v : typeof v === "string" ? Number(v) || null : null;
    };
    return {
      ok: true,
      hasData: true,
      metrics: {
        largestContentfulPaint: p75("largest_contentful_paint"),
        cumulativeLayoutShift: p75("cumulative_layout_shift"),
        interactionToNextPaint: p75("interaction_to_next_paint"),
      },
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, httpStatus: null, reason: msg, transient: /timeout|abort|network/i.test(msg) };
  }
}