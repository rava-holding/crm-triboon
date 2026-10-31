import { aiCriteria, needsSiteText, scoreCandidate, type BreakdownItem, type CandidateFacts, type ScoringConfig } from "@triboon/shared";
import type { AppDeps } from "../context";
import { AiError, aiConfig, chatJsonDetailed, type ChatUsage } from "../ai/llm";
import { supplierFacts, withTextMatch } from "./facts";
import { fetchSites } from "./site";

/** کاندید خام کشف (وب یا ایجنت) پیش از امتیازدهی. */
export interface RawCandidate {
  name: string; domain: string; city?: string | null;
  sources: string[]; rank: number | null; evidence: string[];
  existingSupplierId?: string | null;
  siteText?: string | null;
  external?: Record<string, { value: number; note?: string }>;
}

export interface Ranked {
  raw: RawCandidate; facts: CandidateFacts; score: number; breakdown: BreakdownItem[]; excluded: boolean; excludedReason: string | null; reason: string | null;
}

/** دادهٔ داخلی (برای تأمین‌کنندهٔ موجود) + شباهت متن به نیاز را به هر کاندید اضافه می‌کند. */
export async function buildFacts(deps: AppDeps, requestId: number, need: string, raws: RawCandidate[]): Promise<CandidateFacts[]> {
  const ids = raws.map((r) => r.existingSupplierId).filter((x): x is string => !!x);
  const internal = await supplierFacts(deps.db, requestId, ids);
  return raws.map((r) => {
    const base: CandidateFacts = { name: r.name, domain: r.domain, city: r.city ?? null, sources: r.sources, rank: r.rank, evidence: r.evidence, siteText: r.siteText ?? null, external: r.external };
    const inn = r.existingSupplierId ? internal.get(r.existingSupplierId) : undefined;
    // برای تأمین‌کنندهٔ موجود، شاهد وب با محصولات ثبت‌شده‌اش ترکیب می‌شود
    const merged: CandidateFacts = inn ? { ...inn, ...base, name: r.name, evidence: [...r.evidence, ...(inn.evidence ?? [])] } : base;
    return withTextMatch(merged, need);
  });
}

/** برای معیارهای «متن سایت»، صفحهٔ اصلی چند کاندید برتر خوانده می‌شود (حداکثر ۴۰ سایت). */
export async function attachSiteText(cfg: ScoringConfig, raws: RawCandidate[], log: (m: string) => void, limit = 40): Promise<void> {
  if (!needsSiteText(cfg)) return;
  const need = raws.filter((r) => !r.siteText).slice(0, limit);
  if (!need.length) return;
  const got = await fetchSites(need.map((r) => r.domain));
  for (const r of need) r.siteText = got.get(r.domain) ?? null;
  log(`متن صفحهٔ اصلی ${got.size} از ${need.length} سایت خوانده شد`);
}

const AI_SYSTEM = 'You rate Iranian online stores for a barter team. Reply with JSON only: {"items":[{"id":number,"answers":{"<criterionId>":{"value":0-1,"note":"short Persian sentence"}}}]}. Answer every criterion for every store using only the given data; if unsure use 0.3.';
type AiCrit = { id: string; question: string };
const aiUserPrompt = (need: string, crit: AiCrit[], raws: RawCandidate[], withSite = true) => JSON.stringify({
  need, criteria: crit,
  stores: raws.slice(0, 60).map((r, id) => ({ id, name: r.name, domain: r.domain, evidence: r.evidence.slice(0, 3), site: withSite && r.siteText ? r.siteText.slice(0, 600) : undefined })),
});
/** متن سایت‌ها گاهی دیوار آتش جلوی سرویس را فعال می‌کند؛ در این حالت یک بار بدون متن سایت پرسیده می‌شود. */
async function askAi(deps: AppDeps, purpose: string, need: string, crit: AiCrit[], raws: RawCandidate[], opts: { model?: string; timeoutMs?: number; requestId?: number }) {
  try { return { ...(await chatJsonDetailed(deps, purpose, AI_SYSTEM, aiUserPrompt(need, crit, raws), opts)), siteOmitted: false }; }
  catch (e) {
    if (!(e instanceof AiError && e.blocked)) throw e;
    return { ...(await chatJsonDetailed(deps, purpose, AI_SYSTEM, aiUserPrompt(need, crit, raws, false), opts)), siteOmitted: true };
  }
}

