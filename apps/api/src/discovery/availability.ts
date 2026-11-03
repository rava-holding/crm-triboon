import type { ScoringConfig } from "@triboon/shared";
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
