import { describe, expect, it } from "vitest";
import {
  analyzeCanonicalTags,
  analyzeJsonLdBlocks,
  buildSeoTechnicalEnhance,
  classifySitemapXml,
  evaluateRobotsForCrawler,
  isRobotsPathAllowed,
  parseRobotsGroups,
  pickRobotsGroup,
  robotUserAgentMatches,
  robotsPathRuleMatches,
  redirectChainFlags,
  sanitizeEvidenceUrl,
} from "./seo-technical-enhance";

describe("robots RFC path rules", () => {
  it("matches wildcard and end anchor", () => {
    expect(robotsPathRuleMatches("/shop/item", "/shop")).toBe(true);
    expect(robotsPathRuleMatches("/shop", "/shop$")).toBe(true);
    expect(robotsPathRuleMatches("/shop/", "/shop$")).toBe(false);
    expect(robotsPathRuleMatches("/file.pdf", "/*.pdf$")).toBe(true);
  });

  it("longest match allows subdirectory when Allow is longer", () => {
    const { groups } = parseRobotsGroups("User-agent: *\nDisallow: /private\nAllow: /private/public\n");
    const g = pickRobotsGroup(groups, "TriboonBarter") ?? groups[0];
    expect(isRobotsPathAllowed("/private/public/page", g)).toBe(true);
    expect(isRobotsPathAllowed("/private/secret", g)).toBe(false);
  });

  it("picks most specific user-agent group", () => {
    const text = "User-agent: *\nDisallow: /\n\nUser-agent: TriboonBarter\nAllow: /";
    const ev = evaluateRobotsForCrawler(text);
    expect(ev.homePathAllowed).toBe(true);
    expect(robotUserAgentMatches("TriboonBarter", "TriboonBarter")).toBe(true);
  });

  it("blocks root when star disallows all", () => {
    const ev = evaluateRobotsForCrawler("User-agent: *\nDisallow: /\nSitemap: https://x.ir/sitemap.xml");
    expect(ev.homePathAllowed).toBe(false);
    expect(ev.sitemapUrls[0]).toContain("sitemap");
  });
});

describe("sitemap xml classify", () => {
  it("detects urlset vs sitemapindex lightly", () => {
    const a = classifySitemapXml("<?xml version='1.0'?><urlset xmlns='http://www.sitemaps.org/schemas/sitemap/0.9'></urlset>");
    expect(a.hasUrlset).toBe(true);
    expect(a.basicValid).toBe(true);
    const b = classifySitemapXml("<html>not a map</html>");
    expect(b.basicValid).toBe(false);
  });
});

describe("evidence urls", () => {
  it("strips credentials from evidence urls", () => {
    expect(sanitizeEvidenceUrl("https://user:pass@shop.ir/path")).toBe("https://shop.ir/path");
  });

  it("redacts sensitive query parameters", () => {
    const u = sanitizeEvidenceUrl("https://shop.ir/cb?token=secret123&page=1");
    expect(u).not.toContain("secret123");
    expect(decodeURIComponent(u)).toContain("[حذف‌شده]");
    expect(u).toContain("page=1");
  });
});

describe("RFC 9309 extras", () => {
  it("decodes percent-encoded paths for rule matching", () => {
    const { groups } = parseRobotsGroups("User-agent: *\nDisallow: /private\n");
    const g = pickRobotsGroup(groups, "TriboonBarter")!;
    expect(isRobotsPathAllowed("/private%2Fpage", g)).toBe(false);
  });

  it("Allow wins on equal-length Allow vs Disallow", () => {
    const { groups } = parseRobotsGroups("User-agent: *\nDisallow: /a\nAllow: /a\n");
    const g = pickRobotsGroup(groups, "TriboonBarter")!;
    expect(isRobotsPathAllowed("/a", g)).toBe(true);
  });

  it("merges rules from same-specificity user-agent groups", () => {
    const text = "User-agent: *\nDisallow: /blocked\n\nUser-agent: *\nAllow: /blocked/public\n";
    const ev = evaluateRobotsForCrawler(text);
    expect(ev.pathAllowed("/blocked/public/x")).toBe(true);
    expect(ev.pathAllowed("/blocked/other")).toBe(false);
  });
});

describe("canonical analysis", () => {
  it("flags multiple and invalid hrefs", () => {
    const html = '<link rel="canonical" href="https://a.ir/1"><link rel="canonical" href="http://">';
    const f = analyzeCanonicalTags(html, "https://a.ir/");
    expect(f.value?.multiple).toBe(true);
    expect(f.value?.invalidHrefs.length).toBe(1);
  });
});

describe("buildSeoTechnicalEnhance", () => {
  const base = {
    requestedUrl: "https://a.ir/",
    finalUrl: "https://a.ir/",
    finalStatus: 200,
    redirectHops: [] as { url: string; status: number }[],
    redirectLoop: false,
    redirectChainLong: false,
    html: "<html></html>",
    robotsText: null as string | null,
    robotsStatus: "missing" as const,
    robotsEval: null,
    sitemapProbedUrl: null,
    sitemapHttpSuccess: false,
    sitemapXmlLooksValid: false,
    sitemapHasUrlset: false,
    sitemapHasSitemapIndex: false,
    sitemapSkipped: false,
  };

  it("does not record redirect issues when evidence unavailable", () => {
    const rep = buildSeoTechnicalEnhance({
      ...base,
      redirectEvidence: "unavailable",
      redirectLoop: true,
      redirectChainLong: true,
      redirectHops: [{ url: "https://a.ir/", status: 301 }],
    });
    expect(rep.value?.issues.some((i) => i.id === "redirect_loop")).toBe(false);
    expect(rep.value?.redirectCount).toBe(0);
  });

  it("records redirect loop only with documented evidence", () => {
    const hops = [
      { url: "https://a.ir/", status: 301 },
      { url: "https://b.ir/", status: 302 },
      { url: "https://a.ir/", status: 302 },
    ];
    const { loop } = redirectChainFlags(hops);
    const rep = buildSeoTechnicalEnhance({
      ...base,
      redirectEvidence: "documented",
      redirectLoop: loop,
      redirectHops: hops,
    });
    expect(rep.value?.issues.some((i) => i.id === "redirect_loop")).toBe(true);
  });
});

describe("json-ld", () => {
  it("parses valid blocks and counts invalid", () => {
    const html = `<script type="application/ld+json">{"@type":"Organization","name":"a"}</script>
<script type="application/ld+json">{broken</script>`;
    const f = analyzeJsonLdBlocks(html);
    expect(f.value?.validCount).toBe(1);
    expect(f.value?.invalidCount).toBe(1);
  });
});