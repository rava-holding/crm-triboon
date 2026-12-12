import { describe, expect, it } from "vitest";
import {
  applyOverrides, bestTextMatch, decayWeight, defaultScoringConfig, evalCriterion, makeCriterion, sanitizeConfig, sanitizeModelIds, scoreCandidate, textMatchScore, weightShares, type CandidateFacts, type ScoringConfig,
} from "./scoring";

const internal = (over: Partial<CandidateFacts> = {}): CandidateFacts => ({
  name: "الف", domain: "alef.ir", exactProduct: true, sameCategory: true, calls: 4, answered: 3, deals: 2, partner: true, inActiveList: true, ...over,
});

describe("scoring engine", () => {
  it("default profile scores internal suppliers on product, answers and deals", () => {
    const cfg = defaultScoringConfig();
    expect(scoreCandidate(cfg, internal()).score).toBe(92); // (40 + ۳/۴×30 + 20) از ۹۰؛ همکاری بدون تاریخچه حساب نمی‌شود
    expect(scoreCandidate(cfg, internal({ exactProduct: false, sameCategory: true, calls: 0, answered: 0, deals: 0, partner: false, inActiveList: false })).score).toBe(39); // (با معیار بک‌لینک که برای داخلی‌ها بدون داده است، پوشش داده کمی کمتر از ۳۵٪ می‌شود) هم‌دسته ۶۰٪ از ۴۰؛ بی‌تماس ← نرخ پاسخ حساب نمی‌شود: ۲۴ از ۶۰
    expect(scoreCandidate(cfg, internal({ exactProduct: false, sameCategory: false, sameGroup: true, calls: 0, answered: 0, deals: 0, partner: false, inActiveList: false })).score).toBe(20); // هم‌گروه ۳۰٪ از ۴۰؛ ۱۲ از ۶۰
    expect(scoreCandidate(cfg, internal({ deals: 1, partner: false })).breakdown.find((b) => b.id === "deal_history")!.points).toBeCloseTo(15.6, 0); // ۰٫۷ × ۲۰ از ۹۰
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
    expect(res.score).toBe(98); // یک‌سوم وزن‌ها داده دارد: کمی کمتر از ۱۰۰ چون اعتماد کامل نیست
    expect(res.breakdown.find((b) => b.id === "ai1")!.skipped).toBe(true);
  });

  it("a single available criterion cannot reach 100: low data coverage lowers confidence", () => {
    const cfg = defaultScoringConfig();
    const thin = scoreCandidate(cfg, { name: "a", domain: "a.ir", sources: ["ai:x"], textMatch: 1 });
    expect(thin.breakdown.filter((b) => !b.skipped).length).toBeLessThanOrEqual(2); // فقط یکی دو معیار داده دارند
    expect(thin.score).toBeLessThan(90);
    expect(thin.confidence).toBeLessThan(1);
    // با پاسخ هوشمند و چند منبع، داده کافی است و ۱۰۰ ممکن می‌شود
    const rich = scoreCandidate(cfg, { name: "a", domain: "a.ir", sources: ["ai:x", "torob"], searchedSources: 2, rank: 1, textMatch: 1, external: { ai_relevance: { value: 1 } } });
    expect(rich.confidence).toBe(1);
    expect(rich.score).toBeGreaterThan(thin.score);
    // بی‌تطابق بودن با نیاز هم‌چنان امتیاز را خیلی پایین نگه می‌دارد
    expect(scoreCandidate(cfg, { name: "a", domain: "a.ir", sources: ["ai:x"], textMatch: 0 }).score).toBeLessThan(15);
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
    const over = applyOverrides(base, { weights: { product_match: 80 }, disable: ["deal_history"], extraKeywords: [{ word: "عمده", weight: 30 }], extraQueries: ["عمده {product}"], minScore: 40 });
    expect(over.criteria.find((c) => c.id === "product_match")!.weight).toBe(80);
    expect(over.criteria.find((c) => c.id === "deal_history")!.enabled).toBe(false);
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
    expect(bestTextMatch([["لوازم تحریر"]], "عمده لوازم")).toBe(0); // «لوازم» عمومی است و تنهایی تطابق نیست
    expect(bestTextMatch([], "x")).toBe(0);
  });
});

