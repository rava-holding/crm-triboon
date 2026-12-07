/**
 * آزمایش زنده Phase 3D — فقط با اجرای صریح:
 * LIVE_TARGETED_BACKLINK=1 pnpm --filter @triboon/api exec vitest run src/scoring/targeted-backlink-feasibility.live.test.ts
 */
import { describe, expect, it } from "vitest";
import { extractLinkEvidenceFromMain } from "@triboon/shared";
import { htmlLinks, htmlToPlainText, mainContentHtml, pageHeadings, safeFetch } from "../lib/safe-fetch";

const LIVE = process.env.LIVE_TARGETED_BACKLINK === "1";
const MAX_HTTP = 24;
const MAX_ARTICLES_PER_COMBO = 2;

type HttpLog = { n: number; url: string; status: number; ms: number };

function parseRssItems(xml: string, limit = 80): { title: string; link: string; desc: string }[] {
  const items: { title: string; link: string; desc: string }[] = [];
  const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) ?? [];
  for (const block of blocks.slice(0, limit)) {
    const title = block.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1]?.replace(/<[^>]*>/g, "").trim() ?? "";
    const link = block.match(/<link[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/i)?.[1]?.trim() ?? "";
    const desc = block.match(/<description[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i)?.[1]?.replace(/<[^>]*>/g, " ").trim() ?? "";
    if (link.startsWith("http")) items.push({ title, link, desc });
  }
  return items;
}

function matchesKeywords(text: string, keywords: string[], targetDomain: string): boolean {
  const blob = `${text} ${targetDomain}`.toLowerCase();
  if (blob.includes(targetDomain.replace(/^www\./, ""))) return true;
  return keywords.some((k) => text.includes(k) || blob.includes(k.toLowerCase()));
}

async function fetchHtml(url: string, log: HttpLog[]): Promise<{ url: string; text: string; status: number } | null> {
  if (log.length >= MAX_HTTP) return null;
  const t0 = Date.now();
  try {
    const page = await safeFetch(url, { timeoutMs: 12_000, maxBytes: 400_000, accept: "text/html" });
    log.push({ n: log.length + 1, url, status: page.status, ms: Date.now() - t0 });
    if (page.status >= 400) return null;
    return { url: page.url, text: page.text, status: page.status };
  } catch {
    log.push({ n: log.length + 1, url, status: 0, ms: Date.now() - t0 });
    return null;
  }
}

function verifyArticle(html: string, pageUrl: string, targetDomain: string) {
  const main = mainContentHtml(html);
  const { title, heading } = pageHeadings(html);
  const ev = extractLinkEvidenceFromMain({
    mainHtml: main,
    pageUrl,
    targetDomain,
    pageTitle: title,
    pageHeading: heading,
    articleText: htmlToPlainText(main, { max: 3000 }),
    links: [...htmlLinks(main)],
    strictPageSignals: false,
  });
  return ev;
}

const describeLive = LIVE ? describe : describe.skip;

describeLive("Phase 3D live feasibility", () => {
  it(
    "RSS-targeted discovery with HTTP budget",
    async () => {
      const log: HttpLog[] = [];
      const t0 = Date.now();
      const combos = [
        { id: "C1", media: "khabaronline.ir", rss: "https://www.khabaronline.ir/rss", target: "digikala.com", keywords: ["digikala", "دیجی‌کالا", "دیجی کالا"] },
        { id: "C2", media: "mehrnews.com", rss: "https://www.mehrnews.com/rss", target: "triboon.net", keywords: ["triboon", "تریبون"] },
        { id: "C3", media: "zoomit.ir", rss: "https://www.zoomit.ir/feed/", target: "yektanet.com", keywords: ["yektanet", "یکتانت", "Yektanet"] },
      ] as const;

      let pcResult: { url: string; linked: boolean; target: string } | null = null;
      const comboResults: {
        id: string; candidates: number; checked: number; verified: number; urls: string[];
      }[] = [];

      // Positive control: صفحهٔ عمومی با href واقعی به example.com (IANA فقط متن دارد، نه <a>)
      const pc = await fetchHtml("https://en.wikipedia.org/wiki/Example.com", log);
      if (pc) {
        const ev = verifyArticle(pc.text, pc.url, "example.com");
        pcResult = { url: pc.url, linked: ev.linked, target: "example.com" };
      }

      for (const c of combos) {
        if (log.length >= MAX_HTTP) break;
        const rss = await fetchHtml(c.rss, log);
        if (!rss) {
          comboResults.push({ id: c.id, candidates: 0, checked: 0, verified: 0, urls: [] });
          continue;
        }
        const items = parseRssItems(rss.text).filter((it) => matchesKeywords(`${it.title} ${it.desc}`, [...c.keywords], c.target));
        const picked = items.slice(0, MAX_ARTICLES_PER_COMBO);
        let verified = 0;
        const checkedUrls: string[] = [];
        for (const it of picked) {
          if (log.length >= MAX_HTTP) break;
          const art = await fetchHtml(it.link, log);
          if (!art) continue;
          checkedUrls.push(art.url);
          const ev = verifyArticle(art.text, art.url, c.target);
          if (ev.linked) verified++;
        }
        comboResults.push({ id: c.id, candidates: picked.length, checked: checkedUrls.length, verified, urls: checkedUrls });
      }

      const totalCandidates = comboResults.reduce((s, r) => s + r.candidates, 0);
      const totalChecked = comboResults.reduce((s, r) => s + r.checked, 0);
      const totalVerified = comboResults.reduce((s, r) => s + r.verified, 0);
      const elapsed = Date.now() - t0;

      // eslint-disable-next-line no-console
      console.log(JSON.stringify({
        httpOps: log.length,
        httpLog: log,
        pcResult,
        comboResults,
        totalCandidates,
        totalChecked,
        totalVerified,
        successRate: totalChecked ? totalVerified / totalChecked : 0,
        elapsedMs: elapsed,
      }, null, 2));

      expect(log.length).toBeLessThanOrEqual(MAX_HTTP);
      expect(pcResult?.linked).toBe(true);
      // totalVerified گیت پیاده‌سازی است نه شکست آزمایش — در گزارش Phase 3D ثبت می‌شود
    },
    120_000,
  );
});