import { useQuery } from "@tanstack/react-query";
import type { Criterion, CriterionKind, ScoringConfig, ScoringProfile } from "@triboon/shared";
import { api } from "./api";

export interface ScoringCatalog {
  kinds: { kind: CriterionKind; label: string; hint: string }[];
  siteSignals: { id: string; label: string }[];
  presets: { key: string; title: string; criterion: Criterion }[];
  templates: { key: string; name: string; description: string; config: ScoringConfig }[];
  aiAvailable: boolean;
  sourcesAvailable?: Record<"torob" | "emalls" | "google" | "web" | "custom" | "ai", boolean>;
}

export const useProfiles = () => useQuery({ queryKey: ["scoring", "profiles"], queryFn: () => api<ScoringProfile[]>("/scoring/profiles"), staleTime: 60_000 });
export interface AiModelOption { id: string; name: string; contextLength: number | null; promptPerM: number | null; completionPerM: number | null; /** آخرین جست‌وجویش از این سرور ۴۰۳ گرفت */ blocked?: boolean }
/** فهرست زندهٔ مدل‌های OpenRouter؛ فقط وقتی کاربر منبع هوش مصنوعی را روشن کرده لازم است. */
export const useAiModels = (enabled = true) => useQuery({ queryKey: ["scoring", "ai-models"], queryFn: () => api<AiModelOption[]>("/scoring/ai-models"), staleTime: 60 * 60_000, enabled });
/** `openai/gpt-4o:online` → `gpt-4o` */
export const shortModel = (id: string) => (id.split("/").pop() ?? id).replace(/:.*$/, "");

/** برچسب فارسی منبع یک کاندید یا اجرای کشف؛ `ai:<model>` مدل را هم نشان می‌دهد. */
const SOURCE_NAMES: Record<string, string> = { torob: "ترب", emalls: "ایمالز", google: "گوگل", serpapi: "گوگل", web: "جست‌وجوی هوشمند", custom: "سفارشی", manual: "دستی" };
export const sourceLabel = (src: string) => SOURCE_NAMES[src] ?? (src.startsWith("agent:") ? `ایجنت ${src.slice(6)}` : src.startsWith("ai:") ? `هوش مصنوعی · ${shortModel(src.slice(3))}` : src);

export const useScoringCatalog = () => useQuery({ queryKey: ["scoring", "catalog"], queryFn: () => api<ScoringCatalog>("/scoring/catalog"), staleTime: 10 * 60_000 });

export interface PreviewCandidate {
  supplierId: string; name: string; domain: string | null; score: number; calls: number; answered: number; deals: number; inList: boolean; products: string[];
  breakdown: { label: string; value: number; max: number; note?: string; mode?: string; negative?: boolean }[];
}

export interface DomainPreview {
  domain: string; existing: boolean; siteRead: boolean; score: number; excluded: boolean; excludedReason: string | null; notes: string[];
  breakdown: { id: string; label: string; mode: string; weight: number; value: number | null; points: number; note: string; skipped?: boolean }[];
}

import type { BreakdownItem } from "@triboon/shared";

export interface Bar { label: string; value: number; max: number; note?: string; negative?: boolean; skipped?: boolean; mode?: string }

/** ریز محاسبهٔ ذخیره‌شدهٔ کاندید وب را به نوارهای «امتیاز از سهم» تبدیل می‌کند. */
export function barsFrom(items: BreakdownItem[]): Bar[] {
  const used = items.filter((b) => b.mode === "bonus" && !b.skipped);
  const total = used.reduce((n, b) => n + b.weight, 0);
  return items.map((b) => ({
    label: b.label, mode: b.mode, skipped: b.skipped, note: b.note, negative: b.mode === "penalty" && b.points < 0,
    value: Math.round(Math.abs(b.points)), max: b.mode === "bonus" && !b.skipped && total ? Math.round((b.weight / total) * 100) : Math.round(b.weight),
  }));
}
