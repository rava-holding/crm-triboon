import { describe, expect, it } from "vitest";
import {
  applyOverrides, bestTextMatch, defaultScoringConfig, makeCriterion, sanitizeConfig, sanitizeModelIds, scoreCandidate, textMatchScore, weightShares, type CandidateFacts, type ScoringConfig,
} from "./scoring";

const internal = (over: Partial<CandidateFacts> = {}): CandidateFacts => ({
  name: "الف", domain: "alef.ir", exactProduct: true, sameCategory: true, calls: 4, answered: 3, deals: 2, partner: true, inActiveList: true, ...over,
});

describe("scoring engine", () => {
  it("default profile reproduces the old 40/30/20/10 formula for internal suppliers", () => {
    const cfg = defaultScoringConfig();
    expect(scoreCandidate(cfg, internal()).score).toBe(40 + 23 + 20 + 10); // 3/4 × 30 = 22.5 → گرد شده
    expect(scoreCandidate(cfg, internal({ exactProduct: false, sameCategory: true, calls: 0, answered: 0, deals: 0, partner: false, inActiveList: false })).score).toBe(24 + 10); // هم‌دسته ۶۰٪ از ۴۰، بدون تماس ۱/۳ از ۳۰
    expect(scoreCandidate(cfg, internal({ exactProduct: false, sameCategory: false, sameGroup: true, calls: 0, answered: 0, deals: 0, partner: false, inActiveList: false })).score).toBe(12 + 10); // هم‌گروه ۳۰٪ از ۴۰
    expect(scoreCandidate(cfg, internal({ deals: 1, partner: false })).breakdown.find((b) => b.id === "deal_history")!.points).toBeCloseTo(14, 0);
  });

  it("skips web-only criteria for internal suppliers and internal-only criteria for new web shops", () => {
    const cfg = defaultScoringConfig();
    const internalRes = scoreCandidate(cfg, internal());
    expect(internalRes.breakdown.find((b) => b.id === "multi_source")!.skipped).toBe(true);
    const web = scoreCandidate(cfg, { name: "فروشگاه", domain: "shop.ir", sources: ["torob", "emalls"], rank: 1, textMatch: 0.8 });
    expect(web.breakdown.find((b) => b.id === "answer_rate")!.skipped).toBe(true);
    expect(web.breakdown.find((b) => b.id === "deal_history")!.skipped).toBe(true);
    expect(web.score).toBeGreaterThan(50);
    // رتبهٔ بهتر و منبع بیشتر → امتیاز بالاتر
    const worse = scoreCandidate(cfg, { name: "ب", domain: "b.ir", sources: ["torob"], rank: 18, textMatch: 0.8 });
    expect(web.score).toBeGreaterThan(worse.score);
  });

  it("keyword criteria: bonus, penalty, required and Persian normalisation", () => {
    const cfg: ScoringConfig = { ...defaultScoringConfig(), criteria: [
      makeCriterion("keyword", { id: "wh", weight: 50, params: { keywords: ["عمده"], scopes: ["name", "site"], match: "any" } }),
      makeCriterion("keyword", { id: "used", mode: "penalty", weight: 30, params: { keywords: ["دست دوم"], scopes: ["name", "site"] } }),
      makeCriterion("keyword", { id: "must", mode: "required", weight: 1, params: { keywords: ["گارانتی"], scopes: ["site"] } }),
    ] };
    const good = scoreCandidate(cfg, { name: "عمدهٔ تهران", domain: "a.ir", siteText: "گارانتي معتبر دارد" }); // ي عربی
    expect(good.excluded).toBe(false);
    expect(good.score).toBe(100);
    const used = scoreCandidate(cfg, { name: "عمده فروشی", domain: "b.ir", siteText: "کالای دست‌دوم و گارانتی" });
    expect(used.score).toBe(70);
    const noGuarantee = scoreCandidate(cfg, { name: "عمده", domain: "c.ir", siteText: "فقط قیمت" });
    expect(noGuarantee.excluded).toBe(true);
    expect(noGuarantee.excludedReason).toContain("گارانتی".length ? "الزامی" : "");
    // متن سایت نیامده → شرط الزامی بررسی‌نشده و حذف نمی‌شود
    expect(scoreCandidate(cfg, { name: "عمده", domain: "d.ir" }).excluded).toBe(false);
  });

  it("excludes blocked domains and words, and ignores disabled or zero-weight criteria", () => {
    const cfg = { ...defaultScoringConfig(), excludeDomains: ["bad.ir"], excludeKeywords: ["قمار"] };
    expect(scoreCandidate(cfg, { name: "x", domain: "www.bad.ir" }).excluded).toBe(true);
    expect(scoreCandidate(cfg, { name: "سایت قمار", domain: "ok.ir" }).excluded).toBe(true);
    const off = { ...defaultScoringConfig(), criteria: defaultScoringConfig().criteria.map((c) => ({ ...c, enabled: c.id === "product_match" })) };
    expect(scoreCandidate(off, internal()).score).toBe(100);
  });

  it("ai criteria use values from the model or agent and stay neutral without them", () => {
    const c = makeCriterion("ai", { id: "ai1", weight: 100, unknownAs: 0.5, params: { prompt: "آیا عمده می‌فروشد؟" } });
    const cfg = { ...defaultScoringConfig(), criteria: [c] };
    expect(scoreCandidate(cfg, { name: "a", domain: "a.ir", external: { ai1: { value: 0.9, note: "بله" } } }).score).toBe(90);
    // بدون پاسخ هوشمند، معیار در محاسبه نمی‌آید (نه امتیاز می‌دهد نه کم می‌کند)
    const mixed = { ...defaultScoringConfig(), criteria: [makeCriterion("product_match", { id: "pm", weight: 50 }), c] };
    const res = scoreCandidate(mixed, { name: "a", domain: "a.ir", exactProduct: true });
    expect(res.score).toBe(100);
    expect(res.breakdown.find((b) => b.id === "ai1")!.skipped).toBe(true);
  });

  it("sanitizes untrusted configs and applies per-run overrides without mutating the profile", () => {
    const bad = sanitizeConfig({ criteria: [{ kind: "hack", weight: 5 }, { kind: "keyword", weight: 999, params: { keywords: ["a", 3, "b"], scopes: ["site", "x"] } }], minScore: 500, sources: { torob: false } });
    expect(bad.criteria).toHaveLength(1);
    expect(bad.criteria[0].weight).toBe(100);
    expect(bad.criteria[0].params.keywords).toEqual(["a", "b"]);
    expect(bad.criteria[0].params.scopes).toEqual(["site"]);
    expect(bad.minScore).toBe(100);
    expect(bad.sources).toMatchObject({ torob: false, emalls: false, google: false });

    const base = defaultScoringConfig();
    const over = applyOverrides(base, { weights: { product_match: 80 }, disable: ["active_list"], extraKeywords: [{ word: "عمده", weight: 30 }], extraQueries: ["عمده {product}"], minScore: 40 });
    expect(over.criteria.find((c) => c.id === "product_match")!.weight).toBe(80);
    expect(over.criteria.find((c) => c.id === "active_list")!.enabled).toBe(false);
    expect(over.criteria.some((c) => c.kind === "keyword" && c.params.keywords?.[0] === "عمده")).toBe(true);
    expect(over.fetchSites).toBe(true); // کلمه در متن سایت هم دنبال می‌شود
    expect(over.minScore).toBe(40);
    expect(base.criteria.find((c) => c.id === "product_match")!.weight).toBe(40); // پروفایل اصلی دست‌نخورده
    expect(Object.values(weightShares(over)).reduce((a, b) => a + b, 0)).toBeGreaterThan(99);
  });

  it("matches request text to candidate text", () => {
    expect(textMatchScore("میکروفون کندنسر", "فروش میکروفون استودیو")).toBe(0.5);
    expect(textMatchScore("میکروفون", "")).toBe(0);
  });

  it("bestTextMatch takes the best group/phrase so extra words do not dilute the score", () => {
    const needs = [["لوازم تحریر"], ["نوشت‌افزار", "خودکار", "مداد رنگی"]];
    expect(bestTextMatch(needs, "فروشگاه خودکار پارس")).toBe(1);
    expect(bestTextMatch(needs, "فروش آچار و پیچ")).toBe(0);
    expect(bestTextMatch([["لوازم تحریر"]], "عمده لوازم")).toBe(0.5);
    expect(bestTextMatch([], "x")).toBe(0);
  });
});

