import { REQUEST_KIND_LABELS, formatJalali, isoToJalali, parseJalali, type RequestKind } from "@triboon/shared";
import type { BriefAnswer, NeedContext } from "./need";

/** خطوط توضیح که معمولاً الزام یا مشخصهٔ فنی‌اند (فارسی و انگلیسی رایج). */
const ESSENTIAL_LINE =
  /(?:\bmust\b|\bonly\b|\brequired\b|الزام|ضروری|اجباری|باید|حداقل|فقط|محدود به|مدل|برند|منطقه|شهر|استان|نوع|سایز|اندازه|ظرفیت|توان|ولتاژ|آمپر|گیگابایت|گیگ|RAM|CPU|فقط\s*این|نباید|بدون\s*جایگزین)/iu;

const SECTION_ESSENTIAL = /^(?:الزام|ضروری|مشخصات\s*فنی|محدودیت|constraints?)\s*[:：]/iu;
const SECTION_PREF = /^(?:ترجیح|اختیاری|nice\s*to\s*have|preferences?)\s*[:：]/iu;

const LABELED_BRAND = /^(?:برند|brand)\s*[:：]\s*(.+)/iu;
const LABELED_MODEL = /^(?:مدل|model)\s*[:：]\s*(.+)/iu;
const LABELED_REGION = /^(?:منطقه|شهر|استان|محدوده|region)\s*[:：]\s*(.+)/iu;

export interface PackedDescription {
  constraintLines: string[];
  preferenceLines: string[];
  /** خلاصهٔ کوتاه برای مدل وقتی متن بلند است */
  summaryTail: string | null;
}

/** توضیح را به الزام / ترجیح / بقیه تفکیک می‌کند؛ خطوط ضروری هرگز حذف نمی‌شوند. */
export function splitDescriptionText(description: string | null | undefined): PackedDescription {
  const raw = (description ?? "").trim();
  if (!raw) return { constraintLines: [], preferenceLines: [], summaryTail: null };

  const constraintLines: string[] = [];
  const preferenceLines: string[] = [];
  const neutral: string[] = [];
  let mode: "essential" | "pref" | "neutral" = "neutral";

  for (const line of raw.split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
    if (SECTION_ESSENTIAL.test(line)) {
      mode = "essential";
      const rest = line.replace(SECTION_ESSENTIAL, "").trim();
      if (rest) constraintLines.push(rest.slice(0, 240));
      continue;
    }
    if (SECTION_PREF.test(line)) {
      mode = "pref";
      const rest = line.replace(SECTION_PREF, "").trim();
      if (rest) preferenceLines.push(rest.slice(0, 240));
      continue;
    }
    const bucket =
      mode === "essential" ? constraintLines : mode === "pref" ? preferenceLines : neutral;
    bucket.push(line.slice(0, 240));
    if (mode === "neutral" && ESSENTIAL_LINE.test(line)) constraintLines.push(line.slice(0, 240));
  }

  for (const line of neutral) {
    if (!ESSENTIAL_LINE.test(line)) preferenceLines.push(line);
  }

  const dedupe = (arr: string[]) => [...new Set(arr.map((s) => s.trim()).filter(Boolean))].slice(0, 12);

  let summaryTail: string | null = null;
  const allText = raw.replace(/\s+/g, " ");
  if (allText.length > 520 && dedupe(constraintLines).join(" ").length < allText.length) {
    summaryTail = allText.slice(0, 220);
    if (allText.length > 220) summaryTail += "…";
  }

  return { constraintLines: dedupe(constraintLines), preferenceLines: dedupe(preferenceLines).slice(0, 8), summaryTail };
}

function briefConstraints(brief: BriefAnswer[]): string[] {
  return brief.map((b) => `${b.question.trim()}: ${b.answer.trim()}`.slice(0, 220)).filter(Boolean).slice(0, 8);
}

function labeledSpecs(lines: string[]): { brand?: string; model?: string; region?: string } {
  const out: { brand?: string; model?: string; region?: string } = {};
  for (const line of lines) {
    const b = line.match(LABELED_BRAND);
    if (b) out.brand = b[1].trim().slice(0, 100);
    const m = line.match(LABELED_MODEL);
    if (m) out.model = m[1].trim().slice(0, 100);
    const r = line.match(LABELED_REGION);
    if (r) out.region = r[1].trim().slice(0, 100);
  }
  return out;
}

/** مهلت تحویل: DB معمولاً ISO میلادی است؛ ورودی شمسی با پیشوند ۱۴۰ هم پشتیبانی می‌شود. */
export function formatDeliveryDeadlineForAi(raw: string): string {
  const t = raw.trim().slice(0, 32);
  if (/^140\d/.test(t)) {
    const j = parseJalali(t.replace(/-/g, "/"));
    if (j) return `مهلت تحویل ثبت‌شده: ${formatJalali(j)} (شمسی)`;
    return `مهلت تحویل ثبت‌شده: ${t}`;
  }
  const iso = t.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    try {
      const j = isoToJalali(iso);
      return `مهلت تحویل ثبت‌شده: ${formatJalali(j)} (شمسی؛ معادل ${iso} میلادی)`;
    } catch {
      return `مهلت تحویل ثبت‌شده: ${iso} (میلادی)`;
    }
  }
  return `مهلت تحویل ثبت‌شده: ${t}`;
}

