/* جست‌وجوی تطبیقی Off-page — برنامه‌ریزی و توقف بدون شبکه */

import { faNum } from "./format";
import type { SeoFacts } from "./scoring";

export interface OffpageSearchBudget {
  maxQueries: number;
  queriesUsed: number;
  minYieldPerQuery: number;
}

export interface OffpageAdaptiveState {
  seenResultUrls: Set<string>;
  seenHosts: Set<string>;
  lastQueryYield: number;
  consecutiveLowYield: number;
}

const MAX_QUERY_LEN = 180;

function clipQuery(q: string): string {
  return q.replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LEN);
}

function excludeSite(domain: string): string {
  return `-site:${domain}`;
}

function searchBrand(domain: string, brand: string) {
  const clean = brand.normalize("NFKC").replace(/["'«»]/g, "").trim()
    .replace(/^فروشگاه\s+(?:(?:اینترنتی|آنلاین)\s+)?/u, "")
    .split(/\s*[،|–—:]\s*|\s+-\s+/)[0]!.trim();
  if (clean.length < 2 || clean.length > 42 || clean.toLowerCase() === domain.toLowerCase() ||
      /[./@]|نامشخص|قیمت|خرید|صفحه اصلی/u.test(clean)) return "";
  return '"' + clean + '"';
}

/** برچسب برند بدون گیومه دور دامنه (Serper از قالب `"example.com"` خطای ۴۰۰ می‌دهد). */
export function planInitialOffpageQueries(domain: string, brand: string): string[] {
  const token = searchBrand(domain, brand) || domain.split(".")[0];
  const ex = excludeSite(domain);
  const out = [
    clipQuery(`${domain} ${ex}`),
    clipQuery(`${domain} رپورتاژ ${ex}`),
    clipQuery(`${token} رپورتاژ آگهی ${ex}`),
  ];
  return [...new Set(out)];
}

/** سقف جست‌وجو و صفحه: کشف معمولی سبک می‌ماند؛ به‌روزرسانی شواهد (deep) تا ۱۰ پرسش. */
export function offpageScanLimits(deep: boolean): { maxPages: number; maxSamples: number; extraQueries: number } {
  return deep
    ? { maxPages: 24, maxSamples: 24, extraQueries: 7 }
    : { maxPages: 12, maxSamples: 12, extraQueries: 4 };
}

export function planSupplementalOffpageQueries(domain: string, brand: string, activityHint?: string, limit = 4): string[] {
  const name = searchBrand(domain, brand);
  const act = (activityHint ?? "").replace(/[^\p{L}\p{N}‌ ]/gu, " ").trim().slice(0, 40);
  const ex = excludeSite(domain);
  const token = name || domain;
  const out: string[] = [];
  if (name) out.push(clipQuery(`${name} ${domain} ${ex}`));
  if (act) out.push(clipQuery(`${token} ${act} ${ex}`));
  out.push(
    clipQuery(`${token} inurl:reportage ${ex}`),
    clipQuery(`${token} معرفی ${ex}`),
    clipQuery(`${domain} محتوای حمایت شده ${ex}`),
    clipQuery(`${domain} inurl:pr ${ex}`),
    clipQuery(`${token} خبرگزاری ${ex}`),
    clipQuery(`${domain} اسپانسر ${ex}`),
    clipQuery(`${domain} بک‌لینک ${ex}`),
  );
  const cap = Number.isFinite(limit) ? Math.max(1, Math.min(8, limit)) : 4;
  return [...new Set(out)].slice(0, cap);
}

export function createOffpageAdaptiveState(): OffpageAdaptiveState {
  return { seenResultUrls: new Set(), seenHosts: new Set(), lastQueryYield: 0, consecutiveLowYield: 0 };
}

export function recordOffpageHits(
  state: OffpageAdaptiveState,
  hits: { link: string }[],
): number {
  let novel = 0;
  for (const h of hits) {
    const key = h.link.trim().toLowerCase();
    if (!key || state.seenResultUrls.has(key)) continue;
    state.seenResultUrls.add(key);
    novel++;
    try {
      const host = new URL(h.link).hostname.replace(/^www\./, "").toLowerCase();
      if (host) state.seenHosts.add(host);
    } catch { /* skip */ }
  }
  state.lastQueryYield = novel;
  if (novel < 2) state.consecutiveLowYield++;
  else state.consecutiveLowYield = 0;
  return novel;
}

export function shouldStopAdaptiveOffpage(
  budget: OffpageSearchBudget,
  state: OffpageAdaptiveState,
  evidenceHosts: number,
): boolean {
  if (budget.queriesUsed >= budget.maxQueries) return true;
  if (state.consecutiveLowYield >= 2 && evidenceHosts >= 1) return true;
  if (state.consecutiveLowYield >= 3) return true;
  return false;
}

export function nextAdaptiveQuery(
  _domain: string,
  _brand: string,
  supplemental: string[],
  used: Set<string>,
): string | null {
  for (const q of supplemental) {
    if (!used.has(q)) return q;
  }
  return null;
}

export interface OffpageEvidenceBuckets {
  verifiedBacklinks: NonNullable<SeoFacts["samples"]>;
  probableReportage: NonNullable<SeoFacts["samples"]>;
  brandMentionsInferred: string[];
}

function compactFa(value: string): string {
  return value.toLowerCase().replace(/[\s\u200c._-]/g, "").replace(/ي/g, "ی").replace(/ك/g, "ک");
}

/** آیا عنوان یا میزبان واقعاً دربارهٔ همین برند است، نه یک صفحهٔ رپورتاژ عمومی؟ */
export function offpageNoteMatchesBrand(text: string, domain: string, brand?: string | null): boolean {
  const hay = compactFa(text);
  const stem = domain.split(".")[0]?.replace(/^www/, "") ?? "";
  const keys = new Set<string>();
  if (stem.length >= 4) keys.add(compactFa(stem));
  const name = (brand ?? "").trim();
  if (name) {
    keys.add(compactFa(name));
    const parts = name.split(/\s+/).filter((p) => p.length >= 3);
    if (parts.length >= 2) keys.add(compactFa(parts.slice(-2).join(" ")));
  }
  for (const key of keys) {
    if (key.length >= 4 && hay.includes(key)) return true;
  }
  return false;
}

export interface OffpageSalesBrief {
  summary: string;
  mentions: { host: string; title: string }[];
  unrelated: string[];
  unread: string[];
}

/** گزارش فروش از شواهد همین اسکن: لینک تأییدشده، معرفی بدون لینک، نتیجهٔ نامرتبط. */
export function offpageSalesBrief(input: {
  domain: string;
  brand?: string | null;
  samples?: { host: string; type?: string; activity?: string }[] | null;
  insufficientCoverage?: boolean;
  inferredNotes?: string[] | null;
}): OffpageSalesBrief {
  const samples = input.samples ?? [];
  const mentions: { host: string; title: string }[] = [];
  const unrelated: string[] = [];
  const unread: string[] = [];
  for (const note of input.inferredNotes ?? []) {
    const fail = note.match(/^(?:خواندن صفحهٔ|صفحهٔ) (\S+)/);
    if (fail || /ناموفق بود|پاسخ \d+/.test(note)) {
      unread.push(note);
      continue;
    }
    const hit = note.match(/در (\S+) لینک به دامنه[\s\S]*عنوان جست‌وجو: ([^)]+)/);
    const host = hit?.[1] ?? "";
    const title = hit?.[2]?.trim() ?? note;
    if (offpageNoteMatchesBrand(`${host} ${title}`, input.domain, input.brand)) mentions.push({ host, title });
    else unrelated.push(note);
  }
  const reportage = samples.filter((s) => s.type === "reportage" || s.activity === "reportage").map((s) => s.host);
  const links = samples.filter((s) => s.type !== "reportage" && s.activity !== "reportage").map((s) => s.host);
  const lines: string[] = [];
  if (reportage.length) lines.push(`رپورتاژ تأییدشده در ${[...new Set(reportage)].join("، ")}.`);
  if (links.length) lines.push(`بک‌لینک زنده در ${[...new Set(links)].join("، ")} تأیید شد.`);
  if (!samples.length && input.insufficientCoverage) {
    lines.push("بررسی لینک‌ها کامل نشد. برای نتیجه‌گیری دربارهٔ فعالیت رسانه‌ای به شواهد بیشتری نیاز داریم.");
  } else if (!samples.length && mentions.length) {
    lines.push("رپورتاژ آگهی تاریخ‌دار در این بررسی پیدا نشد.");
    lines.push(`${faNum(mentions.length)} صفحه برند یا دامنه را معرفی کرده‌اند، ولی لینک زنده داخل متن اصلی تأیید نشد.`);
  } else if (!samples.length && !mentions.length) {
    lines.push("در صفحه‌های خوانده‌شده نه بک‌لینک زنده و نه معرفی مرتبط با همین برند تأیید شد.");
  }
  lines.push("این گزارش فقط حاصل همین جست‌وجوست و فهرست کامل بک‌لینک‌های وب نیست.");
  return { summary: lines.join(" "), mentions, unrelated, unread };
}

/** بک‌لینک تأییدشده ≠ اشارهٔ برند ≠ رپورتاژ احتمالی */
export function bucketOffpageEvidence(
  samples: NonNullable<SeoFacts["samples"]>,
  inferredNotes: string[] = [],
): OffpageEvidenceBuckets {
  const verifiedBacklinks = samples.filter((s) => s.liveBacklinkVerified && s.activity !== "reportage" && s.type === "link");
  const probableReportage = samples.filter((s) => s.activity === "reportage" || s.type === "reportage");
  const mentionNotes = inferredNotes.filter((n) => /برند|عنوان جست‌وجو|نتایج جست‌وجو/.test(n));
  return { verifiedBacklinks, probableReportage, brandMentionsInferred: mentionNotes };
}