describe("AI search source", () => {
  it("keeps every source except AI search off by default; they turn on only when asked", () => {
    const off = { torob: false, emalls: false, google: false, web: false, custom: false };
    expect(defaultScoringConfig().sources).toMatchObject({ ...off, ai: true });
    expect(sanitizeConfig({ sources: {} }).sources).toMatchObject(off);
    // کانفیگ بدون sources (کلاینت API/MCP) پیش‌فرض می‌گیرد، نه «همه خاموش»
    expect(sanitizeConfig({ criteria: [] }).sources).toMatchObject({ ...off, ai: true, aiModels: ["google/gemini-2.5-flash"] });
    expect(sanitizeConfig({ sources: { torob: true, emalls: true, google: true } }).sources).toMatchObject({ torob: true, emalls: true, google: true, web: false });
  });

  it("is on by default with one cheap model, but old profiles without the flag stay off", () => {
    expect(defaultScoringConfig().sources).toMatchObject({ ai: true, aiModels: ["google/gemini-2.5-flash"] });
    expect(sanitizeConfig({ sources: { torob: true } }).sources).toMatchObject({ ai: false, aiModels: [] });
  });

  it("cleans model ids: trims, dedups, rejects junk and caps at five", () => {
    expect(sanitizeModelIds([" openai/gpt-4o ", "openai/gpt-4o", "ab", "bad id", "a+b/c", 5, "anthropic/claude-sonnet-4:online"])).toEqual(["openai/gpt-4o", "anthropic/claude-sonnet-4:online"]);
    expect(sanitizeModelIds(Array.from({ length: 9 }, (_, i) => `vendor/model-${i}`))).toHaveLength(5);
    expect(sanitizeModelIds("nope")).toEqual([]);
  });

  it("merges per-run overrides and trusts ai:<model> sources", () => {
    const cfg = applyOverrides(defaultScoringConfig(), { sources: { ai: true, aiModels: ["a/b-model"] } });
    expect(cfg.sources).toMatchObject({ ai: true, aiModels: ["a/b-model"], torob: false, google: false });
    const crit = makeCriterion("source_trust", { id: "t", weight: 10 });
    const r = scoreCandidate({ ...cfg, criteria: [crit] }, { name: "x", domain: "x.ir", sources: ["ai:openai/gpt-4o"], rank: 0 });
    expect(r.breakdown[0].value).toBeGreaterThan(0);
  });
});
