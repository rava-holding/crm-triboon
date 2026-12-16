import type { OnPageIndexability } from "./onpage-providers";

function robotsMetaContent(html: string): string | null {
  const chunk = html.slice(0, 120_000);
  const m =
    chunk.match(/<meta[^>]+name\s*=\s*["']robots["'][^>]*content\s*=\s*["']([^"']+)["']/i)
    ?? chunk.match(/<meta[^>]+content\s*=\s*["']([^"']+)["'][^>]*name\s*=\s*["']robots["']/i);
  return m?.[1]?.trim().toLowerCase() ?? null;
}

/** Indexability از HTML ایستا — بدون شبکه */
export function parseIndexabilityFromHtml(html: string): OnPageIndexability {
  const content = robotsMetaContent(html);
  if (!content) {
    return {
      metaNoindex: null,
      metaNofollow: null,
      likelyIndexable: null,
      note: "برچسب meta robots در HTML دیده نشد (نه به‌معنای index بودن قطعی)",
    };
  }
  const noindex = /\bnoindex\b/.test(content);
  const nofollow = /\bnofollow\b/.test(content);
  return {
    metaNoindex: noindex,
    metaNofollow: nofollow,
    likelyIndexable: noindex ? false : true,
    note: noindex ? "meta robots شامل noindex است" : "meta robots مانع index مستقیم دیده نشد",
  };
}