import { normalizeDomain } from "@triboon/shared";
import type { Citation } from "../ai/llm";

/** استنادهای مدل: فقط مواردی که URL معتبر دارند (جلوگیری از crash روی ساختار ناقص). */
export function normalizeCitations(raw: Citation[]): Citation[] {
  const out: Citation[] = [];
  const seen = new Set<string>();
  for (const c of raw) {
    if (!c || typeof c.url !== "string") continue;
    const url = c.url.trim();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const key = url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ url, ...(typeof c.title === "string" && c.title.trim() ? { title: c.title.trim().slice(0, 200) } : {}) });
  }
  return out;
}

const hostOf = (url: string) => { try { return normalizeDomain(new URL(url).href) ?? null; } catch { return null; } };

/** شواهد متنی برای لاگ/کاندید؛ بدون crash اگر استنادی نباشد. */
export function evidenceForDomain(citations: Citation[], domain: string, reason: string): string {
  const pick = citations.find((c) => hostOf(c.url) === domain) ?? citations[0];
  const url = pick?.url?.trim();
  return [reason, url].filter((x): x is string => !!x && x.length > 0).join(" · ");
}