describe("AI search source", () => {
  it("defaults to Google plus AI search; other sources stay off until asked", () => {
    expect(defaultScoringConfig().sources).toMatchObject({
      torob: false, emalls: false, google: true, web: false, custom: false, ai: true,
    });
    // بدون کلید sources، پیش‌فرض کامل می‌آید (گوگل روشن)
    expect(sanitizeConfig({ criteria: [] }).sources).toMatchObject({
      google: true, ai: true, aiModels: ["google/gemini-2.5-flash"], torob: false, web: false,
    });
    // آبجکت sources موجود ولی بدون google یعنی پروفایل ذخیره‌شدهٔ قدیمی؛ گوگل روشنِ پیش‌فرض روی آن نوشته نمی‌شود
    expect(sanitizeConfig({ sources: {} }).sources).toMatchObject({ torob: false, emalls: false, google: false, web: false, custom: false });
    expect(sanitizeConfig({ sources: { torob: true } }).sources.google).toBe(false);
    expect(sanitizeConfig({ sources: { torob: true, emalls: true, google: true } }).sources).toMatchObject({ torob: true, emalls: true, google: true, web: false });
  });

  it("keeps an explicit Google choice across overrides and does not treat the profile cap as the run default", () => {
    const kept = applyOverrides(defaultScoringConfig(), { sources: { ai: true, aiModels: ["a/b-model"] } });
    expect(kept.sources.google).toBe(true);
    expect(kept.sources.aiModels).toEqual(["a/b-model"]);
    expect(applyOverrides(defaultScoringConfig(), { sources: { google: false } }).sources.google).toBe(false);
    expect(applyOverrides(defaultScoringConfig(), { maxResults: 25 }).maxResults).toBe(25);
    expect(applyOverrides(defaultScoringConfig(), {}).maxResults).toBe(defaultScoringConfig().maxResults);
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
    expect(cfg.sources).toMatchObject({ ai: true, aiModels: ["a/b-model"], torob: false, google: true });
    const crit = makeCriterion("source_trust", { id: "t", weight: 10 });
    const r = scoreCandidate({ ...cfg, criteria: [crit] }, { name: "x", domain: "x.ir", sources: ["ai:openai/gpt-4o"], rank: 0 });
    expect(r.breakdown[0].value).toBeGreaterThan(0);
  });
  describe("answer rate and cooperation", () => {
    const h = (items: [number | null, string][]) => items.map(([d, o]) => ({ d, o: o as never }));
    const ar = (f: Parameters<typeof internal>[0]) => evalCriterion(makeCriterion("answer_rate"), internal(f));
    const co = (f: Parameters<typeof internal>[0]) => evalCriterion(makeCriterion("cooperation"), internal(f));

    it("is skipped for a supplier we never called", () => {
      expect(ar({ calls: 0, answered: 0, callHistory: [] }).na).toBe(true);
      expect(co({ calls: 0, answered: 0, callHistory: [] }).na).toBe(true);
    });

    it("smooths small samples so one answer is not 100%", () => {
      expect(ar({ calls: 1, answered: 1, callHistory: h([[0, "talked"]]) }).value).toBeCloseTo(0.75, 2);
      expect(ar({ calls: 10, answered: 10, callHistory: h(Array.from({ length: 10 }, () => [0, "talked"])) }).value).toBeCloseTo(10.5 / 11, 2);
    });

    it("weights recent calls more than old ones", () => {
      const recentGood = h([...Array.from({ length: 5 }, () => [5, "talked"]), ...Array.from({ length: 5 }, () => [700, "no_answer"])] as [number, string][]);
      const oldGood = h([...Array.from({ length: 5 }, () => [700, "talked"]), ...Array.from({ length: 5 }, () => [5, "no_answer"])] as [number, string][]);
      expect(ar({ calls: 10, answered: 5, callHistory: recentGood }).value!).toBeGreaterThan(ar({ calls: 10, answered: 5, callHistory: oldGood }).value!);
    });

    it("treats an unknown call date like a year-old call", () => {
      expect(decayWeight(null, 180)).toBeCloseTo(decayWeight(365, 180), 6);
    });

    it("counts a refusal as answered but as negative cooperation", () => {
      const refused = h([[0, "refused"]]);
      expect(ar({ calls: 1, answered: 1, callHistory: refused }).value).toBeCloseTo(0.75, 2);
      expect(co({ calls: 1, answered: 1, callHistory: refused }).value).toBeCloseTo(0.25, 2);
      expect(co({ calls: 1, answered: 1, callHistory: h([[0, "interested"]]) }).value).toBeCloseTo(0.75, 2);
      expect(co({ calls: 1, answered: 1, callHistory: h([[0, "talked"]]) }).na).toBe(true);
    });

    it("clamps the half-life parameter", () => {
      const cfg = sanitizeConfig({ criteria: [{ ...makeCriterion("answer_rate"), params: { halfLifeDays: 5000 } }] });
      expect(cfg.criteria[0].params.halfLifeDays).toBe(730);
    });
  });
  it("drops the retired active-list criterion from saved profiles", () => {
    const cfg = sanitizeConfig({ criteria: [makeCriterion("active_list"), makeCriterion("answer_rate")] });
    expect(cfg.criteria.map((c) => c.kind)).toEqual(["answer_rate"]);
    expect(defaultScoringConfig().criteria.some((c) => c.kind === "active_list")).toBe(false);
  });
  it("ranks only Google results and needs two searched sources for multi-source", () => {
    const rank = makeCriterion("source_rank"), multi = makeCriterion("multi_source");
    expect(evalCriterion(rank, { name: "x", domain: "x.ir", sources: ["torob"], rank: null }).na).toBe(true);
    expect(evalCriterion(rank, { name: "x", domain: "x.ir", sources: ["google"], rank: 0 }).value).toBe(1);
    expect(evalCriterion(multi, { name: "x", domain: "x.ir", sources: ["ai:m"], searchedSources: 1 }).na).toBe(true);
    expect(evalCriterion(multi, { name: "x", domain: "x.ir", sources: ["torob", "google"], searchedSources: 3 }).value).toBeCloseTo(2 / 3, 2);
  });
  it("counts a registered deal as strong positive cooperation, even without calls", () => {
    const co = (f: Partial<CandidateFacts>) => evalCriterion(makeCriterion("cooperation"), internal(f));
    expect(co({ calls: 0, answered: 0, callHistory: [], dealAges: [] }).na).toBe(true);
    const oneDeal = co({ calls: 0, answered: 0, callHistory: [], dealAges: [30] });
    expect(oneDeal.na).toBeUndefined();
    expect(oneDeal.value!).toBeGreaterThan(0.75);
    // یک رد کردن قبل از توافق، توافق را بی‌اثر نمی‌کند
    const mixed = co({ calls: 1, answered: 1, callHistory: [{ d: 400, o: "refused" as never }], dealAges: [30] });
    expect(mixed.value!).toBeGreaterThan(0.5);
  });
});