/** بودجهٔ فرم: ریال در DB، نمایش به تومان برای مدل. */
export function formatBudgetCapForAi(rials: number): string {
  const safe = Math.round(rials);
  const toman = Math.round(safe / 10);
  return `سقف بودجهٔ ثبت‌شده: ${toman.toLocaleString("fa-IR")} تومان (${safe.toLocaleString("fa-IR")} ریال در سامانه)`;
}

function kindLabel(kind: RequestKind | null): string | null {
  if (!kind) return null;
  return REQUEST_KIND_LABELS[kind] ?? kind;
}

/**
 * بار JSON یکسان برای query_gen، ai_search و discovery_score.
 * فیلدهای خالی فرستاده نمی‌شوند؛ دستهٔ استنتاج‌شده از محصول نقش کمکی دارد.
 */
export function packNeedForAi(need: NeedContext) {
  const desc = splitDescriptionText(need.description);
  const constraints = [
    ...briefConstraints(need.brief),
    ...desc.constraintLines,
  ].slice(0, 14);

  const descLines = (need.description ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 20);
  const specs = labeledSpecs([...constraints, ...descLines]);

  const unspecified: string[] = [];
  if (!need.quantity?.trim()) unspecified.push("quantity");
  if (need.estimatedValueRial == null) unspecified.push("budget");
  if (!need.dueDate) unspecified.push("deliveryDeadline");
  if (!need.kind) unspecified.push("needKind");
  if (!need.purposeLabel && need.purposeKey === "unknown") unspecified.push("purpose");

  const essentials: Record<string, unknown> = {
    title: need.title.slice(0, 200),
    products: need.products.map((p) => ({ name: p.name, keywords: p.keywords.slice(0, 8) })),
  };
  if (need.searchQueries.length) essentials.searchPhrases = need.searchQueries.slice(0, 8);
  if (constraints.length) essentials.constraints = constraints;

  const qty = need.quantity?.trim();
  if (qty) essentials.requiredQuantity = qty.slice(0, 100);

  if (need.estimatedValueRial != null && Number.isFinite(need.estimatedValueRial) && need.estimatedValueRial > 0) {
    essentials.budgetCap = formatBudgetCapForAi(need.estimatedValueRial);
  }

  if (need.dueDate) essentials.deliveryDeadline = formatDeliveryDeadlineForAi(need.dueDate);

  if (specs.brand) essentials.brandRequirement = specs.brand;
  if (specs.model) essentials.modelRequirement = specs.model;
  if (specs.region) essentials.regionRequirement = specs.region;

  const preferences: Record<string, unknown> = {};
  if (desc.preferenceLines.length) preferences.notes = desc.preferenceLines;
  if (desc.summaryTail && !desc.constraintLines.length) preferences.summary = desc.summaryTail;
  else if (desc.summaryTail) preferences.contextSummary = desc.summaryTail;

  const kl = kindLabel(need.kind);
  if (kl) preferences.needKind = kl;

  if (need.purposeLabel) preferences.purpose = need.purposeLabel.slice(0, 80);

  if (need.referenceLinks.length) {
    preferences.referenceLinks = need.referenceLinks.slice(0, 3).map((l) => ({
      label: l.title?.slice(0, 60) ?? null,
      host: l.host,
    }));
  }
  if (need.attachmentCount > 0) preferences.attachmentCount = need.attachmentCount;

  const hints: Record<string, unknown> = {};
  if (unspecified.length) hints.unspecifiedFields = unspecified;
  hints.treatUnspecifiedAsUnknown = true;

  let category: Record<string, unknown> | undefined;
  if (need.category) {
    category = { path: need.category.path };
    if (need.categoryExplicit) {
      category.role = "user_selected";
      const kw = need.category.keywords.slice(0, 8);
      if (kw.length) category.keywords = kw;
    } else {
      category.role = "catalog_hint_only";
      category.note = "Do not replace or broaden the product named in title/products; use only for loose context.";
    }
  }

  const out: Record<string, unknown> = { essentials, hints };
  if (Object.keys(preferences).length) out.preferences = preferences;
  if (category) out.category = category;
  if (need.brief.length) {
    out.brief = need.brief.map((b) => ({
      question: b.question.slice(0, 200),
      answer: b.answer.slice(0, 200),
    }));
  }
  return out;
}

/** سازگاری با callهای قدیمی؛ همان packNeedForAi */
export const needForAi = (n: NeedContext) => packNeedForAi(n);

/** بار مینیمال برای ساخت تک‌عبارت (append_one) — بدون preferences/brief طولانی */
export function packNeedForAppendOne(need: NeedContext, existingQueries: readonly string[]) {
  const desc = splitDescriptionText(need.description);
  const constraints = [
    ...briefConstraints(need.brief),
    ...desc.constraintLines,
  ].slice(0, 4);
  const existing = existingQueries.map((q) => q.trim()).filter(Boolean).slice(0, 24).map((q) => q.slice(0, 96));
  const products = need.products.slice(0, 3).map((p) => p.name.slice(0, 80));
  const out: Record<string, unknown> = {
    title: need.title.slice(0, 160),
    existingQueries: existing,
  };
  if (products.length) out.products = products;
  if (constraints.length) out.constraints = constraints;
  if (need.kind) out.needKind = REQUEST_KIND_LABELS[need.kind] ?? need.kind;
  return out;
}