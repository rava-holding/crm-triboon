const PSI_URL = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";

export type PsiLabScores = {
  performance: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
};

export async function fetchPageSpeedInsights(
  apiKey: string,
  url: string,
  signal?: AbortSignal,
): Promise<{ ok: true; scores: PsiLabScores } | { ok: false; httpStatus: number | null; reason: string; transient: boolean }> {
  const u = new URL(PSI_URL);
  u.searchParams.set("url", url);
  u.searchParams.set("key", apiKey);
  u.searchParams.set("category", "PERFORMANCE");
  u.searchParams.append("category", "ACCESSIBILITY");
  u.searchParams.append("category", "BEST_PRACTICES");
  u.searchParams.append("category", "SEO");
  try {
    const res = await fetch(u, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45_000)]) : AbortSignal.timeout(45_000) });
    if (res.status === 403 || res.status === 401) {
      return { ok: false, httpStatus: res.status, reason: "کلید PageSpeed پذیرفته نشد", transient: false };
    }
    if (res.status === 429) return { ok: false, httpStatus: 429, reason: "محدودیت نرخ PageSpeed", transient: true };
    if (!res.ok) return { ok: false, httpStatus: res.status, reason: `PSI HTTP ${res.status}`, transient: res.status >= 500 };
    const json = (await res.json()) as { lighthouseResult?: { categories?: Record<string, { score?: number }> } };
    const cats = json.lighthouseResult?.categories ?? {};
    const to100 = (k: string) => {
      const s = cats[k]?.score;
      return typeof s === "number" ? Math.round(s * 100) : null;
    };
    return {
      ok: true,
      scores: {
        performance: to100("performance"),
        accessibility: to100("accessibility"),
        bestPractices: to100("best-practices"),
        seo: to100("seo"),
      },
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, httpStatus: null, reason: msg, transient: /timeout|abort|network/i.test(msg) };
  }
}