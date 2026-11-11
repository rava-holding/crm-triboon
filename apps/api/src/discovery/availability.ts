import { sql } from "drizzle-orm";
import type { ScoringConfig } from "@triboon/shared";
import type { Db } from "../db/client";
import type { AppDeps } from "../context";
import { aiConfig } from "../ai/llm";
import { readSecret, readSetting } from "../routes/settings";

export type SourceKey = "torob" | "emalls" | "google" | "web" | "custom" | "ai";

/** کدام منبع‌های کشف الان واقعاً کار می‌کنند (کلید/تنظیم لازم‌شان هست)؛ برای کاتالوگ و پیش‌بررسی شروع کشف. */
export async function sourcesAvailable(deps: AppDeps): Promise<Record<SourceKey, boolean>> {
  const { db } = deps;
  return {
    torob: true,
    emalls: !!(await readSetting(db, "discovery.emallsEnabled")),
    google: String(await readSetting(db, "discovery.webSearchProvider")) !== "none" && !!(await readSecret(deps, "discovery.webSearchKey")),
    web: !!(await readSetting(db, "reach.enabled")),
    custom: !!String((await readSetting(db, "discovery.extraSearchUrl")) ?? "").trim(),
    ai: !!(await aiConfig(deps)),
  };
}

/** منبع‌هایی که در این پیکربندی روشن‌اند و کار می‌کنند؛ خالی یعنی کشف هیچ‌جا نمی‌گردد. */
export function usableSources(cfg: ScoringConfig, available: Record<SourceKey, boolean>): SourceKey[] {
  const s = cfg.sources;
  return (["ai", "torob", "emalls", "google", "web", "custom"] as const).filter((k) => s[k] && available[k] && (k !== "ai" || s.aiModels.length > 0));
}

/**
 * مدل‌های جست‌وجویی که آخرین اجرایشان در ۳۰ روز گذشته ۴۰۳ (مسدود از این سرور) گرفته است.
 * اجرای موفق بعدی مدل را از این فهرست درمی‌آورد؛ برای هشدار پیش از کشف و نشان در انتخابگر مدل.
 */
export async function blockedSearchModels(db: Db): Promise<Set<string>> {
  const rows = await db.execute<{ source: string }>(sql`
    select source from (
      select distinct on (r.source) r.source, r.error
      from discovery_source_runs r join discovery_jobs j on j.id = r.job_id
      where r.source like 'ai:%' and j.started_at > now() - interval '30 days'
      order by r.source, r.id desc) x
    where x.error ~ '(403|۴۰۳)'`);
  return new Set(rows.map((r) => r.source.slice(3)));
}

/**
 * مدل‌های جست‌وجویی که آخرین اجرایشان (در ۳۰ روز گذشته) نشان می‌دهد برای جست‌وجوی وب مناسب نیستند، با دلیل به فارسی:
 * ۴۰۳ (مسدود از این سرور) یا «بدون منبع وب جواب داد» (وب‌سرچ اجرا نکرد، جوابش ساختگی است و رد می‌شود ولی هزینه دارد).
 * اجرای موفق بعدی مدل را از فهرست درمی‌آورد. برای هشدار پیش از کشف و نشان در انتخابگر مدل.
 */
export async function searchModelProblems(db: Db): Promise<Map<string, string>> {
  const rows = await db.execute<{ source: string; error: string | null }>(sql`
    select source, error from (
      select distinct on (r.source) r.source, r.error
      from discovery_source_runs r join discovery_jobs j on j.id = r.job_id
      where r.source like 'ai:%' and j.started_at > now() - interval '30 days'
      order by r.source, r.id desc) x
    where x.error ~ '(403|۴۰۳)' or x.error ~ 'بدون وب.?سرچ'`);
  return new Map(rows.map((r) => [r.source.slice(3), /(403|۴۰۳)/.test(r.error ?? "") ? "از این سرور مسدود است (۴۰۳)" : "بدون منبع وب جواب داد؛ برای جست‌وجوی وب مناسب نیست و هزینه می‌گیرد"]));
}
