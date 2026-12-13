import { normalizeFa } from "./normalize";
import type { CandidateFacts, ScoringConfig } from "./scoring";
import { aiRelevanceForProductMatch, textMatchScore } from "./scoring";

function bestTextMatch(needs: readonly (readonly string[])[], ...texts: (string | null | undefined)[]): number {
  let best = 0;
  for (const group of needs) for (const phrase of group) {
    if (!phrase?.trim()) continue;
    best = Math.max(best, textMatchScore(phrase, ...texts));
    if (best >= 1) return 1;
  }
  return best;
}

/** حداقل امتیاز مدل هوشمند (۰–۱) برای پذیرش بدون تطابق ساختاری کاتالوگ. */
export const AI_RELEVANCE_VOUCH_MIN = 0.5;
/** حداقل شباهت متنی محصول‌محور (۰–۱) برای «نزدیک به نیاز» و دروازه. */
export const PRODUCT_TEXT_NEAR_MIN = 0.6;

const norm = (s: string) => normalizeFa(s).toLowerCase();

/** واژه‌های عمومی در نام محصول/دسته؛ برای استخراج واژهٔ تخصصی. */
export const PRODUCT_GENERIC_WORDS = new Set(
  [
    "لوازم", "وسایل", "وسیله", "محصولات", "محصول", "کالا", "کالاها", "تجهیزات", "خدمات", "انواع",
    "فروشگاه", "شرکت", "خرید", "فروش", "عمده", "اصل", "برقی", "خانگی", "صنعتی", "انواع",
  ].map((w) => norm(w)),
);

const TOKEN_SPLIT = /[\s,،\-–—/()+]+/;

/** واژه‌های تخصصی (حداقل ۲ نویسه) از یک عبارت نیاز؛ مترادف‌های ثبت‌شده در keywords همان عبارت‌اند. */
export function specificTokensFromPhrase(phrase: string): string[] {
  const all = norm(phrase)
    .split(TOKEN_SPLIT)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);
  const specific = all.filter((w) => !PRODUCT_GENERIC_WORDS.has(w));
  return specific.length ? specific : all;
}

/** مجموعهٔ واژه‌های اجباری برای هر عبارت نیاز (عنوان، هر محصول، عبارت جست‌وجو). */
export function needProductTokenSets(groups: readonly (readonly string[])[]): { sets: string[][]; ambiguous: boolean } {
  const sets: string[][] = [];
  for (const group of groups) {
    for (const phrase of group) {
      if (!phrase?.trim()) continue;
      const tokens = specificTokensFromPhrase(phrase);
      if (tokens.length) sets.push(tokens);
    }
  }
  const ambiguous = !sets.length || sets.every((t) => t.length === 0);
  return { sets, ambiguous };
}

const hayWords = (text: string): string[] =>
  norm(text)
    .split(TOKEN_SPLIT)
    .map((w) => w.trim())
    .filter(Boolean);

/** همهٔ واژه‌های required باید به‌صورت واژهٔ کامل در متن باشند (نه فقط پیشوند نامشخص). */
export function allSpecificTokensInText(text: string, required: readonly string[]): boolean {
  if (!required.length || !text?.trim()) return false;
  const words = new Set(hayWords(text));
  const blob = ` ${hayWords(text).join(" ")} `;
  return required.every((tok) => {
    const t = norm(tok);
    if (words.has(t)) return true;
    return blob.includes(` ${t} `);
  });
}

export function computeProductNameMatch(
  groups: readonly (readonly string[])[],
  evidence: readonly string[],
): boolean {
  const { sets, ambiguous } = needProductTokenSets(groups);
  if (ambiguous || !sets.length || !evidence.length) return false;
  for (const name of evidence) {
    if (!name?.trim()) continue;
    for (const required of sets) {
      if (allSpecificTokensInText(name, required)) return true;
    }
  }
  return false;
}

/** آیا کاندید برچسب تطابق کاتالوگ دارد (تأمین‌کنندهٔ داخلی). */
export function hasCatalogProductTags(f: CandidateFacts): boolean {
  return f.exactProduct != null || f.sameCategory != null || f.sameGroup != null;
}

/** مدل هوشمند در پروفایل فعال است و برای همین کاندید امتیاز ارتباط ≥ آستانه دارد. */
export function aiVouchesProductRelevance(cfg: ScoringConfig, f: CandidateFacts): boolean {
  const aiEnabled = cfg.criteria.some((c) => c.enabled && c.kind === "ai");
  if (!aiEnabled) return false;
  const ai = aiRelevanceForProductMatch(f);
  return ai != null && ai >= AI_RELEVANCE_VOUCH_MIN;
}

/**
 * دروازهٔ پذیرش ارتباط محصول (بدون تغییر وزن معیارها).
 * سابقهٔ تماس/توافق از این دروازه عبور نمی‌کند.
 */
export function passesProductRelevanceGate(cfg: ScoringConfig, f: CandidateFacts): boolean {
  if (cfg.requireProductMatch === false) return true;
  if (f.exactProduct === true) return true;
  if (f.productNameMatch === true) return true;

  const ai = aiRelevanceForProductMatch(f);
  const vouch = aiVouchesProductRelevance(cfg, f);
  const evidenceNear = (f.evidenceTextMatch ?? 0) >= PRODUCT_TEXT_NEAR_MIN;
  const tagged = hasCatalogProductTags(f);

  if (tagged) {
    if (f.sameCategory && !f.exactProduct && !f.productNameMatch) return vouch;
    if (f.sameGroup === true && !f.sameCategory && !f.exactProduct && !f.productNameMatch) {
      return vouch || evidenceNear;
    }
    if (f.exactProduct === false && f.sameCategory === false) return vouch || evidenceNear;
    return vouch || evidenceNear;
  }

  // وب بدون کاتالوگ: امتیاز مدل فقط وقتی معیار ai در پروفایل فعال است (هم‌تراز aiVouches برای داخلی).
  // بدون ai فعال، نبود/نادیده‌گیری امتیاز = عبور legacy تا زمان امتیازدهی یا سیاست بعدی.
  const aiEnabled = cfg.criteria.some((c) => c.enabled && c.kind === "ai");
  if (aiEnabled && ai != null) return ai >= AI_RELEVANCE_VOUCH_MIN;
  if (aiEnabled && ai == null && cfg.discoveryRun?.analysisMode === "smart") return false;
  return true;
}

export function productTextMatch(
  groups: readonly (readonly string[])[],
  ...texts: (string | null | undefined)[]
): number {
  return bestTextMatch(groups, ...texts);
}