type AiReply = { items?: { id: number; answers?: Record<string, { value: number; note?: string }> }[] };
const cleanAnswer = (a: { value: number; note?: string }) => ({ value: Math.max(0, Math.min(1, a.value)), note: a.note?.slice(0, 200) });

/** معیارهای هوشمند (ai) با مدل زبانی سرور؛ اگر مدل تنظیم نباشد، معیار در محاسبه نمی‌آید. */
export async function attachAiAnswers(deps: AppDeps, cfg: ScoringConfig, need: string, raws: RawCandidate[], log: (m: string) => void, requestId?: number): Promise<boolean> {
  const crit = aiCriteria(cfg);
  if (!crit.length || !raws.length) return false;
  if (!(await aiConfig(deps))) { log("معیار هوشمند تعریف شده ولی مدل زبانی تنظیم نیست؛ این معیار در امتیاز نیامد"); return false; }
  try {
    const { reply, siteOmitted } = await askAi(deps, "discovery_score", need, crit.map((c) => ({ id: c.id, question: c.params.prompt || c.label })), raws, { requestId });
    if (siteOmitted) log("متن سایت‌ها به مدل نرسید (محدودیت سرویس)؛ امتیاز هوشمند فقط با نام و نشانه‌ها داده شد");
    let applied = 0;
    for (const it of (reply as AiReply).items ?? []) {
      const r = raws[it.id];
      if (!r || !it.answers) continue;
      r.external = { ...(r.external ?? {}) };
      for (const [cid, a] of Object.entries(it.answers)) if (Number.isFinite(a?.value)) { r.external[cid] = cleanAnswer(a); applied++; }
    }
    // پاسخ موفق بدون امتیاز قابل‌استفاده نباید «امتیازدهی شد» گزارش شود
    if (!applied) { log("مدل زبانی پاسخ داد ولی امتیاز قابل‌استفاده‌ای نداشت؛ مدل را در تنظیمات عوض کنید"); return false; }
    log("معیارهای هوشمند با مدل زبانی پاسخ داده شد");
    return true;
  } catch (e) { log(`هوش مصنوعی: ${e instanceof Error ? e.message : "خطا"}`); return false; }
}

/** همان پرسش امتیازدهی با یک مدل مشخص و بدون ذخیرهٔ نتیجه؛ برای مقایسهٔ مدل‌ها. */
export async function scoreWithModel(deps: AppDeps, model: string, need: string, crit: AiCrit[], raws: RawCandidate[], requestId?: number): Promise<{ answers: { domain: string; criterion: string; value: number; note?: string }[]; usage: ChatUsage; siteOmitted: boolean; preview: string }> {
  const { reply, usage, siteOmitted } = await askAi(deps, "model_compare", need, crit, raws, { model, timeoutMs: 90_000, requestId });
  const answers: { domain: string; criterion: string; value: number; note?: string }[] = [];
  for (const it of (reply as AiReply).items ?? []) {
    const r = raws[it.id];
    if (!r || !it.answers) continue;
    for (const [criterion, a] of Object.entries(it.answers)) if (Number.isFinite(a?.value)) answers.push({ domain: r.domain, criterion, ...cleanAnswer(a) });
  }
  return { answers, usage, siteOmitted, preview: JSON.stringify(reply).slice(0, 300) };
}

const reasonOf = (b: BreakdownItem[]) => {
  const top = b.filter((x) => x.mode === "bonus" && !x.skipped && x.value !== null && x.value >= 0.6 && x.points > 0).sort((a, c) => c.points - a.points).slice(0, 3).map((x) => `${x.label}: ${x.note}`);
  const bad = b.filter((x) => x.mode === "penalty" && x.points < 0).map((x) => `⚠ ${x.label}`);
  return [...top, ...bad].join(" · ") || null;
};

/** امتیاز، حذف طبق فیلترها و مرتب‌سازی. */
export function rankAll(cfg: ScoringConfig, raws: RawCandidate[], facts: CandidateFacts[], opts: { keepExcluded?: boolean } = {}): Ranked[] {
  const all = raws.map((raw, i): Ranked => {
    const r = scoreCandidate(cfg, facts[i]);
    return { raw, facts: facts[i], score: r.score, breakdown: r.breakdown, excluded: r.excluded, excludedReason: r.excludedReason, reason: reasonOf(r.breakdown) };
  });
  const kept = opts.keepExcluded ? all : all.filter((x) => !x.excluded && x.score >= cfg.minScore);
  return kept.sort((a, b) => b.score - a.score).slice(0, cfg.maxResults);
}
