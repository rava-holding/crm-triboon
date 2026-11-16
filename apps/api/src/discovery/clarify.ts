import type { AppDeps } from "../context";
import { aiConfig, chatJsonDetailed, queryModelOverride } from "../ai/llm";
import type { RequestForQuery } from "./queries";

/** سوال روشن‌ساز چندگزینه‌ای؛ رابط خودش «سایر» (متن آزاد) و «رد کردن» را اضافه می‌کند. */
export interface ClarifyQuestion { id: string; question: string; options: { id: string; label: string }[] }
export interface ClarifyResult { questions: ClarifyQuestion[]; source: "ai" | "template" }

const MAX_QUESTIONS = 3;

/** وقتی مدل در دسترس نیست یا پاسخ درستی نداد: سه سوالی که تقریباً برای هر نیاز خریدی معنا دارد. */
const TEMPLATE: ClarifyQuestion[] = [
  { id: "q1", question: "دنبال چه نوع فروشنده‌ای هستید؟", options: ["تولیدکننده", "عمده‌فروش / توزیع‌کننده", "فروشگاه خرده‌فروشی", "فرقی نمی‌کند"].map((label, i) => ({ id: `o${i + 1}`, label })) },
  { id: "q2", question: "تقریباً چه حجمی نیاز دارید؟", options: ["نمونه یا تعداد کم", "حجم متوسط", "سفارش عمده", "هنوز مشخص نیست"].map((label, i) => ({ id: `o${i + 1}`, label })) },
  { id: "q3", question: "محدودیت جغرافیایی دارید؟", options: ["تهران و البرز", "فقط شهر مشخص", "سراسر کشور"].map((label, i) => ({ id: `o${i + 1}`, label })) },
];

const SYSTEM = `You help an Iranian barter sales team understand a purchase need before they search the web for suppliers. The need is vague or under-specified. Ask the requester 2 or 3 short multiple-choice questions whose answers would most change WHICH shops or manufacturers to look for: for example seller type (manufacturer, wholesaler, retailer), concrete product spec or variant, quantity or scale, region, new versus used, brand. Never ask for something the need already states. Write the questions and options in Persian. Each question has 3 or 4 short, concrete, mutually exclusive options; do not include "other" or "I don't know" (the app adds them). Order the options of each question by priority: put the most likely and most practical choice for an Iranian barter team first, not a fixed order; for example do not habitually list "new" before "used", and put stock or used first when that is the more common way such goods are obtained. Reply with JSON only: {"questions":[{"question":"...","options":["...","..."]}]}`;

const clean = (v: unknown): ClarifyQuestion[] => {
  const arr = (v as { questions?: unknown } | null)?.questions;
  if (!Array.isArray(arr)) return [];
  const out: ClarifyQuestion[] = [];
  for (const q of arr) {
    const o = q as { question?: unknown; options?: unknown };
    const question = typeof o.question === "string" ? o.question.trim().slice(0, 200) : "";
    const options = (Array.isArray(o.options) ? o.options : []).filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 80));
    const unique = [...new Set(options)].slice(0, 4);
    if (question && unique.length >= 2) out.push({ id: `q${out.length + 1}`, question, options: unique.map((label, i) => ({ id: `o${i + 1}`, label })) });
    if (out.length >= MAX_QUESTIONS) break;
  }
  return out;
};

/** ۲ تا ۳ سوال چندگزینه‌ای از روی مشخصات نیاز؛ با مدل زبانی، و در نبود آن قالب ثابت. */
export async function generateQuestions(deps: AppDeps, requestId: number, need: RequestForQuery, reason: string | null, opts: { model?: string } = {}): Promise<ClarifyResult> {
  if (await aiConfig(deps)) {
    try {
      const { reply } = await chatJsonDetailed(deps, "clarify", SYSTEM,
        JSON.stringify({ title: need.title, description: need.description, product: need.product, category: need.category, whyVague: reason }), { requestId, timeoutMs: 30_000, model: opts.model ?? (await queryModelOverride(deps)) });
      const questions = clean(reply);
      if (questions.length >= 2) return { questions, source: "ai" };
    } catch { /* مدل در دسترس نیست؛ قالب ثابت کافی است */ }
  }
  return { questions: TEMPLATE, source: "template" };
}