describe("crm_history criterion", () => {
  const web = { name: "فروشگاه", domain: "shop.ir", sources: ["google"], searchedSources: 2, rank: 0, textMatch: 0.5 } as CandidateFacts;
  const crm = (f: CandidateFacts) => scoreCandidate(defaultScoringConfig(), f).breakdown.find((b) => b.kind === "crm_history")!;

  it("is part of the default profile and shows in the breakdown", () => {
    expect(defaultScoringConfig().criteria.some((c) => c.kind === "crm_history")).toBe(true);
    expect(crm({ ...web, crmCustomer: true }).value).toBe(1);
  });

  it("does not dilute shops that are not in the CRM or were not checked", () => {
    const base = scoreCandidate(defaultScoringConfig(), web).score;
    expect(crm(web).skipped).toBe(true);
    expect(crm({ ...web, crmCustomer: false }).skipped).toBe(true);
    expect(scoreCandidate(defaultScoringConfig(), { ...web, crmCustomer: false }).score).toBe(base);
    expect(scoreCandidate(defaultScoringConfig(), { ...web, crmCustomer: true }).score).toBeGreaterThan(base);
  });

  it("explains when CRM integration is off", () => {
    const row = crm({ ...web, crmIntegrationActive: false });
    expect(row.skipped).toBe(true);
    expect(row.note).toContain("اتصال به CRM تریبون برقرار نیست");
  });

  it("survives sanitizeConfig", () => {
    const cfg = sanitizeConfig({ criteria: [makeCriterion("crm_history", { id: "crm_history", weight: 30 })] });
    expect(cfg.criteria).toHaveLength(1);
    expect(cfg.criteria[0]).toMatchObject({ kind: "crm_history", weight: 30 });
  });
});

