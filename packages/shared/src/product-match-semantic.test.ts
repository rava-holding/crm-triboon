import { describe, expect, it } from "vitest";
import { classifyQueryDimension } from "./discovery-queries";
import { evalProductMatch, scoreCandidate, defaultScoringConfig } from "./scoring";

/** عبارات ذخیره‌شده نیاز ۲۵۲ (دوربین فیلم‌برداری) — job 63 */
const NEED_252_QUERIES = [
  "تامین کننده دوربین فیلم برداری حرفه ای",
  "تولیدکننده دوربین فیلم برداری",
  "عمده فروشی دوربین فیلم برداری",
  "پخش تجهیزات فیلم برداری و دوربین",
  "تجهیزات تصویربرداری حرفه ای برای شرکت های تولید محتوا",
  "فروش عمده دوربین های فیلم برداری صنعتی",
  "خدمات نصب و راه اندازی دوربین فیلم برداری حرفه ای",
] as const;

/** عبارات نیاز ۲۵۱ (گل مصنوعی) — job 62 */
const NEED_251_QUERIES = [
  "گل مصنوعی عمده برای گل فروشی ها",
  "کارخانه تولید گل مصنوعی",
  "واردکننده گل مصنوعی عمده",
  "پخش گل مصنوعی به گل فروشی ها",
  "تامین گل مصنوعی برای هتل ها و مراکز تجاری",
  "طراحی و اجرای دکور با گل مصنوعی",
  "تولید گل مصنوعی سفارشی برای دکوراسیون",
] as const;

const needsCoreProduct = (queries: readonly string[], tokens: string[]) =>
  queries.every((q) => tokens.some((t) => q.includes(t)));

describe("discovery query semantics (saved fixtures)", () => {
  it("252: اکثر عبارت‌ها هسته دوربین/فیلم را دارند (نمونه production)", () => {
    const withCore = NEED_252_QUERIES.filter((q) => /دوربین|فیلم/.test(q)).length;
    expect(withCore).toBeGreaterThanOrEqual(6);
    const blob = NEED_252_QUERIES.join(" ");
    expect(blob).not.toMatch(/نظارتی|پلاک.خوان|بینایی ماشین|CCTV/i);
    const dims = new Set(NEED_252_QUERIES.map(classifyQueryDimension));
    expect(dims.size).toBeGreaterThanOrEqual(3);
  });

  it("251: تمرکز روی گل مصنوعی و کانال‌های B2B متنوع", () => {
    expect(needsCoreProduct(NEED_251_QUERIES, ["گل مصنوعی", "گل"])).toBe(true);
    expect(NEED_251_QUERIES.some((q) => classifyQueryDimension(q) === "manufacturer")).toBe(true);
    expect(NEED_251_QUERIES.some((q) => classifyQueryDimension(q) === "wholesale")).toBe(true);
  });
});

describe("evalProductMatch semantic alignment", () => {
  it("فروشگاه سینمایی با ارتباط هوشمند بالا: تطابق محصول نزدیک کامل", () => {
    const r = evalProductMatch({
      name: "Camera Shop", domain: "camera20.com", textMatch: 1, external: { ai_relevance: { value: 0.97 } },
    });
    expect(r.value!).toBeGreaterThanOrEqual(0.9);
    expect(r.value!).toBeLessThanOrEqual(0.92);
  });

  it("تأمین‌کننده صنعتی با ارتباط متوسط: تطابق کامل از متن تنها نمی‌گیرد", () => {
    const r = evalProductMatch({
      name: "Industry", domain: "binasanat.com", textMatch: 1, external: { ai_relevance: { value: 0.74 } },
    });
    expect(r.value!).toBeLessThan(0.8);
    expect(r.value!).toBeGreaterThan(0.6);
  });

  it("CRM هم‌گروه با شواهد قوی: از ۰٫۳ ارتقا می‌یابد (نمونه pixel)", () => {
    const r = evalProductMatch({
      name: "پیکسل", domain: "pixel.ir", sameGroup: true, textMatch: 0.95, external: { ai_relevance: { value: 0.99 } },
    });
    expect(r.value!).toBeGreaterThan(0.8);
    expect(r.note).toMatch(/هم‌گروه/);
  });

  it("امتیاز نهایی: مرتبط بالا می‌ماند، صنعتی پایین‌تر از سینمایی (بدون دوباره‌کاری AI)", () => {
    const cfg = defaultScoringConfig();
    const cinema = scoreCandidate(cfg, { name: "a", domain: "camera20.com", textMatch: 1, external: { ai_relevance: { value: 0.97 } }, sources: ["ai:x"], searchedSources: 1 });
    const industrial = scoreCandidate(cfg, { name: "b", domain: "binasanat.com", textMatch: 1, external: { ai_relevance: { value: 0.74 } }, sources: ["ai:x"], searchedSources: 1 });
    const pixel = scoreCandidate(cfg, { name: "c", domain: "pixel.ir", sameGroup: true, textMatch: 0.95, external: { ai_relevance: { value: 0.99 } }, sources: ["ai:x"], searchedSources: 1 });
    const cinemaPm = cinema.breakdown.find((b) => b.kind === "product_match")!.points;
    const industrialPm = industrial.breakdown.find((b) => b.kind === "product_match")!.points;
    const pixelPm = pixel.breakdown.find((b) => b.kind === "product_match")!.points;
    expect(cinema.score).toBeGreaterThan(industrial.score);
    expect(pixel.score).toBeGreaterThan(48);
    expect(industrialPm).toBeLessThan(cinemaPm);
    expect(pixelPm).toBeGreaterThan(40);
  });

  it("خدمات جانبی بدون داده کافی: تطابق قطعی اعلام نمی‌شود", () => {
    const r = evalProductMatch({ name: "نصب", domain: "svc.ir", textMatch: 0.2 });
    expect(r.value).toBeLessThanOrEqual(0.2);
  });

  it("فرمول کلی امتیازدهی دست‌نخورده می‌ماند (وزن‌ها)", () => {
    const cfg = defaultScoringConfig();
    expect(cfg.criteria.find((c) => c.id === "product_match")!.weight).toBe(40);
    const hi = scoreCandidate(cfg, {
      name: "a", domain: "a.com", textMatch: 1, external: { ai_relevance: { value: 0.95 } },
    });
    const lo = scoreCandidate(cfg, {
      name: "b", domain: "b.com", textMatch: 1, external: { ai_relevance: { value: 0.5 } },
    });
    expect(hi.score).toBeGreaterThan(lo.score);
  });
});