/** HTML ثابت برای تست isolation — بدون شبکه */
export const SEO_INSIGHTS_ISOLATION_HTML = `<!DOCTYPE html>
<html lang="fa"><head>
<title>Test Shop</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="canonical" href="https://z.ir/">
</head><body>
<h1>Test</h1>
<p>نمونه فروشگاه برای تحلیل بدون HTTP واقعی</p>
<a href="/about">درباره</a>
</body></html>`;

export const SEO_INSIGHTS_ISOLATION_HOME = {
  url: "https://z.ir/",
  html: SEO_INSIGHTS_ISOLATION_HTML,
  status: 200,
  fetchMs: 3,
} as const;

/** DB حداقلی برای analyzeSeoInsights در تست isolation */
export function seoInsightsIsolationDeps() {
  return {
    db: {
      select: () => ({
        from: () => ({
          where: () => ({ limit: async () => [] }),
        }),
      }),
      insert: () => ({
        values: () => ({ onConflictDoUpdate: async () => {} }),
      }),
    },
  } as never;
}