describe("seo_activity criterion", () => {
  const web = { name: "فروشگاه", domain: "shop.ir", sources: ["google"], searchedSources: 2, rank: 0, textMatch: 0.5 } as CandidateFacts;
  const cfg = (): ScoringConfig => { const c = defaultScoringConfig(); c.criteria.push(makeCriterion("seo_activity", { id: "seo_activity" })); return c; };
  const seo = (f: CandidateFacts) => scoreCandidate(cfg(), f).breakdown.find((b) => b.kind === "seo_activity")!;

  it("is skipped (no dilution) when not checked", () => {
    expect(seo(web).skipped).toBe(true);
    expect(seo({ ...web, seo: null }).skipped).toBe(true);
  });

  it("scores links, reportage and OPR; zero when checked and nothing found", () => {
    expect(seo({ ...web, seo: { referringHosts: 0, reportageHosts: 0, opr: null } }).value).toBe(0);
    expect(seo({ ...web, seo: { referringHosts: 5, reportageHosts: 2, opr: 10 } }).value).toBe(1);
    const mid = seo({ ...web, seo: { referringHosts: 2, reportageHosts: 1, opr: 4, samples: [{ host: "a.ir", url: "https://a.ir/x", type: "reportage" }] } });
    expect(mid.value).toBeCloseTo(0.5 * 0.4 + 0.3 * 0.5 + 0.2 * 0.4, 5);
    expect(mid.note).toContain("a.ir");
  });

  it("a vendor with reportage outscores one without", () => {
    const withSeo = scoreCandidate(cfg(), { ...web, seo: { referringHosts: 4, reportageHosts: 2 } }).score;
    const without = scoreCandidate(cfg(), { ...web, seo: { referringHosts: 0, reportageHosts: 0 } }).score;
    expect(withSeo).toBeGreaterThan(without);
  });

  it("survives sanitizeConfig", () => {
    expect(sanitizeConfig({ criteria: [makeCriterion("seo_activity", { id: "seo_activity" })] }).criteria[0]).toMatchObject({ kind: "seo_activity", weight: 12 });
  });
});

describe("product match gate", () => {
  const noMatch = (over: Partial<CandidateFacts> = {}): CandidateFacts => internal({ exactProduct: false, sameCategory: false, sameGroup: false, textMatch: 0, ...over });

  it("excludes a candidate with no product match even when calls and deals score well", () => {
    const r = scoreCandidate(defaultScoringConfig(), noMatch());
    expect(r.excluded).toBe(true);
    expect(r.excludedReason).toBe("تطابق محصول ندارد");
  });

  it("can be switched off, and old profiles without the key keep the gate", () => {
    expect(scoreCandidate({ ...defaultScoringConfig(), requireProductMatch: false }, noMatch()).excluded).toBe(false);
    const { requireProductMatch: _drop, ...legacy } = defaultScoringConfig();
    expect(sanitizeConfig(legacy).requireProductMatch).toBe(true);
    expect(sanitizeConfig({ ...legacy, requireProductMatch: false }).requireProductMatch).toBe(false);
  });

  it("فروشگاه تازهٔ وب یا مدل معتبر از دروازه عبور می‌کنند؛ هم‌دسته/متن ضعیف داخلی رد می‌شود", () => {
    const cfg = defaultScoringConfig();
    expect(scoreCandidate(cfg, noMatch({ textMatch: 0.2 })).excluded).toBe(true);
    expect(scoreCandidate(cfg, noMatch({ sameCategory: true, textMatch: 0 })).excluded).toBe(true);
    expect(scoreCandidate(cfg, { name: "فروشگاه", domain: "s.ir", sources: ["google"], searchedSources: 2 }).excluded).toBe(false);
    expect(scoreCandidate(cfg, { name: "فروشگاه", domain: "s.ir", sources: ["ai:x"], searchedSources: 2, textMatch: 0 }).excluded).toBe(false);
    expect(scoreCandidate(cfg, noMatch({ external: { ai_relevance: { value: 0.8 } } })).excluded).toBe(false);
    expect(scoreCandidate(cfg, noMatch({ external: { ai_relevance: { value: 0.2 } } })).excluded).toBe(true);
  });
});

describe("generic words in text similarity", () => {
  it("does not match two different categories that only share a generic word", () => {
    expect(textMatchScore("لوازم تحریر", "عطر و لوازم آرایشی")).toBe(0);
    expect(textMatchScore("لوازم تحریر", "فروشگاه لوازم خانگی")).toBe(0);
  });

  it("still matches on the specific word, and falls back when the need is only generic", () => {
    expect(textMatchScore("لوازم تحریر", "دفتر و لوازم تحریر اداری")).toBe(1);
    expect(textMatchScore("لوازم تحریر", "خودکار و تحریر")).toBe(1);
    expect(textMatchScore("لوازم", "عطر و لوازم آرایشی")).toBe(1); // نیاز فقط کلمهٔ عمومی دارد
  });

  it("a registered supplier of cosmetics is gated out of a stationery need", () => {
    const f: CandidateFacts = { name: "شقایق", domain: "shaghayegh2.ir", exactProduct: false, sameCategory: false, sameGroup: false, calls: 4, answered: 3, deals: 2, textMatch: bestTextMatch([["لوازم تحریر"]], "شقایق", "shaghayegh2.ir", "عطر و لوازم آرایشی") };
    expect(f.textMatch).toBe(0);
    expect(scoreCandidate(defaultScoringConfig(), f).excluded).toBe(true);
  });
});
